"""The knowledge base: chunk the docs, index them, find the right sections.

Retrieval is hybrid. BM25 (SQLite FTS5) catches exact names like "fadogia";
local embeddings catch meaning ("why am I always hungry" → satiety). The two
rankings are merged with reciprocal rank fusion. Embeddings run on this machine,
so nothing about the user's questions leaves it at this step.

A chunk is one `##` section. Long sections are embedded in overlapping windows,
because the embedding model only reads ~512 tokens, but always returned whole.
"""

from __future__ import annotations

import hashlib
import json
import logging
import re
import sqlite3
import threading
from dataclasses import dataclass
from functools import cached_property
from pathlib import Path

import numpy as np
import yaml

log = logging.getLogger(__name__)
MODEL = "BAAI/bge-small-en-v1.5"
INDEX_VERSION = "2"
WINDOW, OVERLAP = 220, 40  # words
CITE = re.compile(r"\s*\[(?:S\d+(?:,\s*)?)+\]")
STOP = set("a an and are as at be by can do does for from how i if in is it me my of on or should so that the to what when which who why will with you your".split())


@dataclass(frozen=True)
class Chunk:
    id: int
    doc: str
    title: str
    section: str
    body: str
    sources: tuple[str, ...]


def parse_doc(path: Path, root: Path) -> tuple[dict, list[tuple[str, str, list[str]]], str]:
    """→ (frontmatter, [(section, body, source lines)], markdown without frontmatter)"""
    text = path.read_text()
    m = re.match(r"---\n(.*?)\n---\n", text, re.S)
    meta = yaml.safe_load(m[1]) if m else {}
    body = text[m.end():] if m else text
    prose, _, tail = body.partition("\n## Sources")
    sources = dict(re.findall(r"^- \[(S\d+)\] (.+)$", tail, re.M))
    sections = []
    for part in re.split(r"^## ", prose, flags=re.M)[1:]:
        head, _, content = part.partition("\n")
        used = dict.fromkeys(f"S{n}" for grp in re.findall(r"\[(S\d+(?:,\s*S\d+)*)\]", content) for n in re.findall(r"S(\d+)", grp))
        sections.append((head.strip(), content.strip(), [sources[s] for s in used if s in sources]))
    meta = {"slug": str(path.relative_to(root).with_suffix("")), **meta}
    return meta, sections, body.strip()


