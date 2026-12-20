"""
HR Copilot -> Supabase (PostgreSQL + pgvector) 知识库与模拟数据入库脚本

严格遵守 docs/04_数据方案.md 规范：
- 只读取 data/policies/、data/laws/、data/mock/，严禁读取 data/清洗后/
- 制度按章节/条款切分，内嵌表格独立为 policy_table 块并携带表名与所属条款路径
- 条款级密级按 manifest.json 的 section_access 精确计算（MG-HR-02 第五章 16-18 条为 confidential_mgmt_hr）
- 法规区分 statute_article (is_citeable=True) 与 guidance_note (is_citeable=False)，严禁 historical_context 入库
- 模拟员工中仅 EMP-0004 (吴迪) 的 confidential_salary_access=True

用法：
  1. 本地校验切块（不调 API、不连库）：
     python app/backend/scripts/ingest_supabase.py --dry-run
  2. 正式建表并上传到 Supabase：
     python app/backend/scripts/ingest_supabase.py
  3. 仅上传模拟员工数据（跳过 Embedding）：
     python app/backend/scripts/ingest_supabase.py --mock-only
  4. 已建库只更新元数据并恢复模拟数据（保留正文和向量）：
     python app/backend/scripts/ingest_supabase.py --metadata-only
  只有显式指定 --prune 才清理清单之外的切块。
"""

from __future__ import annotations

import argparse
import concurrent.futures
import hashlib
import json
import os
import re
import sys
import time
from pathlib import Path
from typing import Any

import requests

ROOT_DIR = Path(__file__).resolve().parents[3]
DATA_DIR = ROOT_DIR / "data"
SCHEMA_PATH = ROOT_DIR / "app" / "backend" / "db" / "schema.sql"
CACHE_PATH = ROOT_DIR / "app" / "backend" / "db" / ".embeddings_cache.json"
ENV_PATH = ROOT_DIR / ".env"

CN_NUM_MAP = {
    "零": 0, "一": 1, "二": 2, "三": 3, "四": 4,
    "五": 5, "六": 6, "七": 7, "八": 8, "九": 9,
}


def cn_to_int(s: str) -> int:
    """将简单中文数字（一~九十九）或阿拉伯数字转为整数。"""
    s = s.strip()
    if s.isdigit():
        return int(s)
    if s == "十":
        return 10
    if "十" in s:
        parts = s.split("十")
        tens = CN_NUM_MAP.get(parts[0], 1) if parts[0] else 1
        ones = CN_NUM_MAP.get(parts[1], 0) if parts[1] else 0
        return tens * 10 + ones
    total = 0
    for ch in s:
        if ch in CN_NUM_MAP:
            total = total * 10 + CN_NUM_MAP[ch]
    return total


def load_dotenv(path: Path) -> None:
    """轻量读取 .env 文件，不强制依赖 python-dotenv。"""
    if not path.exists():
        return
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        k = k.strip()
        v = v.strip().strip('"').strip("'")
        if k and k not in os.environ:
            os.environ[k] = v


def strip_frontmatter(md_text: str) -> str:
    if md_text.startswith("---"):
        parts = md_text.split("---", 2)
        if len(parts) == 3:
            return parts[2].lstrip("\r\n")
    return md_text


def map_status(raw_status: str) -> str:
    if raw_status in ("active", "现行有效"):
        return "active"
    if raw_status in ("historical", "历史版本"):
        return "historical"
    return "draft"


def map_confidentiality(raw: str) -> str:
    if raw in ("confidential_mgmt_hr", "机密（管理层及HR）", "机密"):
        return "confidential_mgmt_hr"
    if raw in ("public", "公开"):
        return "public"
    raise ValueError(f"未知密级：{raw!r}")


def manifest_path_for(root: Path, relative: str) -> Path:
    path = root / relative
    if "清洗后" in str(path):
        raise ValueError("清单不得指向禁读目录")
    path = path.resolve()
    if "清洗后" in str(path) or not path.is_relative_to(root.resolve()):
        raise ValueError(f"清单路径超出 {root.name} 目录")
    return path


def resolve_section_confidentiality(
    section_access: list[dict[str, Any]],
    default_conf: str,
    chapter_no: int,
    article_num: int,
) -> str:
    for rule in section_access:
        if (
            rule["chapter_start"] <= chapter_no <= rule["chapter_end"]
            and rule["article_start"] <= article_num <= rule["article_end"]
        ):
            return map_confidentiality(rule["confidentiality"])
    return map_confidentiality(default_conf)


def format_article_number(number: int) -> str:
    digits = "零一二三四五六七八九"
    if number < 10:
        return digits[number]
    if number < 100:
        tens, units = divmod(number, 10)
        return (digits[tens] if tens > 1 else "") + "十" + (digits[units] if units else "")
    return "一百" if number == 100 else str(number)


def extract_referenced_articles(text: str, self_article_no: str, self_title: str = "") -> list[str]:
    """仅解析制度正文。仅连续并列项继承书名，跨句或出现新书名时切换。"""
    number = r"[一二三四五六七八九十百零\d]+"
    pattern = rf"(《[^《》\n]+》)?\s*第({number})条(?:\s*至\s*第({number})条)?"
    refs: list[str] = []
    title = ""
    previous_end = 0
    for match in re.finditer(pattern, text):
        explicit_title, start, end = match.groups()
        if explicit_title or text[previous_end:match.start()].strip() not in ("、", "和", "及"):
            title = explicit_title or ""
        previous_end = match.end()
        prefix = "" if title == f"《{self_title}》" else title
        numbers = [start]
        if end:
            render = str if start.isdigit() else format_article_number
            numbers = [render(i) for i in range(cn_to_int(start), cn_to_int(end) + 1)]
        for token in numbers:
            ref = f"{prefix}第{token}条"
            if ref != self_article_no and ref not in refs:
                refs.append(ref)
    return refs


