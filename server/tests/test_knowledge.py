from raven import knowledge
from raven.app import cfg, kb
from raven.coach import _citations, _excerpts
from raven.knowledge import parse_doc


def test_parse_keeps_only_the_sources_a_section_uses():
    meta, sections, _ = parse_doc(cfg.knowledge_dir / "docs/supplements/creatine.md", cfg.knowledge_dir / "docs")
    assert meta["slug"] == "supplements/creatine"
    assert [(h, len(s)) for h, _, s in sections] == [("Bottom line", 1), ("Who should be careful", 2)]


def test_search_finds_by_word_and_by_meaning():
    assert kb.ensure_index() == 2
    assert kb.search("creatine dose grams")[0].section == "Bottom line"
    assert kb.search("is it safe for my kidneys?")[0].section == "Who should be careful"
    assert kb.search('weird "quotes" AND (syntax* OR')  # FTS operators in a question must not crash


def test_citations_map_to_excerpts_and_drop_invented_ones():
    chunks = kb.search("creatine", k=2)
    assert "[S1]" not in _excerpts(chunks)
    cites = _citations("Take it [1]. Also [1, 2] and a made-up one [9].", chunks)
    assert [c.n for c in cites] == [1, 2] and cites[0].sources[0].startswith("First paper")


def test_doc_lookup_cannot_escape_the_folder():
    assert kb.doc("supplements/creatine")["title"] == "Creatine"
    assert kb.doc("../../../etc/passwd") is None and kb.doc("../structured/SCHEMA") is None


def test_docs_are_read_once(monkeypatch):
    fresh, reads = knowledge.Knowledge(cfg.knowledge_dir, cfg.data_dir / "unused.db"), []
    monkeypatch.setattr(knowledge, "parse_doc", lambda *a: reads.append(a) or parse_doc(*a))
    for _ in range(3):
        assert [d["slug"] for d in fresh.library()] == ["supplements/creatine"]
        assert fresh.doc("supplements/creatine")["body"].startswith("# Creatine") and fresh.doc("supplements/../supplements/creatine") is None
    assert len(reads) == 1