class Knowledge:
    def __init__(self, folder: Path, index_path: Path):
        self.docs_dir, self.structured_dir, self.index_path = folder / "docs", folder / "structured", index_path
        self._lock = threading.Lock()

    # --- structured tables ---------------------------------------------------
    def _table(self, name: str) -> list[dict]:
        p = self.structured_dir / name
        return json.loads(p.read_text()) if p.exists() else []

    @cached_property
    def supplements(self) -> dict[str, dict]:
        return {r["id"]: r for r in self._table("supplements.json")}

    @cached_property
    def exercises(self) -> dict[str, dict]:
        return {r["id"]: r for r in self._table("exercises.json")}

    @cached_property
    def programs(self) -> dict[str, dict]:
        return {r["id"]: r for r in self._table("programs.json")}

    @cached_property
    def foods(self) -> dict[str, dict]:
        return {r["id"]: r for r in self._table("foods.json")}

    @cached_property
    def meal_ideas(self) -> list[dict]:
        return self._table("meal_ideas.json")

    @cached_property
    def _docs(self) -> dict[str, tuple[dict, str]]:
        """slug → (frontmatter, markdown). Read once, like the tables: docs only change with a restart.
        Only these slugs can be looked up, so a path can never reach outside the folder."""
        docs = {}
        for p in sorted(self.docs_dir.rglob("*.md")):
            meta, _, body = parse_doc(p, self.docs_dir)
            docs[str(p.relative_to(self.docs_dir).with_suffix(""))] = (meta, body)
        return docs

    def library(self) -> list[dict]:
        return [dict(meta) for meta, _ in self._docs.values()]

    def doc(self, slug: str) -> dict | None:
        meta, body = self._docs.get(slug, (None, ""))
        return {**meta, "body": body} if meta else None

    # --- index -----------------------------------------------------------------
    @cached_property
    def _embedder(self):
        from fastembed import TextEmbedding
        return TextEmbedding(MODEL)

    def _fingerprint(self) -> str:
        h = hashlib.sha256((INDEX_VERSION + MODEL).encode())
        for p in sorted(self.docs_dir.rglob("*.md")):
            h.update(p.name.encode() + p.read_bytes())
        return h.hexdigest()

    def ensure_index(self) -> int:
        """Rebuild if any doc changed. Returns the number of sections."""
        with self._lock:
            self.index_path.parent.mkdir(parents=True, exist_ok=True)
            mark, stamp = self._fingerprint(), self.index_path.with_suffix(".stamp")
            if not (self.index_path.exists() and stamp.exists() and stamp.read_text() == mark):
                self._build()
                stamp.write_text(mark)
            self._load()
            return len(self._chunks)

    def _build(self) -> None:
        self.index_path.unlink(missing_ok=True)
        conn = sqlite3.connect(self.index_path)
        conn.executescript("""
            CREATE TABLE chunks (id INTEGER PRIMARY KEY, doc TEXT, title TEXT, section TEXT, body TEXT, sources TEXT);
            CREATE VIRTUAL TABLE fts USING fts5(title, section, tags, body, tokenize = 'porter unicode61');
            CREATE TABLE vectors (chunk_id INTEGER, v BLOB);""")
        owners, texts = [], []
        for path in sorted(self.docs_dir.rglob("*.md")):
            meta, sections, _ = parse_doc(path, self.docs_dir)
            for section, body, sources in sections:
                title = str(meta.get("title", path.stem))
                cid = conn.execute("INSERT INTO chunks (doc, title, section, body, sources) VALUES (?,?,?,?,?)",
                                   (meta["slug"], title, section, body, json.dumps(sources))).lastrowid
                plain = CITE.sub("", body)
                conn.execute("INSERT INTO fts (rowid, title, section, tags, body) VALUES (?,?,?,?,?)",
                             (cid, title, section, " ".join(map(str, meta.get("tags") or [])), plain))
                words = plain.split()
                for start in range(0, max(1, len(words) - OVERLAP), WINDOW - OVERLAP):
                    owners.append(cid)
                    texts.append(f"{title}: {section}\n" + " ".join(words[start:start + WINDOW]))
        for cid, v in zip(owners, self._embedder.embed(texts, batch_size=32)):
            conn.execute("INSERT INTO vectors VALUES (?, ?)", (cid, np.asarray(v, dtype=np.float32).tobytes()))
        conn.commit()
        conn.close()
        log.info("indexed %d windows", len(texts))

    def _load(self) -> None:
        conn = sqlite3.connect(self.index_path, check_same_thread=False)
        self._chunks = {r[0]: Chunk(*r[:5], tuple(json.loads(r[5]))) for r in conn.execute("SELECT * FROM chunks")}
        rows = conn.execute("SELECT chunk_id, v FROM vectors").fetchall()
        self._owners = np.array([r[0] for r in rows])
        self._matrix = np.stack([np.frombuffer(r[1], dtype=np.float32) for r in rows]) if rows else np.zeros((0, 384), np.float32)
        self._fts = conn

    # --- search ------------------------------------------------------------------
    def _keyword(self, query: str, k: int) -> list[int]:
        terms = [t for t in re.findall(r"[a-z0-9]+", query.lower()) if t not in STOP]
        if not terms:
            return []
        with self._lock:
            rows = self._fts.execute("SELECT rowid FROM fts WHERE fts MATCH ? ORDER BY bm25(fts, 4.0, 3.0, 2.0, 1.0) LIMIT ?",
                                     (" OR ".join(f'"{t}"' for t in terms), k)).fetchall()
        return [r[0] for r in rows]

    def _semantic(self, query: str, k: int) -> list[int]:
        if not len(self._matrix):
            return []
        q = np.asarray(next(iter(self._embedder.query_embed(query))), dtype=np.float32)
        order = np.argsort(-(self._matrix @ q))
        return list(dict.fromkeys(int(self._owners[i]) for i in order[: k * 4]))[:k]

    def search(self, queries: str | list[str], k: int = 8, per_doc: int = 3) -> list[Chunk]:
        scores: dict[int, float] = {}
        for q in [queries] if isinstance(queries, str) else queries:
            for ranking in (self._keyword(q, 20), self._semantic(q, 20)):
                for rank, cid in enumerate(ranking):
                    scores[cid] = scores.get(cid, 0) + 1 / (60 + rank)
        out, seen = [], {}
        for cid in sorted(scores, key=scores.get, reverse=True):
            c = self._chunks[cid]
            if seen.get(c.doc, 0) < per_doc:
                seen[c.doc] = seen.get(c.doc, 0) + 1
                out.append(c)
            if len(out) == k:
                break
        return out