def law_article_no(heading: str) -> str:
    """剥去最外层书名号，保留条号、原文序号和节选说明。"""
    if heading.startswith("《"):
        depth = 0
        for pos, char in enumerate(heading):
            if char == "《":
                depth += 1
            elif char == "》":
                depth -= 1
                if depth == 0:
                    return heading[pos + 1:].strip() or heading
    return heading


def split_article_and_tables(body: str) -> tuple[str, list[tuple[str, str]]]:
    """
    从条款正文中分离内嵌表格（**表N 标题** + Markdown 表格）。
    返回: (保留占位说明后的正文文本, [(表标题, 完整表块文本), ...])
    """
    lines = body.splitlines()
    text_lines: list[str] = []
    tables: list[tuple[str, str]] = []
    i = 0
    n = len(lines)
    while i < n:
        line = lines[i]
        m_title = re.match(r"^\*\*(表\d+[^*]*)\*\*\s*$", line.strip())
        if m_title:
            table_title = m_title.group(1).strip()
            j = i + 1
            while j < n and lines[j].strip() == "":
                j += 1
            if j < n and lines[j].lstrip().startswith("|"):
                tbl_lines = [line.strip()]
                while j < n and lines[j].lstrip().startswith("|"):
                    tbl_lines.append(lines[j])
                    j += 1
                tables.append((table_title, "\n".join(tbl_lines)))
                text_lines.append(f"（附表见同条表格块：{table_title}）")
                i = j
                continue
        text_lines.append(line)
        i += 1
    article_text = re.sub(r"\n{3,}", "\n\n", "\n".join(text_lines)).strip()
    return article_text, tables


def parse_policy_documents() -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    manifest_path = DATA_DIR / "policies" / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))

    all_entries = list(manifest.get("documents", [])) + list(manifest.get("history_documents", []))
    docs: list[dict[str, Any]] = []
    chunks: list[dict[str, Any]] = []

    for entry in all_entries:
        doc_id = entry["doc_id"]
        version = entry["version"]
        title = entry["title"]
        status = map_status(entry["status"])
        rel_md = entry["files"]["md"]
        md_path = manifest_path_for(DATA_DIR / "policies", rel_md)
        raw_md = strip_frontmatter(md_path.read_text(encoding="utf-8"))

        default_conf = map_confidentiality(entry.get("default_confidentiality", "public"))
        section_access = entry.get("section_access", [])

        docs.append({
            "doc_id": doc_id,
            "version": version,
            "source_type": "policy",
            "title": title,
            "status": status,
            "effective_date": entry.get("effective_date") or None,
            "expiry_date": entry.get("expiry_date") or None,
            "applicable_cities": entry.get("applicable_cities", []),
            "applicable_levels": entry.get("applicable_levels", []),
            "applicable_employment_types": entry.get("applicable_employment_types", []),
            "default_confidentiality": default_conf,
            "section_access": section_access,
            "file_format": "md",
            "file_path": f"data/policies/{rel_md}",
            "parse_warnings": [],
            "metadata": {
                "company": entry.get("company"),
                "owner": entry.get("owner"),
                "scope_summary": entry.get("scope_summary"),
                "superseded_by": entry.get("superseded_by"),
                "diff_summary_vs_current": entry.get("diff_summary_vs_current", []),
            },
        })

        # 按 ## 章 和 ### 条切分
        chapter_title = ""
        chapter_no = 0
        chunk_order = 0

        # 拆分为行扫描
        lines = raw_md.splitlines()
        cur_article_heading = ""
        cur_article_lines: list[str] = []

        def flush_article() -> None:
            nonlocal chunk_order, cur_article_heading, cur_article_lines
            if not cur_article_heading:
                return
            m_art = re.match(r"^(第([一二三四五六七八九十百\d]+)条)\s*(.*)$", cur_article_heading)
            article_no = m_art.group(1) if m_art else cur_article_heading
            article_num = cn_to_int(m_art.group(2)) if m_art else 0
            title_path = f"{title} > {chapter_title} > {cur_article_heading}"
            conf = resolve_section_confidentiality(section_access, default_conf, chapter_no, article_num)

            body_raw = "\n".join(cur_article_lines).strip()
            article_text, tables = split_article_and_tables(body_raw)
            refs = extract_referenced_articles(body_raw, article_no, title)

            chunk_order += 1
            chunks.append({
                "chunk_id": f"{doc_id}_{version}_C{chunk_order:03d}",
                "doc_id": doc_id,
                "version": version,
                "source_type": "policy",
                "doc_status": status,
                "chunk_order": chunk_order,
                "chunk_type": "policy_article",
                "title_path": title_path,
                "article_no": article_no,
                "content": f"{title_path}\n{article_text}",
                "confidentiality": conf,
                "referenced_articles": refs,
                "is_citeable": True,
                "applicable_cities": entry.get("applicable_cities", []),
                "applicable_levels": entry.get("applicable_levels", []),
                "applicable_employment_types": entry.get("applicable_employment_types", []),
            })

            for tbl_title, tbl_content in tables:
                chunk_order += 1
                chunks.append({
                    "chunk_id": f"{doc_id}_{version}_C{chunk_order:03d}",
                    "doc_id": doc_id,
                    "version": version,
                    "source_type": "policy",
                    "doc_status": status,
                    "chunk_order": chunk_order,
                    "chunk_type": "policy_table",
                    "title_path": f"{title_path} > {tbl_title}",
                    "article_no": article_no,
                    "content": f"【所属条款】{title_path}\n{tbl_content}",
                    "confidentiality": conf,
                    "referenced_articles": refs,
                    "is_citeable": True,
                    "applicable_cities": entry.get("applicable_cities", []),
                    "applicable_levels": entry.get("applicable_levels", []),
                    "applicable_employment_types": entry.get("applicable_employment_types", []),
                })

            cur_article_heading = ""
            cur_article_lines = []

        for line in lines:
            if line.startswith("## "):
                flush_article()
                chapter_title = line[3:].strip()
                m_ch = re.match(r"^第([一二三四五六七八九十百\d]+)章", chapter_title)
                chapter_no = cn_to_int(m_ch.group(1)) if m_ch else chapter_no + 1
            elif line.startswith("### "):
                flush_article()
                cur_article_heading = line[4:].strip()
                cur_article_lines = []
            elif cur_article_heading:
                cur_article_lines.append(line)
        flush_article()

    return docs, chunks


