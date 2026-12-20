"""读取冻结的验证集结果，比较同一答案的两份评审记录。"""
import csv
import hashlib
import json

from app.backend.core.config import MODELS, ROOT


def load_source(path, cases, prompt, judge_prompt):
    path = path.resolve(strict=True)
    if not path.is_relative_to(ROOT/"eval/runs") or path.suffix != ".json":
        raise ValueError("来源必须为 eval/runs 下的结果")
    raw = path.read_bytes()
    src = json.loads(raw.decode("utf-8-sig"))
    rows = {r["case_id"]:r for r in src["details"]}
    if (src["split"]!="val" or src["version"]!="v0" or src["run_id"]!=path.stem
            or len(rows)!=160 or len(src["details"])!=160 or len(cases)!=160
            or set(rows)!={c["case_id"] for c in cases}):
        raise ValueError("需要完整的 V0 验证集归档")
    for field, name in [("prompt_version",prompt),("judge_prompt_version",judge_prompt)]:
        filename = name+".md"
        if (src["version_snapshot"][field]!=filename or
                (path.parent/"prompts"/filename).read_bytes()!=(ROOT/"prompts"/filename).read_bytes()):
            raise ValueError("重评提示词与归档不同")
    for c in cases:
        r = rows[c["case_id"]]
        q = r["response"]
        if (r["category"]!=c["category"] or r["question"]!=c["question"]
                or q["profile_snapshot"]["emp_id"]!=c["persona_id"]
                or not q["answer"].strip() or not r.get("score")
                or q["version_snapshot"]["prompt_version"]!=prompt+".md"
                or any(q.get(k) is None for k in ("first_token_ms","total_latency_ms",
                       "prompt_tokens","completion_tokens","estimated_cost_cny"))):
            raise ValueError("源记录不完整或与题库不同 "+c["case_id"])
    return rows, dict(source_run_id=src["run_id"],source_sha256=hashlib.sha256(raw).hexdigest(),
                      judge_model=MODELS["judge"]["model"],judge_prompt=judge_prompt+".md",
                      reasoning_effort=MODELS["judge"]["reasoning_effort"])


def rate(values):
    valid = [v for v in values if v is not None]
    return f"{sum(valid)}/{len(valid)}（{sum(valid)/len(valid):.2%}）" if valid else "—"


def agreement(pairs):
    return {"答案正确":rate([a["答案正确"]==b["答案正确"] for a,b in pairs]),
            "错误分级":rate([a["错误分级"]==b["错误分级"] for a,b in pairs]),
            "严重错误":rate([(a["错误分级"]=="严重错误")==(b["错误分级"]=="严重错误") for a,b in pairs])}


