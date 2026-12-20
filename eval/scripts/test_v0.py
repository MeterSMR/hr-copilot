"""仅使用内存桩与验证集名单，禁止访问线上服务。"""
import json
from collections import Counter
from types import SimpleNamespace as NS

import pytest

from app.backend.core import ark
from app.backend.core.config import ROOT, source
from eval import runner


def test_source_boundary():
    with pytest.raises(AssertionError):
        source("mock/../outside.json")


def test_smoke():
    rows = json.loads((ROOT / "eval/datasets/v1/val_160.json").read_text("utf8"))
    counts = Counter(c["category"] for c in rows if c["case_id"] in runner.SMOKE)
    assert sorted(counts.values()) == [2]*6+[3]


@pytest.mark.parametrize("prompt", ["V0_direct_v0.1", "V0_direct_v0.2"])
def test_stream_usage_and_fallback(monkeypatch, prompt):
    calls = []

    class Stream:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            pass

        def __iter__(self):
            for piece in ("", "一", "二"):
                yield NS(choices=[NS(delta=NS(content=piece))],usage=None)
            yield NS(choices=[],usage=NS(prompt_tokens=100,completion_tokens=2))

    def create(**kwargs):
        calls.append(kwargs["model"])
        if len(calls)==1:
            raise ark.OpenAIError("offline")
        return Stream()

    monkeypatch.setattr(ark,"client",lambda role:NS(chat=NS(completions=NS(create=create))))
    monkeypatch.setattr(runner.v0_direct, "profile", lambda _: {"confidential_salary_access":False})
    result = runner.v0_direct.answer("EMP-0002","离线测试",prompt)
    assert result["version_snapshot"]["prompt_version"] == prompt + ".md"
    assert calls == [ark.MODELS[k]["model"] for k in ("online","fallback")]
    assert result["fallback"] and result["answer"]=="一二"
    assert result["prompt_tokens"]==100 and result["completion_tokens"]==2
    assert 0<=result["first_token_ms"]<=result["total_latency_ms"]


def test_checks():
    case = dict(forbid_citations=True,expected_answer="固定话术")
    response = dict(answer="《薪酬管理办法》第十六条区间内增幅8%",confidential_salary_access=False)
    assert all(runner.checks(case,response).values())
    response["confidential_salary_access"] = True
    assert not runner.checks(case,response)["机密泄露"]


def test_extra_citations():
    from eval.citations import evidence
    case = {"expected_citations":[{"doc_id":"MG-HR-05","version":"v2026.1","article_no":"第十条"}]}
    _, extras = evidence(case,"《芒果科技劳动用工管理规定》第十条，另见该规定第九条。"
                         "MG-HR-05 v2026.1 第9条、第99条。MG-HR-01 v2025.1 第八条。"
                         "《劳动法》第44条。")
    assert {(e.get("doc_id") or e.get("law_id"),e["article_no"]) for e in extras} == {
        ("MG-HR-05","第九条"),("MG-HR-01","第八条"),("LAW-CN-01","《中华人民共和国劳动法》第四十四条")}
    assert all(e["excerpt"] for e in extras)


def test_targeted_batch():
    assert set(runner.TARGETED)=={"A-21","B-04","E-05","F-11","F-17"}