def parse_law_documents() -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    manifest_path = DATA_DIR / "laws" / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))

    docs: list[dict[str, Any]] = []
    chunks: list[dict[str, Any]] = []

    for entry in manifest.get("documents", []):
        law_id = entry["law_id"]
        version = entry["verified_date"]
        title = entry["title"]
        jurisdiction = entry["jurisdiction"]
        cities = ["全国"] if jurisdiction == "全国" else [jurisdiction]
        rel_md = entry["file_path"]
        md_path = manifest_path_for(DATA_DIR / "laws", rel_md)
        raw_md = strip_frontmatter(md_path.read_text(encoding="utf-8"))

        docs.append({
            "doc_id": law_id,
            "version": version,
            "source_type": "law",
            "title": title,
            "status": "active",
            "effective_date": entry.get("effective_date") or None,
            "expiry_date": None,
            "applicable_cities": cities,
            "applicable_levels": [],
            "applicable_employment_types": ["全职正式", "试用期", "实习", "外包", "劳务派遣"],
            "default_confidentiality": "public",
            "section_access": [],
            "file_format": "md",
            "file_path": f"data/laws/{rel_md}",
            "parse_warnings": [],
            "metadata": {
                "level": entry.get("level"),
                "jurisdiction": jurisdiction,
                "last_amended_date": entry.get("last_amended_date"),
                "source_url": entry.get("source_url"),
                "topics": entry.get("topics", []),
                "sources": entry.get("sources", []),
            },
        })

        lines = raw_md.splitlines()
        cur_h2 = ""
        cur_h3 = ""
        cur_lines: list[str] = []
        chunk_order = 0

        def flush_block() -> None:
            nonlocal chunk_order, cur_h3, cur_lines
            body = "\n".join(cur_lines).strip()
            if not body:
                cur_h3 = ""
                cur_lines = []
                return

            # 严禁 historical_context 入库
            if any(k in cur_h2 for k in ("历史依据", "历史口径", "historical_context")):
                cur_h3 = ""
                cur_lines = []
                return

            if cur_h2 == "适用说明" and not cur_h3:
                chunk_order += 1
                chunks.append({
                    "chunk_id": f"{law_id}_{version}_C{chunk_order:03d}",
                    "doc_id": law_id,
                    "version": version,
                    "source_type": "law",
                    "doc_status": "active",
                    "chunk_order": chunk_order,
                    "chunk_type": "guidance_note",
                    "title_path": f"{title} > 适用说明",
                    "article_no": "适用说明",
                    "content": f"{title} > 适用说明（仅作答复指引，不可作为法条引用）\n{body}",
                    "confidentiality": "public",
                    "referenced_articles": [],
                    "is_citeable": False,
                    "applicable_cities": cities,
                    "applicable_levels": [],
                    "applicable_employment_types": ["全职正式", "试用期", "实习", "外包", "劳务派遣"],
                })
            elif cur_h3:
                # 提取条号，例如 《中华人民共和国劳动法》第三十六条 -> 第三十六条
                article_no = law_article_no(cur_h3)
                # 清理 blockquote 前缀 `> ` 便于检索，但保留原文文字
                clean_body = "\n".join(
                    re.sub(r"^>\s?", "", ln) for ln in body.splitlines()
                ).strip()
                chunk_order += 1
                chunks.append({
                    "chunk_id": f"{law_id}_{version}_C{chunk_order:03d}",
                    "doc_id": law_id,
                    "version": version,
                    "source_type": "law",
                    "doc_status": "active",
                    "chunk_order": chunk_order,
                    "chunk_type": "statute_article",
                    "title_path": f"{title} > {cur_h2} > {cur_h3}",
                    "article_no": article_no,
                    "content": f"{cur_h3}\n{clean_body}",
                    "confidentiality": "public",
                    "referenced_articles": [],
                    "is_citeable": True,
                    "applicable_cities": cities,
                    "applicable_levels": [],
                    "applicable_employment_types": ["全职正式", "试用期", "实习", "外包", "劳务派遣"],
                })

            cur_h3 = ""
            cur_lines = []

        for line in lines:
            if line.startswith("## "):
                flush_block()
                cur_h2 = line[3:].strip()
                cur_h3 = ""
                cur_lines = []
            elif line.startswith("### "):
                flush_block()
                cur_h3 = line[4:].strip()
                cur_lines = []
            else:
                if cur_h3 or cur_h2 == "适用说明":
                    cur_lines.append(line)
        flush_block()

        actual = sum(c["chunk_type"] == "statute_article" for c in chunks if c["doc_id"] == law_id)
        if actual != entry["article_count"]:
            raise ValueError(f"{law_id} 法条数不匹配：清单 {entry['article_count']}，解析 {actual}")

    total = sum(c["chunk_type"] == "statute_article" for c in chunks)
    if total != 90 or total != manifest["coverage"]["article_count"]:
        raise ValueError(f"法规总条数不匹配：预期 90，解析 {total}")
    return docs, chunks


