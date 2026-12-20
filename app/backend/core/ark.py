from functools import cache
from time import perf_counter

from openai import OpenAI, OpenAIError

from .config import ENV, MODELS, ROOT


@cache
def client(role):
    cfg = MODELS[role]
    # 在线重试由切换到备用模型实现，避免 SDK 叠加重试。
    return OpenAI(api_key=ENV[cfg.get("api_key_env", "ARK_API_KEY")],
                  base_url=ENV[cfg.get("base_url_env", "ARK_BASE_URL")],
                  timeout=cfg["timeout_s"],
                  max_retries=cfg["max_retries"] if role == "judge" else 0)


def usage_cost(usage, price):
    details = getattr(usage, "prompt_tokens_details", None)
    cached = getattr(details, "cached_tokens", 0) or 0
    if not 0 <= cached <= usage.prompt_tokens:
        raise ValueError("缓存用量越界")
    cost = ((usage.prompt_tokens - cached) * price["input"]
            + cached * price.get("cached_input", price["input"])
            + usage.completion_tokens * price["output"]) / 1e6
    return cached, round(cost, 8)


def call(prompt, content, *, judge=False, versions=None, start=None, resume_judge=False,
         response_format=None, probe=False):
    start = start or perf_counter()
    elapsed = lambda: round((perf_counter() - start) * 1000)
    system = (ROOT / "prompts" / f"{prompt}.md").read_text("utf8")
    messages = [{"role": "system", "content": system}, {"role": "user", "content": content}]
    roles = ["judge"] if judge else ["online"] + ["fallback"] * MODELS["online"]["max_retries"]
    for role in (["online"] if probe else roles):
        cfg = MODELS[role]
        sdk = client(role)
        if judge and resume_judge:
            cfg = dict(cfg, timeout_s=MODELS["judge_resume_timeout_s"])
            sdk = sdk.with_options(timeout=cfg["timeout_s"])
        params = {k: v for k, v in cfg.items()
                  if k not in ("price_per_million", "vendor", "timeout_s", "max_retries",
                               "api_key_env", "base_url_env")}
        if response_format is not None:
            params["response_format"] = response_format
        first = usage = None
        try:
            result = sdk.chat.completions.create(messages=messages, **params)
            if cfg["stream"]:
                parts = []
                with result:
                    for chunk in result:
                        usage = chunk.usage or usage
                        if chunk.choices and (delta := chunk.choices[0].delta.content):
                            if first is None:
                                first = elapsed()
                            parts.append(delta)
                answer = "".join(parts)
            else:
                answer = result.choices[0].message.content
                usage = result.usage
            if not answer or not usage:
                raise ValueError("未收到正文或 usage")
        except (OpenAIError, ValueError, IndexError):
            if role == "online" and len(roles) > 1 and not probe:
                continue
            raise
        cached, cost = usage_cost(usage, cfg["price_per_million"])
        return dict(answer=answer, first_token_ms=first, total_latency_ms=elapsed(),
                    cached_tokens=cached, returned_model=getattr(result, "model", None),
                    prompt_tokens=usage.prompt_tokens, completion_tokens=usage.completion_tokens,
                    estimated_cost_cny=round(cost, 8), fallback=role == "fallback",
                    version_snapshot=dict(model_version=cfg["model"], parameters=cfg,
                                          prompt_version=prompt, index_version=None,
                                          policy_version=versions, law_verified_date=None))
