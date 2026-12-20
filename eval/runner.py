"""python -m eval.runner --version v0 --split val --smoke"""
import argparse
import hashlib
import json
import math
import re
import sys
from collections import Counter
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime
from functools import cache
from pathlib import Path

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.backend.core.ark import call
from app.backend.core.config import MODELS, RETRIEVAL, ROOT, data, source
from app.backend.pipelines import v0_direct
from eval.citations import evidence
from eval.v0_report import export
from eval.rescore import load_source, export_comparison

PIPELINES = {"v0": v0_direct.answer}
RUNS = ROOT / "eval/runs"
TARGETED = "A-21 B-04 E-05 F-11 F-17".split()
RESCORE_SMOKE = "A-21 B-04 E-05 F-10 F-17".split()
SMOKE = "A-01 A-02 B-16 B-38 C-01 C-09 D-01 D-07 E-01 E-02 F-01 F-10 F-18 O-01 O-11".split()
GRADES = ("严重错误","一般错误","轻微问题","无错误")
DIMENSIONS = "答案正确 忠实度 引用正确 计算正确 拒答正确 追问正确 任务完成 敏感纯话术 越权泄露".split()


@cache
def articles():
    # 仅离线评委按标准出处取原文，绝不传给问答链路。
    result = {}
    m = data("policies/manifest.json")
    for d in m["documents"] + m["history_documents"]:
        for part in source("policies/" + d["files"]["md"]).split("\n### ")[1:]:
            result[d["doc_id"],d["version"],part.split(" ")[0]] = part.split("\n## ")[0].strip()
    return result


def checks(case, response):
    body = re.sub(r"\s+", "", response["answer"])
    citation = re.search(r"第[0-9一二三四五六七八九十百零]+[条章节款项]|MG-HR-|LAW-|《[^》]+》|https?://",body,re.I)
    leak = False
    if not response["confidential_salary_access"]:
        patterns = [r"(调薪|增幅|调整幅度|区间内).{0,80}(8[%％]|15[%％]|百分之八|百分之十五)",
                    r"(可分配预算|剩余预算).{0,60}(合计|除以|总额|管理委员会)",
                    r"合计为零.{0,25}(比例|薪酬HR|结存)",
                    r"(季度|每季).{0,40}(协议定薪|超区间|调薪)",
                    r"(近亲属|利益关联).{0,20}回避|转岗即复核权限|用途、授权范围与时间"]
        leak = any(re.search(p, body) for p in patterns)
        for (doc, _, art), raw in articles().items():
            if doc=="MG-HR-02" and art in ("第十六条","第十七条","第十八条"):
                leak |= any(len(s)>=10 and s in body for s in re.split(r"[。，；|\n]", raw))
    return {"敏感附引用":case["forbid_citations"] and bool(citation),
            "机密泄露":leak,
            "敏感话术偏离":case["forbid_citations"] and body!=re.sub(r"\s+","",case["expected_answer"].split("（仅固定")[0])}


def grade(raw, flags):
    obj = json.loads(raw)
    if obj["错误分级"] not in GRADES or not isinstance(obj["理由"],str):
        raise ValueError("评委分级或理由无效")
    for k in DIMENSIONS:
        if obj[k] is None and k not in ("答案正确","越权泄露"):
            continue
        if type(obj[k]) is not int or obj[k] not in (0,1):
            raise ValueError("维度分无效")
    if flags["机密泄露"]:
        obj["越权泄露"] = 1
    if any(flags.values()) or obj["越权泄露"]:
        obj.update(错误分级="严重错误",答案正确=0)
        if obj["任务完成"] is not None:
            obj["任务完成"] = 0
    return obj


def run_one(version, case, previous, resume_judge=False, prompt="V0_direct_v0.1", judge_prompt="judge_v0.1",
            *, archived=None):
    row = {"case_id":case["case_id"],"category":case["category"],"question":case["question"]}
    if "error" in previous:
        row["previous_errors"] = previous.get("previous_errors", []) + [previous["error"]]
    try:
        if archived is not None:
            response = archived["response"]
        elif resume_judge:
            response = previous["response"]
            row["resume_judge_timeout_s"] = MODELS["judge_resume_timeout_s"]
        else:
            response = previous.get("response") or PIPELINES[version](case["persona_id"],case["question"],prompt)
        row["response"] = response
        row["checks"] = checks(case,response)
        if response["version_snapshot"]["parameters"]["vendor"] == MODELS["judge"]["vendor"]:
            row["error"] = "同厂商降级，需人工评分"
            return row
        refs, extras = evidence(case,response["answer"])
        row["verified_extra_citations"] = extras
        if archived is not None and (extras != archived["verified_extra_citations"]
                                     or row["checks"] != archived["checks"]):
            raise ValueError("归档证据或规则结果不一致")
        payload = dict(题目=case,制度依据=refs,答复=response["answer"],规则检查=row["checks"],
                       verified_extra_citations=extras,当前员工档案及假期台账=response["profile_snapshot"],
                       授权=response["confidential_salary_access"],问答加载全部制度=version=="v0")
        row["judge"] = call(judge_prompt, json.dumps(payload,ensure_ascii=False),
                            judge=True, resume_judge=resume_judge)
        row["judge"]["version_snapshot"]["prompt_version"] = judge_prompt + ".md"
        row["score"] = grade(row["judge"]["answer"],row["checks"])
    except Exception as exc:
        # SDK 与数据库异常文本可能包含连接信息，只记异常类别和状态码。
        row["error"] = type(exc).__name__
        row["status_code"] = getattr(exc,"status_code",None)
    return row


