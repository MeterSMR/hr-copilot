import json
from types import SimpleNamespace as NS

import pytest

from app.backend.core import ark
from eval import runner


def test_client_routes(monkeypatch):
    monkeypatch.setattr(ark, "OpenAI", lambda **kwargs: kwargs)
    monkeypatch.setattr(ark, "ENV", {"ARK_API_KEY":"first","ARK_BASE_URL":"first-url",
                                    "OPENAI_API_KEY":"second","OPENAI_BASE_URL":"second-url"})
    for role, label in [("online","first"),("fallback","first"),("judge","second")]:
        client = ark.client.__wrapped__(role)
        assert client["api_key"] == label and client["base_url"] == label+"-url"


def test_cache():
    u = NS(prompt_tokens=100,completion_tokens=10,prompt_tokens_details=NS(cached_tokens=80))
    p = {"input":10, "output":20}
    assert ark.usage_cost(u,p) == (80,0.0012)
    p["cached_input"] = 1
    assert ark.usage_cost(u,p) == (80,0.00048)
    u.prompt_tokens_details = None
    assert ark.usage_cost(u,p) == (0,0.0012)


def test_rescore_no_qa(monkeypatch):
    def fail(*args):
        pytest.fail("禁止重跑问答")
    monkeypatch.setitem(runner.PIPELINES,"v0",fail)
    called = []
    def create(**kwargs):
        assert not {"extra_body","temperature","max_tokens","price_per_million","vendor",
                    "api_key_env","base_url_env","timeout_s","max_retries"} & kwargs.keys()
        assert kwargs["reasoning_effort"]=="low" and kwargs["max_completion_tokens"]==4096
        assert kwargs["response_format"]=={"type":"json_object"}
        called.append(kwargs["model"])
        obj = dict.fromkeys(runner.DIMENSIONS,0)
        obj.update(错误分级="一般错误",理由="离线测试")
        return NS(choices=[NS(message=NS(content=json.dumps(obj)))],
                  usage=NS(prompt_tokens=100,completion_tokens=10))
    monkeypatch.setattr(ark,"client",lambda role:NS(chat=NS(completions=NS(create=create))))
    case = {"case_id":"A-21","category":"A","question":"问题","expected_citations":[],"forbid_citations":False}
    q = dict(answer="原答案",profile_snapshot={},confidential_salary_access=False,
             version_snapshot={"parameters":{"vendor":"other"}})
    source = dict(response=q,checks=runner.checks(case,q),verified_extra_citations=[])
    result = runner.run_one("v0",case,{},archived=source)
    assert result["response"]==q and result["score"]["错误分级"]=="一般错误"
    assert "error" in runner.run_one("v0",case,{},archived={})
    assert called == [ark.MODELS["judge"]["model"]]