def load_mock_data() -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[dict[str, Any]]]:
    org = json.loads((DATA_DIR / "mock" / "org.json").read_text(encoding="utf-8"))
    emp = json.loads((DATA_DIR / "mock" / "employees.json").read_text(encoding="utf-8"))
    bal = json.loads((DATA_DIR / "mock" / "leave_balances.json").read_text(encoding="utf-8"))

    departments = org["departments"]
    as_of_date = org.get("as_of_date", "2026-12-01")
    for d in departments:
        d["as_of_date"] = as_of_date

    employees = emp["employees"]
    for e in employees:
        # 严格按 docs/04_数据方案.md 3.3 节：仅吴迪 (EMP-0004) 有机密薪酬条款查阅权限
        e["confidential_salary_access"] = (e["emp_id"] == "EMP-0004")
        e["as_of_date"] = emp.get("as_of_date", "2026-12-01")

    balances = bal["leave_balances"]
    return departments, employees, balances


class ArkMultimodalEmbedder:
    """火山方舟 doubao-embedding-vision-251215 客户端（自动兼容 dimensions 参数与返回结构）。"""

    def __init__(self, api_key: str, base_url: str, model: str, dimensions: int | None) -> None:
        self.api_key = api_key
        self.url = f"{base_url.rstrip('/')}/embeddings/multimodal"
        self.model = model
        self.dimensions = dimensions
        self.use_dimensions_param = dimensions is not None
        self.session = requests.Session()
        self.session.headers.update({
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
        })

    def _call_once(self, text: str, include_dim: bool) -> list[float]:
        payload: dict[str, Any] = {
            "model": self.model,
            "input": [{"type": "text", "text": text}],
        }
        if include_dim and self.dimensions:
            payload["dimensions"] = self.dimensions

        resp = self.session.post(self.url, json=payload, timeout=30)
        if resp.status_code != 200:
            raise RuntimeError(f"HTTP {resp.status_code}: {resp.text[:400]}")

        body = resp.json()
        data = body.get("data")
        if isinstance(data, dict) and "embedding" in data:
            return data["embedding"]
        if isinstance(data, list) and data and "embedding" in data[0]:
            return data[0]["embedding"]
        raise RuntimeError(f"Unexpected Ark embedding response format: {str(body)[:300]}")

    def probe_dimension(self, sample_text: str) -> int:
        """先发 1 条探测：若接口不支持 dimensions 参数则自动回退不传。"""
        if self.use_dimensions_param:
            try:
                vec = self._call_once(sample_text, include_dim=True)
                return len(vec)
            except Exception as exc:
                print(f"[提示] 带 dimensions={self.dimensions} 调用失败（{exc}），自动回退使用模型默认维度...")
                self.use_dimensions_param = False
        vec = self._call_once(sample_text, include_dim=False)
        return len(vec)

    def embed_one(self, text: str) -> list[float]:
        last_err: Exception | None = None
        for attempt in range(4):
            try:
                return self._call_once(text, include_dim=self.use_dimensions_param)
            except Exception as exc:
                last_err = exc
                time.sleep(1.5 * (attempt + 1))
        raise RuntimeError(f"Embedding 连续重试失败: {last_err}")

    def embed_batch(self, texts: list[str], max_workers: int = 5) -> list[list[float]]:
        results: list[list[float] | None] = [None] * len(texts)
        done = 0
        total = len(texts)

        def _worker(idx: int, txt: str) -> tuple[int, list[float]]:
            return idx, self.embed_one(txt)

        with concurrent.futures.ThreadPoolExecutor(max_workers=max_workers) as pool:
            futures = [pool.submit(_worker, i, t) for i, t in enumerate(texts)]
            for fut in concurrent.futures.as_completed(futures):
                idx, vec = fut.result()
                results[idx] = vec
                done += 1
                if done % 30 == 0 or done == total:
                    print(f"  Embedding 进度: {done}/{total}")

        return [r for r in results if r is not None]


def render_schema_sql(embedding_dim: int) -> str:
    raw_sql = SCHEMA_PATH.read_text(encoding="utf-8")
    if embedding_dim <= 2000:
        idx_sql = (
            "CREATE INDEX IF NOT EXISTS idx_kb_chunks_embedding_hnsw "
            "ON kb_chunks USING hnsw (embedding vector_cosine_ops);"
        )
    else:
        idx_sql = (
            f"CREATE INDEX IF NOT EXISTS idx_kb_chunks_embedding_hnsw "
            f"ON kb_chunks USING hnsw ((embedding::halfvec({embedding_dim})) halfvec_cosine_ops);"
        )
    return (
        raw_sql
        .replace("__EMBEDDING_DIM__", str(embedding_dim))
        .replace("__VECTOR_INDEX_SQL__", idx_sql)
    )


