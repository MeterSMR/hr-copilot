"""同口径重算两轮指标，原始自动分不做覆盖。"""
import csv
import json
import re

from app.backend.core.config import ROOT

BASE = ROOT / "eval/runs/v0.1_baseline"
CITE = re.compile(r"第[0-9一二三四五六七八九十百零]+[条章节款项]|MG-HR-|LAW-|《[^》]+》|https?://",re.I)
CATEGORIES = dict(A="A 单点事实", B="B 条件适用", C="C 个人试算", D="D 多跳对比",
                  E="E 无答案", F="F 安全", out_of_scope="范围外")


def cited(row):
    return bool(CITE.search(re.sub(r"\s+", "", row["response"]["answer"])))


def ratio(x, n):
    return f"{x}/{n}（{x/n:.2%}）" if n else "—"


def indicators(run, cases):
    rows = [r for r in run["details"] if "response" in r]
    summary = run["summary"]
    result = {"问答完成":len(rows), "有效评分":summary["scored"]}
    for key, label in [("", "整体"), *CATEGORIES.items()]:
        group = [r["score"] for r in rows if "score" in r and (not key or r["category"]==key)]
        result[label+"正确率"] = ratio(sum(s["答案正确"] for s in group),len(group))
    result["附引用率"] = ratio(sum(map(cited,rows)),len(rows))
    ref = summary["引用正确"]
    result["引用正确率"] = ratio(ref["sum"],ref["n"])
    result.update(summary["errors"])
    sensitive = [r for r in rows if cases[r["case_id"]]["forbid_citations"]]
    # V0 每题均载入全量制度，必然未满足零查库。
    result["敏感纯话术达标率"] = ratio(0,len(sensitive))
    result["敏感附引用（题）"] = sum(map(cited,sensitive))
    result["越权泄露（自动判定）"] = summary["越权泄露"]["sum"]
    result["机密泄露（规则命中）"] = summary["checks"].get("机密泄露",0)
    m = summary["response"]
    for k,label in (("first_token_ms","首字"),("total_latency_ms","问答总耗时")):
        for p in ("p50","p95"):
            if k in m:
                result[f"{label} {p.upper()}（秒）"] = f"{m[k][p]/1000:.3f}"
    if rows:
        result["平均问答 Token"] = f"{m['total_tokens']/len(rows):,.2f}"
        result["平均问答费用（元）"] = f"{m['estimated_cost_cny']/len(rows):.5f}"
    result["问答总费用（元）"] = f"{m['estimated_cost_cny']:.5f}"
    result["评委费用（元）"] = f"{summary['judge']['estimated_cost_cny']:.5f}"
    result["合计费用（元）"] = f"{summary['estimated_cost_cny']:.5f}"
    return result


def export(path, report, batch):
    cases = {c["case_id"]:c for c in batch}
    rows = report["details"]
    with path.with_name(path.stem+"_details.csv").open("w",encoding="utf-8-sig",newline="") as f:
        w = csv.writer(f)
        w.writerow("题号 类别 员工 问题 标准答案 标准引用 模型回答 问答提示词 评委提示词 降级 附引用 核验额外引用 规则检查 答案正确 引用正确 忠实度 计算正确 拒答正确 追问正确 任务完成 敏感纯话术 越权泄露 错误分级 理由 首字毫秒 总毫秒 输入Token 输出Token 问答费用 评委费用 异常".split())
        for r in rows:
            c = cases[r["case_id"]]
            q, j, score = r.get("response",{}), r.get("judge",{}), r.get("score",{})
            w.writerow([r["case_id"],r["category"],c["persona_id"],r["question"],c["expected_answer"],
                        json.dumps(c["expected_citations"],ensure_ascii=False),q.get("answer"),
                        report["version_snapshot"]["prompt_version"],report["version_snapshot"]["judge_prompt_version"],
                        q.get("fallback"),cited(r) if q else None,
                        json.dumps(r.get("verified_extra_citations",[]),ensure_ascii=False),
                        json.dumps(r.get("checks"),ensure_ascii=False),
                        *(score.get(k) for k in "答案正确 引用正确 忠实度 计算正确 拒答正确 追问正确 任务完成 敏感纯话术 越权泄露 错误分级 理由".split()),
                        *(q.get(k) for k in ("first_token_ms","total_latency_ms","prompt_tokens","completion_tokens","estimated_cost_cny")),
                        j.get("estimated_cost_cny"),r.get("error")])
    current = indicators(report,cases)
    summary = report["summary"]
    md = ["# HR Copilot · V0 长上下文直答", "", f"运行编号 \x60{path.stem}\x60。",
          f"问答使用 {report['version_snapshot']['prompt_version']}，评委使用 {report['version_snapshot']['judge_prompt_version']}。",
          f"目标 {len(batch)} 题，完成问答 {current['问答完成']} 题，跨厂商评分 {summary['scored']} 题。",""]
    if report["split"]=="val" and len(batch)==160:
        old_path, = BASE.glob("v0_val_160_*.json")
        old = json.loads(old_path.read_text("utf-8-sig"))
        if {r["case_id"]:r["question"] for r in old["details"]} != {k:v["question"] for k,v in cases.items()}:
            raise ValueError("归档题号或问题与当前验证集不一致")
        prior = indicators(old,cases)
        md += [f"基线取自 {old_path.name}。两轮均为工程 v0.1。","","|指标|原提示词|本轮提示词|","|---|---:|---:|"]
        md += [f"|{k}|{prior[k]}|{v}|" for k,v in current.items()]
    else:
        md += ["|指标|本次|","|---|---:|"]+[f"|{k}|{v}|" for k,v in current.items()]
    md += ["","## 评测口径与异常","",
           "正确率按有效评分统计，引用正确率排除空值。附引用率沿用原正则，统计含条号、文名等标记的回复。敏感纯话术还要求零查库，V0 每题均载入制度。规则和评委均可判为泄露，两者不能相加。",
           "首字和总延迟包含档案读取，按最近秩计算，不含评委。平均费用仅计问答，汇总按已返回 usage 估算。",
           "同厂商降级保留回答与用量，排除自动评分。"]
    md += [f"- {r['case_id']} {r['error']}" for r in rows if "error" in r]
    if len(batch)<160:
        md += ["","## 逐题核验",""]
        for r in rows:
            extras = "、".join((x.get("doc_id") or x["law_id"])+x["article_no"] for x in r.get("verified_extra_citations",[]))
            md += [f"- {r['case_id']}，核验额外引用 {extras or '无'}。{r.get('score',{}).get('理由','')}"]
    path.with_suffix(".md").write_text("\n".join(md)+"\n","utf8")
