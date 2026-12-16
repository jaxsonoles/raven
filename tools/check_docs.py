#!/usr/bin/env python3
"""Validate knowledge docs: structure, and that every cited paper exists with the title we claim.

  python3 tools/check_docs.py [file.md ...]     no args = every doc. Exit 1 on any error.
"""
from __future__ import annotations

import re
import sys
from difflib import SequenceMatcher
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import pubmed  # noqa: E402

DOCS = pubmed.ROOT / "knowledge" / "docs"
REQUIRED_KEYS = ("title", "category", "tags", "summary", "last_reviewed")
REQUIRED_SECTIONS = ("Bottom line", "Sources")
SOURCE = re.compile(r"^- \[(S\d+)\] (.+)$", re.M)
GRADES = re.compile(r"\[(?:Strong|Moderate|Limited|Weak|Expert opinion)\]")


def norm(s: str) -> str:
    return re.sub(r"[^a-z0-9 ]", "", re.sub(r"<[^>]+>", "", s.lower())).strip()


def title_matches(real: str, line: str) -> bool:
    real, line = norm(real), norm(line)
    if not real:
        return False
    if real in line:
        return True
    m = SequenceMatcher(None, real, line, autojunk=False)
    return sum(b.size for b in m.get_matching_blocks() if b.size > 3) / len(real) > 0.85


def check(path: Path) -> list[str]:
    errs, body = [], path.read_text()
    fm = re.match(r"---\n(.*?)\n---\n", body, re.S)
    if not fm:
        return ["missing frontmatter"]
    for k in REQUIRED_KEYS:
        if not re.search(rf"^{k}:\s*\S", fm[1], re.M):
            errs.append(f"frontmatter missing `{k}`")
    heads = re.findall(r"^## (.+)$", body, re.M)
    errs += [f"missing section `## {s}`" for s in REQUIRED_SECTIONS if s not in heads]
    prose, _, tail = body.partition("\n## Sources")
    sources = dict(SOURCE.findall(tail))
    cited = {f"S{n}" for grp in re.findall(r"\[(S\d+(?:,\s*S\d+)*)\]", prose) for n in re.findall(r"S(\d+)", grp)}
    errs += [f"[{s}] cited but not in Sources" for s in sorted(cited - sources.keys())]
    errs += [f"[{s}] listed but never cited" for s in sorted(sources.keys() - cited)]
    if not GRADES.search(prose):
        errs.append("no evidence grades like [Strong]")
    for sec in re.split(r"^## ", prose, flags=re.M)[1:]:
        if len(sec.split()) > 650:
            errs.append(f"section `{sec.splitlines()[0]}` is {len(sec.split())} words; split it (max 650)")
    pmids = {s: m[1] for s, l in sources.items() if (m := re.search(r"PMID:\s*(\d+)", l))}
    papers = pubmed.get(sorted(set(pmids.values()))) if pmids else {}
    for s, line in sources.items():
        if s in pmids:
            p = papers.get(pmids[s])
            if not p:
                errs.append(f"[{s}] PMID {pmids[s]} does not exist")
            elif not title_matches(p["title"], line):
                errs.append(f"[{s}] PMID {pmids[s]} is actually: {p['title']}")
        elif m := re.search(r"DOI:\s*(10\.\S+?)[.,;]?(?:\s|$)", line):
            p = pubmed.crossref(m[1])
            if not p:
                errs.append(f"[{s}] DOI {m[1]} not found")
            elif not title_matches(p["title"], line):
                errs.append(f"[{s}] DOI {m[1]} is actually: {p['title']}")
        elif not re.search(r"https?://\S+", line):
            errs.append(f"[{s}] needs a PMID, DOI or URL")
    return errs


def main() -> None:
    files = [Path(a).resolve() for a in sys.argv[1:]] or sorted(DOCS.rglob("*.md"))
    bad = 0
    for f in files:
        errs = check(f)
        bad += bool(errs)
        print(("FAIL " if errs else "ok   ") + str(f.relative_to(pubmed.ROOT) if f.is_relative_to(pubmed.ROOT) else f))
        for e in errs:
            print("   -", e)
    print(f"{len(files) - bad}/{len(files)} docs pass")
    sys.exit(bool(bad))


if __name__ == "__main__":
    main()