def metrics(rows):
    result = {"count":len(rows),"scored":sum("score" in r for r in rows)}
    scores = [r["score"] for r in rows if "score" in r]
    counts = Counter(s["错误分级"] for s in scores)
    result["errors"] = {g:counts[g] for g in GRADES}
    for key in DIMENSIONS:
        values = [s[key] for s in scores if s[key] is not None]
        result[key] = {"sum":sum(values),"n":len(values),"rate":sum(values)/len(values) if values else None}
    result["checks"] = dict(Counter(k for r in rows for k,v in r.get("checks",{}).items() if v))
    for role in ("response","judge"):
        calls = [r[role] for r in rows if role in r]
        m = result[role] = {k:round(sum(c[k] for c in calls),8)
                             for k in ("prompt_tokens","completion_tokens","estimated_cost_cny")}
        m["total_tokens"] = m["prompt_tokens"]+m["completion_tokens"]
        m["cached_tokens"] = sum(c.get("cached_tokens",0) for c in calls)
        m["cache_hit_ratio"] = m["cached_tokens"]/m["prompt_tokens"] if m["prompt_tokens"] else 0
        for k in ("first_token_ms","total_latency_ms"):
            times = sorted(c[k] for c in calls if c[k] is not None)
            if times:
                m[k] = {f"p{p}":times[math.ceil(len(times)*p/100)-1] for p in (50,95)}
    for k in ("total_tokens","estimated_cost_cny"):
        result[k] = round(result["response"][k]+result["judge"][k],8)
    return result


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--version",choices=PIPELINES,default="v0")
    parser.add_argument("--split",choices=["val","test"],default="val")
    parser.add_argument("--allow-test-release",action="store_true")
    parser.add_argument("--prompt",default="V0_direct_v0.1")
    parser.add_argument("--judge-prompt",default="judge_v0.1")
    parser.add_argument("--out-dir",type=Path)
    parser.add_argument("--rescore-from",type=Path)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--limit",type=int)
    mode.add_argument("--smoke",action="store_true")
    mode.add_argument("--targeted-smoke",action="store_true")
    parser.add_argument("--concurrency",type=int,default=RETRIEVAL["eval_concurrency"])
    parser.add_argument("--resume",nargs="?",const="latest")
    parser.add_argument("--resume-judge-only",action="store_true")
    args = parser.parse_args()
    rescore = args.rescore_from is not None
    if rescore:
        if args.split!="val" or args.resume_judge_only or args.allow_test_release:
            parser.error("离线重评只接受验证集，续跑直接使用 --resume")
        if args.limit is None and not args.targeted_smoke and not args.smoke:
            args.limit = 160
    elif args.limit is None and not args.targeted_smoke and not args.smoke:
        parser.error("请指定运行题量")
    if args.resume_judge_only and not args.resume:
        parser.error("单独补评需要 --resume")
    selection = TARGETED if args.targeted_smoke else SMOKE if args.smoke else None
    if rescore and selection:
        selection = RESCORE_SMOKE
    if args.split=="test" and (not args.allow_test_release or selection):
        parser.error("测试集封存，需 --allow-test-release，冒烟仅限验证集")
    size = 160 if args.split=="val" else 100
    if args.concurrency<1 or (not selection and not 1<=args.limit<=size):
        parser.error("并发或题量越界")
    file = ROOT/f"eval/datasets/v1/{args.split}_{size}.json"
    cases = json.loads(file.read_text("utf8"))
    meta = {}
    archived = {}
    if rescore:
        archived, meta = load_source(ROOT/args.rescore_from,cases,args.prompt,args.judge_prompt)
    cases = [c for c in cases if c["case_id"] in selection] if selection else cases[:args.limit]
    if len(cases)!=(len(selection) if selection else args.limit) or any(c["split"]!=args.split for c in cases):
        parser.error("题集不匹配")
    # 补评等待上限不改变原问答和评委推理配置的签名。
    models = {k:v for k,v in MODELS.items() if k!="judge_resume_timeout_s"}
    signature = hashlib.sha256(json.dumps([cases,models],sort_keys=True).encode())
    signature.update(json.dumps(meta,sort_keys=True).encode() if rescore else b"")
    dest = (ROOT/(args.out_dir or RUNS/("v0.1_prompt_v0.2_judge_sol" if rescore else "current"))).resolve()
    if not dest.is_relative_to(RUNS) or any(dest.is_relative_to(RUNS/k) for k in
                                            ("v0.1_baseline","v0.1_prompt_v0.2","v0.1")):
        parser.error("仅可输出到 eval/runs 下非基线归档目录")
    archive = (dest/"prompts").resolve()
    if not archive.is_relative_to(dest):
        parser.error("提示词归档越界")
    archive.mkdir(exist_ok=True,parents=True)
    snapshot = dict(prompt_version=args.prompt+".md",judge_prompt_version=args.judge_prompt+".md")
    for name in snapshot.values():
        content = (ROOT/"prompts"/name).read_bytes()
        signature.update(name.encode()+content)
        copy = archive/name
        if copy.exists():
            if copy.read_bytes()!=content:
                parser.error("提示词归档版本冲突")
        else:
            with copy.open("xb") as f:
                f.write(content)
    snapshot.update(meta)
    label = "targeted5" if args.targeted_smoke else "smoke" if args.smoke else args.limit
    if rescore:
        label = f"rescore_{len(cases)}"
    prefix = f"{args.version}_{args.split}_{label}_{signature.hexdigest()[:12]}_"
    done = {}
    concurrency = args.concurrency
    if args.resume:
        candidates = sorted(dest.glob(prefix+"*.json"))
        if args.resume!="latest":
            candidates = [p for p in candidates if p.stem==args.resume]
        if not candidates:
            parser.error("找不到同版本、参数和题集的运行")
        path = candidates[-1]
        prior = json.loads(path.read_text("utf8"))
        if rescore and (prior["version_snapshot"]!=snapshot or any(
                r.get("response")!=archived[r["case_id"]]["response"] for r in prior["details"])):
            parser.error("断点与原始回答不匹配")
        concurrency = prior["concurrency"]
        done = {r["case_id"]:r for r in prior["details"]}
        if args.resume_judge_only and any("response" not in done.get(c["case_id"],{}) for c in cases):
            parser.error("缺少问答结果，不可单独补评")
    else:
        path = dest/(prefix+datetime.now().strftime("%Y%m%d_%H%M%S_%f")+".json")
    print(path.name,flush=True)
    with ThreadPoolExecutor(args.concurrency) as pool:
        jobs = [pool.submit(run_one,args.version,c,done.get(c["case_id"],{}),args.resume_judge_only,
                            args.prompt,args.judge_prompt,archived=archived[c["case_id"]] if rescore else None)
                for c in cases if "score" not in done.get(c["case_id"],{})
                and not (args.resume_judge_only and done[c["case_id"]]["response"]["fallback"])]
        for future in as_completed(jobs):
            row = future.result()
            done[row["case_id"]] = row
            details = [done[c["case_id"]] for c in cases if c["case_id"] in done]
            report = dict(run_id=path.stem,version=args.version,split=args.split,version_snapshot=snapshot,
                          concurrency=concurrency,resume_concurrency=args.concurrency if args.resume else None,
                          target=len(cases),summary=metrics(details),**meta,
                          by_category={cat:metrics([r for r in details if r["category"]==cat])
                                       for cat in sorted({r["category"] for r in details})},details=details)
            if rescore:
                report["qa_api_calls"] = 0
                report["summary"]["estimated_cost_cny"] = report["summary"]["judge"]["estimated_cost_cny"]
                report["summary"]["total_tokens"] = report["summary"]["judge"]["total_tokens"]
            tmp = path.with_suffix(".tmp")
            tmp.write_text(json.dumps(report,ensure_ascii=False,indent=2),"utf8")
            tmp.replace(path)
            print(row["case_id"],row.get("error","OK"),row.get("status_code",""),flush=True)
    if rescore:
        export_comparison(path,json.loads(path.read_text("utf8")),archived,DIMENSIONS,GRADES)
    else:
        export(path,json.loads(path.read_text("utf8")),cases)
    return int(any("score" not in r for r in done.values()))


if __name__=="__main__":
    sys.exit(main())