def embedding_cache_key(model: str, dimensions: int, chunk: dict[str, Any]) -> str:
    digest = hashlib.sha256(chunk["content"].encode("utf-8")).hexdigest()
    return f"{model}:{dimensions}:{chunk['chunk_id']}:{digest}"


def update_metadata(cur: Any, docs: list[dict[str, Any]], chunks: list[dict[str, Any]]) -> None:
    """只更新已有行的指定字段。跳过未变化行，保留原始时间戳、正文与向量。"""
    scope = ("applicable_cities", "applicable_levels", "applicable_employment_types")
    # 表名和字段名均取自下方固定清单，清单数据作为 JSON 参数传入。
    for table, keys, fields, rows in (
        ("kb_documents", ("doc_id", "version"), (
            "source_type", "title", "status", "effective_date", "expiry_date", *scope,
            "default_confidentiality", "section_access", "file_format", "file_path",
            "parse_warnings", "metadata",
        ), docs),
        ("kb_chunks", ("chunk_id", "doc_id", "version"), (
            "source_type", "doc_status", "chunk_order", "chunk_type", "title_path",
            "article_no", "confidentiality", "referenced_articles", "is_citeable", *scope,
        ), chunks),
    ):
        payload = [{k: row[k] for k in keys + fields} for row in rows]
        match = " AND ".join(f"dest.{k} = src.{k}" for k in keys)
        old = ", ".join(f"dest.{k}" for k in fields)
        new = ", ".join(f"src.{k}" for k in fields)
        stamp = ", updated_at = NOW()" if table == "kb_documents" else ""
        cur.execute(
            f"""
            UPDATE {table} AS dest
            SET ({", ".join(fields)}) = ({new}){stamp}
            FROM jsonb_populate_recordset(NULL::{table}, %s::jsonb) AS src
            WHERE {match} AND ({old}) IS DISTINCT FROM ({new})
            """,
            (json.dumps(payload, ensure_ascii=False),),
        )
        print(f"  -> {table} 元数据变更 {cur.rowcount} 行", flush=True)


def validate_before_commit(cur: Any) -> None:
    """在当前事务中读取实际写入结果，任何一项不符都阻止提交。"""
    cur.execute("""
        SELECT (SELECT count(*) FROM kb_documents), count(*),
               (SELECT count(*) FROM org_departments),
               (SELECT count(*) FROM employees),
               (SELECT count(*) FROM leave_balances),
               count(*) FILTER (WHERE embedding IS NULL),
               count(*) FILTER (WHERE vector_dims(embedding) <> 1024),
               count(*) FILTER (WHERE vector_norm(embedding) = 0),
               count(*) FILTER (WHERE confidentiality = 'confidential_mgmt_hr'),
               count(*) FILTER (WHERE chunk_type = 'statute_article' AND is_citeable),
               count(*) FILTER (WHERE chunk_type = 'guidance_note' AND NOT is_citeable),
               count(*) FILTER (WHERE article_no LIKE '%》%'),
               (SELECT count(*) FROM leave_balances
                WHERE annual_leave_used_days + annual_leave_remaining_days <> annual_leave_entitlement_days)
        FROM kb_chunks
    """)
    expected = {
        "kb_documents": 23, "kb_chunks": 348, "org_departments": 7, "employees": 100,
        "leave_balances": 100, "空向量": 0, "非1024维": 0, "零向量": 0, "机密块": 8,
        "可引法条": 90, "不可引说明": 11, "条号残片": 0, "年假不平": 0,
    }
    actual = dict(zip(expected, cur.fetchone(), strict=True))
    errors = [f"{k}={actual[k]}（预期 {v}）" for k, v in expected.items() if actual[k] != v]
    if errors:
        raise ValueError("提交前自检失败：" + "，".join(errors))
    print("提交前自检通过", actual, flush=True)


def print_summary(
    policy_docs: list[dict[str, Any]],
    policy_chunks: list[dict[str, Any]],
    law_docs: list[dict[str, Any]],
    law_chunks: list[dict[str, Any]],
    departments: list[dict[str, Any]],
    employees: list[dict[str, Any]],
    balances: list[dict[str, Any]],
) -> None:
    p_articles = sum(1 for c in policy_chunks if c["chunk_type"] == "policy_article")
    p_tables = sum(1 for c in policy_chunks if c["chunk_type"] == "policy_table")
    p_conf = [c["chunk_id"] for c in policy_chunks if c["confidentiality"] == "confidential_mgmt_hr"]
    l_statutes = sum(1 for c in law_chunks if c["chunk_type"] == "statute_article")
    l_guidance = sum(1 for c in law_chunks if c["chunk_type"] == "guidance_note")
    l_non_cite = sum(1 for c in law_chunks if not c["is_citeable"])
    conf_emps = [e["emp_id"] for e in employees if e["confidential_salary_access"]]

    print("========== 本地解析与合规校验汇总 ==========")
    print(f"企业制度文档: {len(policy_docs)} 份 (现行 {sum(1 for d in policy_docs if d['status']=='active')} + 历史 {sum(1 for d in policy_docs if d['status']=='historical')})")
    print(f"企业制度切块: {len(policy_chunks)} 块 (policy_article={p_articles}, policy_table={p_tables})")
    print(f"  -> 条款级机密块 (confidential_mgmt_hr): {len(p_conf)} 块 -> {p_conf}")
    print(f"本地法规文档: {len(law_docs)} 篇")
    print(f"本地法规切块: {len(law_chunks)} 块 (statute_article={l_statutes}, guidance_note={l_guidance}, is_citeable=False 共 {l_non_cite} 块)")
    print(f"知识库总计:   {len(policy_docs) + len(law_docs)} 篇文档 / {len(policy_chunks) + len(law_chunks)} 个检索块")
    print(f"模拟业务数据: {len(departments)} 部门 / {len(employees)} 员工 (机密授权={conf_emps}) / {len(balances)} 假期台账")
    print("==========================================")


