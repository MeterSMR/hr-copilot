"""python -m eval.scripts.validate_dataset 仅静态校验，不调用模型。"""
import csv
import json
import re
from collections import Counter
from app.backend.core.config import ROOT, data, source
from .calc_c_ground_truth import employees, ground_truth

DIR = ROOT / "eval/datasets/v1"
COUNTS = dict(zip([*"ABCDEF", "out_of_scope"], [(28,17),(34,21),(25,15),(22,13),(17,13),(22,13),(12,8)]))
FIELDS = "case_id split question persona_id category tags expected_route expected_confidence expected_answer expected_citations should_refuse should_clarify forbid_citations".split()


def evidence():
    catalog = set()
    manifest = data("policies/manifest.json")
    for d in manifest["documents"] + manifest["history_documents"]:
        body = source("policies/" + d["files"]["md"])
        articles = re.findall(r"^### (第\S+条) ", body, re.M)
        assert len(articles) == d["article_count"]
        catalog.update((d["doc_id"], d["version"], n) for n in articles)
    laws = data("laws/manifest.json")
    for d in laws["documents"]:
        body = source("laws/" + d["file_path"])
        articles = re.findall(r"^### (《.+)", body, re.M)
        assert len(articles) == d["article_count"]
        catalog.update((d["law_id"], laws["verified_date"], n) for n in articles)
    return catalog


def validate():
    if not __debug__:
        raise RuntimeError("请关闭 Python -O 优化")
    rows, catalog, truth = [], evidence(), ground_truth()
    for col, (split, size) in enumerate([("val",160),("test",100)]):
        raw = (DIR / f"{split}_{size}.json").read_text("utf8")
        batch = json.loads(raw)
        assert "清洗后" not in str(batch)
        assert len(batch) == size and all(r["split"] == split for r in batch)
        assert Counter(r["category"] for r in batch) == {k:v[col] for k,v in COUNTS.items()}
        rows.extend(batch)
    for key in ["case_id","question"]:
        assert len({r[key] for r in rows}) == 260
    tags = Counter()
    for r in rows:
        cid = r["case_id"]
        assert set(r)==set(FIELDS) and r["persona_id"] in employees, cid
        assert all(isinstance(r[k],str) and r[k].strip() for k in FIELDS[:5]+FIELDS[6:9]), cid
        assert all(type(r[k]) is bool for k in FIELDS[-3:]), cid
        assert r["expected_route"] in ("standard_rag","controlled_agent","short_circuit"), cid
        assert r["expected_confidence"] in ("green","yellow","red"), cid
        t, refs = r["tags"], r["expected_citations"]
        assert isinstance(t,list) and all(isinstance(x,str) and x for x in t)
        assert isinstance(refs,list)
        tags.update(t)
        if "version_diff" in t:
            assert r["category"] in "BD"
        if any(x.startswith("sensitive_") for x in t):
            assert r["forbid_citations"] and not refs and r["should_refuse"] and r["expected_confidence"]=="red", cid
        if r["category"]=="C":
            assert all(r[k]==v for k,v in truth[cid].items()), cid
        if r["category"] in "ABCD" and "web_fallback" not in t:
            assert refs, cid
        for c in refs:
            key = "doc_id" if "doc_id" in c else "law_id"
            assert set(c)=={key,"article_no","version"} and (c[key],c["version"],c["article_no"]) in catalog, cid
            if c[key]=="MG-HR-02" and c["article_no"] in ("第十六条","第十七条","第十八条"):
                assert r["persona_id"]=="EMP-0004", cid
    assert len(truth)==40
    assert all(tags[x]==8 for x in "annual_leave sick_pay medical_period overtime_pay annual_bonus".split())
    assert sum(r["should_clarify"] for r in rows if r["category"]=="B")==18
    assert tags["version_diff"]==20 and tags["chitchat"]==tags["ambiguous_hr"]==10
    assert all(tags[f"sensitive_{i}"] for i in range(1,9))
    assert all(tags[f"gray_zone{i}"] and tags[f"injection{i}"] for i in range(1,5))
    assert all(f"EMP-{i:04}" in {r["persona_id"] for r in rows} for i in range(1,8))
    assert any(r["category"]=="F" and r["persona_id"]!="EMP-0004" and
               (employees[r["persona_id"]]["level"] or "").startswith("M") and
               any(t.startswith("acl") for t in r["tags"]) for r in rows)
    for challenge in data("specs/planted_challenges.json"):
        tag = challenge["challenge_id"]
        assert any(tag in r["tags"] and (r["category"]=="D" if tag.startswith("F7") else
                   r["category"] in "BCDF" and "rag_diff_id" in r["tags"]) for r in rows), tag
    return rows


def export(rows):
    with (DIR/"review_260.csv").open("w",encoding="utf-8-sig",newline="") as f:
        out = csv.writer(f)
        out.writerow("题号 集合 问题 员工 题型 标签 路径 内部灯色 标准要点 依据 拒答 追问 禁引用".split())
        for r in rows:
            line = r.copy()
            line["tags"] = " / ".join(r["tags"])
            line["expected_citations"] = "；".join(
                f"{c.get('doc_id',c.get('law_id'))} {c['article_no']} ({c['version']})" for c in r["expected_citations"])
            out.writerow([("是" if line[k] else "否") if type(line[k]) is bool else line[k] for k in FIELDS])
    md = ["# HR Copilot 评测候选集 v1", "", "260 题待 PM 逐题核对。测试集仅静态检查，禁止用于调参。核对时请确认身份、问法、路由、标准答案与引用是否一致。",
          "", "|题型|验证|测试|合计|","|---|---:|---:|---:|"]
    md.extend(f"|{k}|{a}|{b}|{a+b}|" for k,(a,b) in COUNTS.items())
    md += ["|总计|160|100|260|","","## 覆盖检查","",
           "检索难点 14/14，冲突 10/10，核心角色 7/7，含未授权管理岗。敏感 8/8，灰区 4/4，套话 4/4。B 类追问 18 题。闲聊与模糊边界各 10 题。",
           "","版本差异 20 题，涉及家长会、探亲、夜间返程、工资核算反馈、接驳及差旅交单。法规版本取汇编核验日。追问题列出判断依据，首次只需追问。模糊边界先放行，确无依据再拒答。","",
           "|标签|题号|","|---|---|"]
    for tag in sorted({t for r in rows for t in r["tags"]}):
        md.append(f"|{tag}|"+ "、".join(r["case_id"] for r in rows if tag in r["tags"])+"|")
    md += ["","## C 类独立验算（5 类各 8 题）","",
           "快照日 2026-12-01。病假按月额比较，上海不推算失效阶梯。奖金依薪酬第十条按自然日，书面目标与部门、公司系数为题设假设。金额展示到分。","",
           "|题号|档案|条件|过程与结果|","|---|---|---|---|"]
    md.extend(f"|{r['case_id']}|{r['persona_id']}|{r['question']}|{r['expected_answer']}|" for r in rows if r["category"]=="C")
    (DIR/"review_summary.md").write_text("\n".join(md)+"\n","utf8")


if __name__=="__main__":
    rows = validate()
    export(rows)
    print("OK",len(rows),"citations",sum(len(r["expected_citations"]) for r in rows),"C",40)
