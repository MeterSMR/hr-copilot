"""仅离线评审。按原文标题建精确条号映射，不参与 V0 问答。"""
import re
from functools import cache

from app.backend.core.config import data, source

DIGITS = "零一二三四五六七八九"
NUMBER = r"[0-9一二三四五六七八九十百零〇两]+"
ARTICLE = re.compile(r"第(" + NUMBER + r")([条项])")
VERSION = re.compile(r"v\d{4}\.\d+|\d{4}-\d{2}-\d{2}", re.I)


def number(text):
    if text.isdecimal():
        return int(text)
    total = n = 0
    for c in text.replace("两", "二").replace("〇", "零"):
        if c in "百十":
            total += (n or 1) * (100 if c == "百" else 10)
            n = 0
        else:
            n = n * 10 + DIGITS.index(c)
    return total + n


def sections(path):
    if not path.startswith(("policies/", "laws/")):
        raise AssertionError("仅允许制度或法规原文")
    for section in re.split(r"(?m)^### ", source(path))[1:]:
        title, _, body = section.partition("\n")
        yield title.strip(), re.split(r"(?m)^## ", body)[0].strip()


@cache
def catalog():
    records, aliases, lookup = {}, {}, {}
    manifest = data("policies/manifest.json")
    for d in manifest["documents"] + manifest["history_documents"]:
        doc, version, name = d["doc_id"], d["version"], d["title"]
        for label in (doc, name, name.removeprefix("芒果科技")):
            aliases[label] = doc
        for title, body in sections("policies/" + d["files"]["md"]):
            art = ARTICLE.match(title)
            key = doc, version, art[0]
            records[key] = dict(doc_id=doc, title=name, version=version,
                                article_no=art[0], excerpt=title+"\n"+body)
            lookup[doc, version, number(art[1]), "条"] = key

    laws = data("laws/manifest.json")
    for d in laws["documents"]:
        doc, version = d["law_id"], laws["verified_date"]
        for title, body in sections("laws/" + d["file_path"]):
            if not title.startswith("《") or not body.startswith(">"):
                continue
            name, _, no = title[1:].rpartition("》")
            key = doc, version, title
            records[key] = dict(law_id=doc, title=name, version=version,
                                article_no=title, excerpt=body)
            for label in (name, name.removeprefix("中华人民共和国")):
                aliases[label] = name
            art = ARTICLE.match(no)
            item = re.match(r"("+NUMBER+r")、", no)
            if art or item:
                lookup[name, version, number((art or item)[1]), art[2] if art else "项"] = key
    if sum("law_id" in r for r in records.values()) != laws["coverage"]["article_count"]:
        raise ValueError("可引法条数量与清单不一致")
    pattern = re.compile("|".join(map(re.escape, sorted(aliases, key=len, reverse=True))))
    return records, aliases, lookup, pattern, laws["verified_date"]


def evidence(case, answer):
    records, aliases, lookup, pattern, verified_date = catalog()
    expected = {(c.get("doc_id") or c.get("law_id"), c["version"], c["article_no"])
                for c in case["expected_citations"]}
    found = set()
    text = re.sub(r"[\s*🔹\x60]", "", answer)
    names = list(pattern.finditer(text))
    for i, match in enumerate(names):
        doc = aliases[match[0]]
        policy = doc.startswith("MG-HR-")
        end = names[i+1].start() if i+1 < len(names) else len(text)
        segment = text[match.end():end]
        version = "v2026.1" if policy else verified_date
        prefix = text[max(0,match.start()-18):match.start()]
        before = re.search(r"(v\d{4}\.\d+)[）)《：,，]*$", prefix, re.I)
        if before and policy:
            version = before[1].lower()
        last = 0
        previous = None
        for art in ARTICLE.finditer(segment):
            gap = segment[last:art.start()]
            versions = VERSION.findall(gap)
            if versions:
                version = versions[-1].lower()
            n = number(art[1])
            numbers = [n]
            if previous and gap in ("至","到","-","—","~","–") and previous < n <= previous+100:
                numbers = range(previous+1,n+1)
            for value in numbers:
                key = lookup.get((doc, version, value, art[2]))
                if key and key not in expected:
                    found.add(key)
            previous, last = n, art.end()
    return [records[k] for k in sorted(expected)], [records[k] for k in sorted(found)]