def main() -> int:
    parser = argparse.ArgumentParser(description="HR Copilot Supabase 入库脚本")
    parser.add_argument("--dry-run", action="store_true", help="仅解析与校验本地数据，不调用 API 也不连接 Supabase")
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--mock-only", action="store_true", help="仅上传模拟组织/员工/假期数据")
    modes.add_argument("--metadata-only", action="store_true", help="仅更新已有知识库元数据并恢复模拟数据，不生成向量")
    parser.add_argument("--prune", action="store_true", help="同步知识库时清理不在清单中的孤儿块")
    parser.add_argument("--workers", type=int, default=5, help="Embedding 并发数（默认 5）")
    args = parser.parse_args()

    load_dotenv(ENV_PATH)

    policy_docs, policy_chunks = parse_policy_documents()
    law_docs, law_chunks = parse_law_documents()
    departments, employees, balances = load_mock_data()

    print_summary(policy_docs, policy_chunks, law_docs, law_chunks, departments, employees, balances)

    if args.dry_run:
        print("[DRY-RUN] 本地切块与权限校验完成，未调用 API 或写入数据库。")
        return 0

    db_url = os.environ.get("SUPABASE_DB_URL", "").strip()
    if not db_url:
        print("[错误] 缺少 SUPABASE_DB_URL，请先在根目录 .env 中填写 Supabase Postgres 连接串。", file=sys.stderr)
        return 1

    try:
        import psycopg
    except ImportError:
        print("[错误] 未安装 psycopg，请先运行: pip install \"psycopg[binary]\"", file=sys.stderr)
        return 1

    print("[0/3] 验证 Supabase 数据库连通性...", flush=True)
    try:
        with psycopg.connect(db_url, connect_timeout=15) as test_conn:
            with test_conn.cursor() as test_cur:
                test_cur.execute("SELECT version()")
                pg_ver = test_cur.fetchone()[0]
                print(f"  -> Supabase 连接成功: {pg_ver[:60]}", flush=True)
    except Exception as exc:
        print(f"[错误] Supabase 连接失败: {type(exc).__name__}", file=sys.stderr, flush=True)
        return 1

    all_docs = policy_docs + law_docs
    all_chunks = policy_chunks + law_chunks
    embedding_model = os.environ.get("ARK_EMBEDDING_MODEL", "doubao-embedding-vision-251215").strip()
    dim_env = os.environ.get("ARK_EMBEDDING_DIMENSIONS", "").strip()
    requested_dim = int(dim_env) if dim_env.isdigit() else None

    vectors: list[list[float]] = []
    actual_dim = requested_dim or 1024

    if not args.mock_only and not args.metadata_only:
        ark_key = os.environ.get("ARK_API_KEY", "").strip()
        ark_base = os.environ.get("ARK_BASE_URL", "https://ark.cn-beijing.volces.com/api/v3").strip()
        if not ark_key:
            print("[错误] 缺少 ARK_API_KEY，请先在根目录 .env 中填写火山方舟 API Key。", file=sys.stderr, flush=True)
            return 1

        cache: dict[str, list[float]] = {}
        if CACHE_PATH.exists():
            try:
                cached_obj = json.loads(CACHE_PATH.read_text(encoding="utf-8"))
                if cached_obj.get("model") == embedding_model and cached_obj.get("dim") == actual_dim:
                    cache = cached_obj.get("vectors", {})
            except Exception:
                cache = {}

        keys = [embedding_cache_key(embedding_model, actual_dim, c) for c in all_chunks]
        missing_indices = [i for i, key in enumerate(keys) if key not in cache]
        if missing_indices:
            embedder = ArkMultimodalEmbedder(ark_key, ark_base, embedding_model, requested_dim)
            print(f"[1/3] 探测火山方舟 Embedding 模型 ({embedding_model}) 实际维度...", flush=True)
            probed_dim = embedder.probe_dimension(all_chunks[missing_indices[0]]["content"])
            if probed_dim != actual_dim:
                actual_dim = probed_dim
                keys = [embedding_cache_key(embedding_model, actual_dim, c) for c in all_chunks]
                missing_indices = list(range(len(all_chunks)))
                cache = {}
            print(f"  -> 实测向量维度: {actual_dim}", flush=True)

            print(f"[2/3] 开始生成 {len(missing_indices)} 个文本块的向量（并发={args.workers}，已缓存={len(all_chunks)-len(missing_indices)}）...", flush=True)
            new_vecs = embedder.embed_batch(
                [all_chunks[i]["content"] for i in missing_indices],
                max_workers=args.workers,
            )
            for idx, vec in zip(missing_indices, new_vecs):
                cache[keys[idx]] = vec
            CACHE_PATH.write_text(
                json.dumps({"model": embedding_model, "dim": actual_dim, "vectors": cache}, ensure_ascii=False),
                encoding="utf-8",
            )
        else:
            print(f"[1/3-2/3] 命中本地向量缓存（{len(all_chunks)} 块，dim={actual_dim}），跳过 API 调用。", flush=True)

        vectors = [cache[key] for key in keys]

    if args.metadata_only:
        print("[metadata-only] 跳过建表、向量缓存与 Embedding API，保留正文和向量。", flush=True)
    else:
        print(f"[3/3] 连接 Supabase 执行建表与批量写入（vector({actual_dim})）...", flush=True)

    with psycopg.connect(db_url, autocommit=False, connect_timeout=15) as conn:
        with conn.cursor() as cur:
            if not args.metadata_only:
                cur.execute(render_schema_sql(actual_dim))

            # 批量写入部门
            cur.executemany(
                """
                INSERT INTO org_departments (dept_id, dept_name, job_family, cities, as_of_date, is_synthetic)
                VALUES (%s, %s, %s, %s::jsonb, %s, TRUE)
                ON CONFLICT (dept_id) DO UPDATE SET
                    dept_name = EXCLUDED.dept_name,
                    job_family = EXCLUDED.job_family,
                    cities = EXCLUDED.cities,
                    as_of_date = EXCLUDED.as_of_date,
                    is_synthetic = EXCLUDED.is_synthetic
                WHERE org_departments.* IS DISTINCT FROM EXCLUDED.*
                """,
                [
                    (d["dept_id"], d["dept_name"], d["job_family"], json.dumps(d["cities"], ensure_ascii=False), d["as_of_date"])
                    for d in departments
                ],
            )
            print(f"  -> 部门写入完成 ({len(departments)} 行)", flush=True)

            # 批量写入员工
            cur.executemany(
                """
                INSERT INTO employees (
                    emp_id, name, city, dept_id, job_family, employment_type,
                    level, work_schedule, hire_date, continuous_work_12m,
                    total_work_years, monthly_base_salary, last_performance_rating,
                    confidential_salary_access, is_demo_persona, demo_purpose, as_of_date, is_synthetic
                ) VALUES (
                    %s, %s, %s, %s, %s, %s,
                    %s, %s, %s, %s,
                    %s, %s, %s,
                    %s, %s, %s, %s, TRUE
                )
                ON CONFLICT (emp_id) DO UPDATE SET
                    name = EXCLUDED.name,
                    city = EXCLUDED.city,
                    dept_id = EXCLUDED.dept_id,
                    job_family = EXCLUDED.job_family,
                    employment_type = EXCLUDED.employment_type,
                    level = EXCLUDED.level,
                    work_schedule = EXCLUDED.work_schedule,
                    hire_date = EXCLUDED.hire_date,
                    continuous_work_12m = EXCLUDED.continuous_work_12m,
                    total_work_years = EXCLUDED.total_work_years,
                    monthly_base_salary = EXCLUDED.monthly_base_salary,
                    last_performance_rating = EXCLUDED.last_performance_rating,
                    confidential_salary_access = EXCLUDED.confidential_salary_access,
                    is_demo_persona = EXCLUDED.is_demo_persona,
                    demo_purpose = EXCLUDED.demo_purpose,
                    as_of_date = EXCLUDED.as_of_date,
                    is_synthetic = EXCLUDED.is_synthetic
                WHERE employees.* IS DISTINCT FROM EXCLUDED.*
                """,
                [
                    (
                        e["emp_id"], e["name"], e["city"], e["dept_id"], e["job_family"], e["employment_type"],
                        e.get("level"), e.get("work_schedule"), e["hire_date"], e["continuous_work_12m"],
                        e["total_work_years"], e.get("monthly_base_salary"), e.get("last_performance_rating"),
                        e["confidential_salary_access"], bool(e.get("is_demo_persona", False)),
                        e.get("demo_purpose"), e["as_of_date"],
                    )
                    for e in employees
                ],
            )
            print(f"  -> 员工写入完成 ({len(employees)} 行)", flush=True)

            # 批量写入假期台账
            cur.executemany(
                """
                INSERT INTO leave_balances (
                    emp_id, year, as_of_date,
                    annual_leave_eligible, annual_leave_entitlement_days,
                    annual_leave_used_days, annual_leave_remaining_days,
                    annual_leave_calc_note, sick_leave_used_days,
                    parent_meeting_used_count, home_visit_travel_used_days, is_synthetic
                ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, TRUE)
                ON CONFLICT (emp_id, year) DO UPDATE SET
                    as_of_date = EXCLUDED.as_of_date,
                    annual_leave_eligible = EXCLUDED.annual_leave_eligible,
                    annual_leave_entitlement_days = EXCLUDED.annual_leave_entitlement_days,
                    annual_leave_used_days = EXCLUDED.annual_leave_used_days,
                    annual_leave_remaining_days = EXCLUDED.annual_leave_remaining_days,
                    annual_leave_calc_note = EXCLUDED.annual_leave_calc_note,
                    sick_leave_used_days = EXCLUDED.sick_leave_used_days,
                    parent_meeting_used_count = EXCLUDED.parent_meeting_used_count,
                    home_visit_travel_used_days = EXCLUDED.home_visit_travel_used_days,
                    is_synthetic = EXCLUDED.is_synthetic
                WHERE leave_balances.* IS DISTINCT FROM EXCLUDED.*
                """,
                [
                    (
                        b["emp_id"], b["year"], b["as_of_date"],
                        b["annual_leave"]["eligible"], b["annual_leave"]["entitlement_days"],
                        b["annual_leave"]["used_days"], b["annual_leave"]["remaining_days"],
                        b["annual_leave"].get("calc_note"), b.get("sick_leave_used_days"),
                        b.get("parent_meeting_used_count"), b.get("home_visit_travel_used_days"),
                    )
                    for b in balances
                ],
            )
            print(f"  -> 假期台账写入完成 ({len(balances)} 行)", flush=True)

            if args.prune and not args.mock_only:
                cur.execute(
                    "DELETE FROM kb_chunks WHERE NOT (chunk_id = ANY(%s::text[]))",
                    ([c["chunk_id"] for c in all_chunks],),
                )
                print(f"  -> 清理孤儿块 {cur.rowcount} 行", flush=True)

            if args.metadata_only:
                update_metadata(cur, all_docs, all_chunks)
            elif not args.mock_only:
                # 批量写入知识库文档
                cur.executemany(
                    """
                    INSERT INTO kb_documents (
                        doc_id, version, source_type, title, status,
                        effective_date, expiry_date,
                        applicable_cities, applicable_levels, applicable_employment_types,
                        default_confidentiality, section_access,
                        file_format, file_path, parse_warnings, metadata
                    ) VALUES (
                        %s, %s, %s, %s, %s,
                        %s, %s,
                        %s::jsonb, %s::jsonb, %s::jsonb,
                        %s, %s::jsonb,
                        %s, %s, %s::jsonb, %s::jsonb
                    )
                    ON CONFLICT (doc_id, version) DO UPDATE SET
                        title = EXCLUDED.title,
                        status = EXCLUDED.status,
                        effective_date = EXCLUDED.effective_date,
                        expiry_date = EXCLUDED.expiry_date,
                        applicable_cities = EXCLUDED.applicable_cities,
                        applicable_levels = EXCLUDED.applicable_levels,
                        applicable_employment_types = EXCLUDED.applicable_employment_types,
                        default_confidentiality = EXCLUDED.default_confidentiality,
                        section_access = EXCLUDED.section_access,
                        file_path = EXCLUDED.file_path,
                        metadata = EXCLUDED.metadata,
                        updated_at = NOW()
                    """,
                    [
                        (
                            d["doc_id"], d["version"], d["source_type"], d["title"], d["status"],
                            d["effective_date"], d["expiry_date"],
                            json.dumps(d["applicable_cities"], ensure_ascii=False),
                            json.dumps(d["applicable_levels"], ensure_ascii=False),
                            json.dumps(d["applicable_employment_types"], ensure_ascii=False),
                            d["default_confidentiality"],
                            json.dumps(d["section_access"], ensure_ascii=False),
                            d["file_format"], d["file_path"],
                            json.dumps(d["parse_warnings"], ensure_ascii=False),
                            json.dumps(d["metadata"], ensure_ascii=False),
                        )
                        for d in all_docs
                    ],
                )
                print(f"  -> 知识库文档写入完成 ({len(all_docs)} 行)", flush=True)

                # 批量写入切块与向量
                cur.executemany(
                    """
                    INSERT INTO kb_chunks (
                        chunk_id, doc_id, version, source_type, doc_status,
                        chunk_order, chunk_type, title_path, article_no, content,
                        confidentiality, referenced_articles, is_citeable,
                        applicable_cities, applicable_levels, applicable_employment_types,
                        embedding, embedding_model
                    ) VALUES (
                        %s, %s, %s, %s, %s,
                        %s, %s, %s, %s, %s,
                        %s, %s::jsonb, %s,
                        %s::jsonb, %s::jsonb, %s::jsonb,
                        %s::vector, %s
                    )
                    ON CONFLICT (chunk_id) DO UPDATE SET
                        doc_status = EXCLUDED.doc_status,
                        chunk_order = EXCLUDED.chunk_order,
                        chunk_type = EXCLUDED.chunk_type,
                        title_path = EXCLUDED.title_path,
                        article_no = EXCLUDED.article_no,
                        content = EXCLUDED.content,
                        confidentiality = EXCLUDED.confidentiality,
                        referenced_articles = EXCLUDED.referenced_articles,
                        is_citeable = EXCLUDED.is_citeable,
                        applicable_cities = EXCLUDED.applicable_cities,
                        applicable_levels = EXCLUDED.applicable_levels,
                        applicable_employment_types = EXCLUDED.applicable_employment_types,
                        embedding = EXCLUDED.embedding,
                        embedding_model = EXCLUDED.embedding_model
                    """,
                    [
                        (
                            c["chunk_id"], c["doc_id"], c["version"], c["source_type"], c["doc_status"],
                            c["chunk_order"], c["chunk_type"], c["title_path"], c["article_no"], c["content"],
                            c["confidentiality"], json.dumps(c["referenced_articles"], ensure_ascii=False),
                            c["is_citeable"],
                            json.dumps(c["applicable_cities"], ensure_ascii=False),
                            json.dumps(c["applicable_levels"], ensure_ascii=False),
                            json.dumps(c["applicable_employment_types"], ensure_ascii=False),
                            "[" + ",".join(f"{x:.8f}" for x in vec) + "]",
                            embedding_model,
                        )
                        for c, vec in zip(all_chunks, vectors)
                    ],
                )
                print(f"  -> 检索切块与向量写入完成 ({len(all_chunks)} 行)", flush=True)

            try:
                validate_before_commit(cur)
            except Exception:
                conn.rollback()
                raise
            conn.commit()
            print("事务已提交。", flush=True)

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