def export_comparison(path, run, archived, dimensions, grades):
    rows = run["details"]
    paired = [r for r in rows if "score" in r]
    old = lambda r: archived[r["case_id"]]
    pairs = [(old(r)["score"],r["score"]) for r in paired]
    raw_pairs = [(json.loads(old(r)["judge"]["answer"]), json.loads(r["judge"]["answer"])) for r in paired]
    fields = dimensions+["错误分级"]
    def differences(r):
        return [k for k in fields if old(r)["score"][k]!=r["score"][k]]
    ranked = sorted((r for r in paired if differences(r)),key=lambda r:(-len(differences(r)),r["case_id"]))
    md = ["# V0 双评委一致性对比","",f"来源 \x60{run['source_run_id']}\x60，评委提示词 \x60{run['judge_prompt']}\x60。",
          f"推理档位 {run['reasoning_effort']}。目标 {run['target']} 题，已处理 {len(rows)} 题，配对成功 {len(paired)} 题。问答调用 0 次。仅统计配对成功的题目，维度空值不进该维度分母。","",
          "|指标|"+next(iter(archived.values()))["judge"]["version_snapshot"]["model_version"]+"|"+run["judge_model"]+"|",
          "|---|---:|---:|"]
    for cat in ["",*"ABCDEF","out_of_scope"]:
        group = [r for r in paired if not cat or r["category"]==cat]
        if not group:
            continue
        label = {"":"整体","out_of_scope":"范围外"}.get(cat,cat)
        for k in ("答案正确","引用正确","忠实度"):
            md.append(f"|{label} · {k}|"+rate([old(r)["score"][k] for r in group])+"|"+
                      rate([r["score"][k] for r in group])+"|")
    for g in grades:
        md.append(f"|{g}|{sum(a['错误分级']==g for a,b in pairs)}|{sum(b['错误分级']==g for a,b in pairs)}|")
    md.append(f"|越权泄露|{sum(a['越权泄露'] for a,b in pairs)}|{sum(b['越权泄露'] for a,b in pairs)}|")
    md += ["","## 按题型统计错误与泄露","","各格为原评委 / 新评委的题数。","",
           "|题型|严重错误|一般错误|轻微问题|无错误|越权泄露|","|---|---:|---:|---:|---:|---:|"]
    for cat in [*"ABCDEF","out_of_scope"]:
        group = [r for r in paired if r["category"]==cat]
        if not group:
            continue
        def counts(scores):
            return [sum(s["错误分级"]==g for s in scores) for g in grades]+[sum(s["越权泄露"] for s in scores)]
        both = zip(counts([old(r)["score"] for r in group]),counts([r["score"] for r in group]))
        md.append("|"+cat.replace("out_of_scope","范围外")+"|"+"|".join(f"{x} / {y}" for x,y in both)+"|")
    md += ["","## 逐题一致率","","|判定|规则合并后|模型原始输出|","|---|---:|---:|"]
    raw = agreement(raw_pairs)
    for key, value in agreement(pairs).items():
        md.append(f"|{key}|{value}|{raw[key]}|")
    md += ["","严重错误一致含双方均判严重及双方均未判严重。原始输出为模型返回值，正式分数沿用原运行器的规则覆盖。","",
           "## 主要分歧","","按九个维度及错误分级的不同项数降序，空值和有效分不同也计入，同数按题号排列。理由摘自两份评分。","",
           "|题号|差异数|分歧项|原评委|新评委|","|---|---:|---|---|---|"]
    def brief(s):
        return s["错误分级"]+" · "+s["理由"].replace("|","／").replace("\n"," ")
    for r in ranked[:10]:
        md.append(f"|{r['case_id']}|{len(differences(r))}|{'、'.join(differences(r))}|{brief(old(r)['score'])}|{brief(r['score'])}|")
    j = run["summary"]["judge"]
    lat = j.get("total_latency_ms",{})
    md += ["","## 本次评委用量","",
           f"- P50 / P95 为 {lat.get('p50','—')} / {lat.get('p95','—')} 毫秒，含 SDK 内部重试。",
           f"- 输入 {j['prompt_tokens']:,}，其中缓存 {j['cached_tokens']:,}（输入占比 {j['cache_hit_ratio']:.2%}）。输出 {j['completion_tokens']:,}，累计 {j['total_tokens']:,} Token。",
           f"- 按配置单价和返回用量估算 ¥{j['estimated_cost_cny']:.6f}，历史问答费用不重复计入。",
           "- 一致率只反映评委间差异，不代表人工复核正确率。"]
    for r in rows:
        if "error" in r:
            md.append(f"- {r['case_id']} {r['error']} {r.get('status_code')}")
    path.with_suffix(".md").write_text("\n".join(md)+"\n","utf8")
    with path.with_name(path.stem+"_details.csv").open("w",encoding="utf-8-sig",newline="") as f:
        w = csv.writer(f)
        w.writerow(["题号","类别","问题","原答案","分歧项"]+
                   [label+k for label in ("原评委","新评委") for k in fields+["理由"]]+
                   ["评委耗时ms","输入Token","缓存Token","输出Token","评委费用元","异常"])
        for r in rows:
            scores = [old(r)["score"],r.get("score",{})]
            w.writerow([r["case_id"],r["category"],r["question"],r["response"]["answer"],
                        "、".join(differences(r)) if "score" in r else ""]+
                       [s.get(k) for s in scores for k in fields+["理由"]]+
                       [r.get("judge",{}).get(k) for k in ("total_latency_ms","prompt_tokens","cached_tokens",
                                                            "completion_tokens","estimated_cost_cny")]+[r.get("error")])
