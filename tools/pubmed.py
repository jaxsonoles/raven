#!/usr/bin/env python3
"""Look up real papers. Stdlib only, cached on disk, rate-limited across processes.

  python3 tools/pubmed.py search "creatine lean mass meta-analysis" [-n 10] [--reviews]
  python3 tools/pubmed.py get 28698222 [PMID ...]      title, journal, year, type, abstract
  python3 tools/pubmed.py doi 10.1136/bjsports-2017-097608
  python3 tools/pubmed.py fulltext 28698222 [--grep REGEX]   PMC open-access text, if any
"""
from __future__ import annotations

import argparse
import fcntl
import hashlib
import json
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / ".cache" / "papers"
EUTILS = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/"
GAP_S = 0.4  # NCBI allows 3 requests/second without a key


def fetch(url: str) -> str:
    CACHE.mkdir(parents=True, exist_ok=True)
    hit = CACHE / hashlib.sha256(url.encode()).hexdigest()
    if hit.exists():
        return hit.read_text()
    for attempt in range(5):
        with open(CACHE / ".lock", "w") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            time.sleep(GAP_S)
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "paper-lookup/1.0"})
            with urllib.request.urlopen(req, timeout=30) as r:
                body = r.read().decode("utf-8", "replace")
            hit.write_text(body)
            return body
        except urllib.error.HTTPError as e:
            if e.code in (400, 404):
                raise
        except (urllib.error.URLError, TimeoutError, ConnectionError):
            pass
        time.sleep(2 * (attempt + 1))
    raise RuntimeError(f"gave up on {url}")


def text(node) -> str:
    return " ".join("".join(node.itertext()).split()) if node is not None else ""


def get(pmids: list[str]) -> dict[str, dict]:
    out: dict[str, dict] = {}
    for i in range(0, len(pmids), 100):
        q = urllib.parse.urlencode({"db": "pubmed", "id": ",".join(pmids[i:i + 100]), "retmode": "xml"})
        for art in ET.fromstring(fetch(EUTILS + "efetch.fcgi?" + q)).iter("PubmedArticle"):
            cit = art.find("MedlineCitation")
            a = cit.find("Article")
            authors = [text(x.find("LastName")) for x in a.iter("Author") if x.find("LastName") is not None]
            year = text(a.find("Journal/JournalIssue/PubDate/Year")) or text(a.find("Journal/JournalIssue/PubDate/MedlineDate"))[:4]
            pmid = text(cit.find("PMID"))
            out[pmid] = {
                "pmid": pmid,
                "title": text(a.find("ArticleTitle")),
                "journal": text(a.find("Journal/ISOAbbreviation")),
                "year": year,
                "authors": authors[:1] + (["et al."] if len(authors) > 1 else []),
                "types": [text(t) for t in a.iter("PublicationType")],
                "doi": next((text(x) for x in art.iterfind("PubmedData/ArticleIdList/ArticleId") if x.get("IdType") == "doi"), ""),
                "pmc": next((text(x) for x in art.iterfind("PubmedData/ArticleIdList/ArticleId") if x.get("IdType") == "pmc"), ""),
                "abstract": "\n".join(filter(None, (
                    (f"{n.get('Label')}: " if n.get("Label") else "") + text(n) for n in a.iterfind("Abstract/AbstractText")))),
            }
    return out


def search(term: str, n: int, reviews: bool) -> list[str]:
    if reviews:
        term = f"({term}) AND (meta-analysis[pt] OR systematic review[pt] OR review[pt] OR guideline[pt])"
    q = urllib.parse.urlencode({"db": "pubmed", "term": term, "retmode": "json", "retmax": n, "sort": "relevance"})
    return json.loads(fetch(EUTILS + "esearch.fcgi?" + q))["esearchresult"].get("idlist", [])


def crossref(doi: str) -> dict | None:
    try:
        m = json.loads(fetch("https://api.crossref.org/works/" + urllib.parse.quote(doi)))["message"]
    except urllib.error.HTTPError:
        return None
    return {"doi": doi, "title": " ".join(m.get("title") or []), "journal": " ".join(m.get("container-title") or []),
            "year": str((m.get("issued", {}).get("date-parts") or [[""]])[0][0])}


def show(p: dict, abstract: bool) -> None:
    print(f"PMID {p['pmid']} | {' '.join(p['authors'])} {p['year']} | {p['journal']} | DOI {p['doi'] or '-'} | {p['pmc'] or 'no PMC'}")
    print(f"  {p['title']}\n  types: {', '.join(p['types'])}")
    if abstract:
        print(f"  {p['abstract'] or '(no abstract)'}\n")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("search"); s.add_argument("term"); s.add_argument("-n", type=int, default=10); s.add_argument("--reviews", action="store_true")
    g = sub.add_parser("get"); g.add_argument("pmids", nargs="+")
    d = sub.add_parser("doi"); d.add_argument("doi")
    f = sub.add_parser("fulltext"); f.add_argument("pmid"); f.add_argument("--grep")
    a = ap.parse_args()
    if a.cmd == "search":
        ids = search(a.term, a.n, a.reviews)
        papers = get(ids) if ids else {}
        for i in ids:
            if i in papers:
                show(papers[i], False)
        if not ids:
            print("no results; try fewer words")
    elif a.cmd == "get":
        papers = get(a.pmids)
        for i in a.pmids:
            show(papers[i], True) if i in papers else print(f"PMID {i}: DOES NOT EXIST")
    elif a.cmd == "doi":
        print(json.dumps(crossref(a.doi)) if crossref(a.doi) else f"DOI {a.doi}: NOT FOUND in Crossref")
    else:
        p = get([a.pmid]).get(a.pmid)
        if not p or not p["pmc"]:
            sys.exit("no open-access full text in PMC; rely on the abstract")
        q = urllib.parse.urlencode({"db": "pmc", "id": p["pmc"].removeprefix("PMC"), "retmode": "xml"})
        body = ET.fromstring(fetch(EUTILS + "efetch.fcgi?" + q)).find(".//body")
        if body is None:
            sys.exit("publisher does not allow full text via PMC; rely on the abstract")
        paras = [text(x) for x in body.iter("p")]
        if a.grep:
            paras = [x for x in paras if re.search(a.grep, x, re.I)]
        print("\n\n".join(paras)[:40000])


if __name__ == "__main__":
    main()
