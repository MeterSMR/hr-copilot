import json
from pathlib import Path

import yaml
from dotenv import dotenv_values

ROOT = Path(__file__).resolve().parents[3]
try:
    ENV = dotenv_values(ROOT / ".env", interpolate=False)
except UnicodeDecodeError:
    ENV = dotenv_values(ROOT / ".env", interpolate=False, encoding="gb18030")


def config(name):
    return yaml.safe_load((ROOT / "app/config" / f"{name}.yaml").read_text("utf8"))


MODELS = config("models")
RETRIEVAL = config("retrieval")


def source(path):
    base = ROOT / "data"
    relative = Path(path)
    if relative.anchor or ".." in relative.parts or relative.parts[0] not in {
        "policies", "mock", "specs", "laws"
    }:
        raise AssertionError("不在数据白名单")
    target = (base / relative).resolve()
    if not target.is_relative_to(base / relative.parts[0]):
        raise AssertionError("数据路径越界")
    return target.read_text("utf-8-sig")


def data(path):
    return json.loads(source(path))
