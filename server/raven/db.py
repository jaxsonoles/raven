"""SQLite storage. Metric units everywhere; the app converts at the edges.

`date` columns are the user's local calendar day (YYYY-MM-DD, sent by the app).
`*_at` columns are ISO-8601 UTC. Client-created rows use client-made ids so a
retried offline write can never duplicate.
"""

from __future__ import annotations

import sqlite3
from datetime import date, datetime, timezone
from pathlib import Path

# Append-only. Never edit an entry that has run against real data.
MIGRATIONS = [
    """
    CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE weights (date TEXT PRIMARY KEY, kg REAL NOT NULL, body_fat_pct REAL);
    CREATE TABLE targets (
      date TEXT PRIMARY KEY, kcal INTEGER NOT NULL, protein_g INTEGER NOT NULL, carbs_g INTEGER NOT NULL,
      fat_g INTEGER NOT NULL, fiber_g INTEGER NOT NULL, tdee INTEGER NOT NULL, source TEXT NOT NULL, notes TEXT NOT NULL);
    CREATE TABLE meals (
      id TEXT PRIMARY KEY, date TEXT NOT NULL, logged_at TEXT NOT NULL, slot TEXT NOT NULL, title TEXT NOT NULL,
      source TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', photo TEXT, items TEXT NOT NULL,
      kcal REAL NOT NULL, protein_g REAL NOT NULL, carbs_g REAL NOT NULL, fat_g REAL NOT NULL, fiber_g REAL NOT NULL);
    CREATE INDEX meals_date ON meals(date);
    CREATE TABLE day_flags (date TEXT PRIMARY KEY, complete INTEGER NOT NULL);
    CREATE TABLE workouts (
      id TEXT PRIMARY KEY, date TEXT NOT NULL, started_at TEXT NOT NULL, finished_at TEXT, name TEXT NOT NULL,
      program_id TEXT, day_index INTEGER, note TEXT NOT NULL DEFAULT '');
    CREATE INDEX workouts_date ON workouts(date);
    CREATE TABLE sets (
      workout_id TEXT NOT NULL REFERENCES workouts(id) ON DELETE CASCADE, position INTEGER NOT NULL,
      exercise_id TEXT NOT NULL, kind TEXT NOT NULL, weight_kg REAL, reps INTEGER, rir REAL, seconds INTEGER, distance_m REAL,
      PRIMARY KEY (workout_id, position));
    CREATE INDEX sets_exercise ON sets(exercise_id);
    CREATE TABLE custom_exercises (id TEXT PRIMARY KEY, body TEXT NOT NULL);
    CREATE TABLE stack (supplement_id TEXT PRIMARY KEY, dose TEXT NOT NULL, timing TEXT NOT NULL, added TEXT NOT NULL);
    CREATE TABLE stack_log (date TEXT NOT NULL, supplement_id TEXT NOT NULL, PRIMARY KEY (date, supplement_id));
    -- One row per number per day from any source: manual, whoop, apple_health...
    CREATE TABLE daily_metrics (
      date TEXT NOT NULL, source TEXT NOT NULL, metric TEXT NOT NULL, value REAL NOT NULL, unit TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL, PRIMARY KEY (date, source, metric));
    CREATE TABLE memories (id INTEGER PRIMARY KEY, text TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL);
    CREATE TABLE chat (
      id INTEGER PRIMARY KEY, role TEXT NOT NULL, content TEXT NOT NULL, citations TEXT NOT NULL DEFAULT '[]',
      actions TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL);
    CREATE TABLE reports (id INTEGER PRIMARY KEY, kind TEXT NOT NULL, date TEXT NOT NULL, body TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE ai_calls (
      id INTEGER PRIMARY KEY, kind TEXT NOT NULL, provider TEXT NOT NULL, model TEXT NOT NULL, ms INTEGER NOT NULL,
      ok INTEGER NOT NULL, error TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);
    """,
    """
    CREATE TABLE custom_programs (id TEXT PRIMARY KEY, body TEXT NOT NULL, updated_at TEXT NOT NULL);
    """,
    # `name` is for the user's own items (ids start custom-). `auto_from` is null when off, else the next day to tick by itself.
    # `stack_log.auto` marks a tick made that way, so a reminder can tell it from one the user made.
    """
    ALTER TABLE stack ADD COLUMN name TEXT NOT NULL DEFAULT '';
    ALTER TABLE stack ADD COLUMN remind_at TEXT;
    ALTER TABLE stack ADD COLUMN auto_from TEXT;
    ALTER TABLE stack_log ADD COLUMN auto INTEGER NOT NULL DEFAULT 0;
    """,
    # A list's plan, ticks and the user's own items live in `body`; amounts and cost are worked out from it on every read.
    # `shopping_prices` is a price the user corrected, for that product name and pack (size in g, ml or each), used by every later list.
    """
    CREATE TABLE shopping_lists (id TEXT PRIMARY KEY, date TEXT NOT NULL, created_at TEXT NOT NULL, body TEXT NOT NULL);
    CREATE INDEX shopping_lists_created ON shopping_lists(created_at);
    CREATE TABLE shopping_prices (
      name TEXT NOT NULL, unit TEXT NOT NULL, size REAL NOT NULL, price_cents INTEGER NOT NULL, label TEXT NOT NULL, updated_at TEXT NOT NULL,
      PRIMARY KEY (name, unit, size));
    """,
]


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def connect(path: Path) -> sqlite3.Connection:
    conn = sqlite3.connect(path, check_same_thread=False, timeout=15)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA journal_mode = WAL")
    return conn


def migrate(path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = connect(path)
    version = conn.execute("PRAGMA user_version").fetchone()[0]
    for i, sql in enumerate(MIGRATIONS[version:], start=version + 1):
        conn.executescript(f"BEGIN; {sql} PRAGMA user_version = {i}; COMMIT;")
    conn.close()


def backup(path: Path, keep: int = 14) -> Path:
    """One consistent copy per day, next to the database. Chats are not kept, so the copy has none, not even in free pages."""
    folder = path.parent / "backups"
    folder.mkdir(exist_ok=True)
    dest = folder / f"raven-{date.today().isoformat()}.db"
    if not dest.exists():
        tmp = dest.with_suffix(".tmp")
        try:
            tmp.unlink(missing_ok=True)
            conn = connect(path)
            try:
                conn.execute("VACUUM INTO ?", (str(tmp),))
            finally:
                conn.close()
            copy = sqlite3.connect(tmp)
            try:
                copy.execute("DELETE FROM chat")
                copy.commit()
                copy.execute("VACUUM")
            finally:
                copy.close()
            tmp.replace(dest)
        finally:
            tmp.unlink(missing_ok=True)  # never leave a half-made copy behind
        for old in sorted(folder.glob("raven-*.db"))[:-keep]:
            old.unlink()
    return dest


def kv_get(conn: sqlite3.Connection, key: str) -> str | None:
    row = conn.execute("SELECT value FROM kv WHERE key = ?", (key,)).fetchone()
    return row["value"] if row else None


def kv_set(conn: sqlite3.Connection, key: str, value: str | None) -> None:
    if value is None:
        conn.execute("DELETE FROM kv WHERE key = ?", (key,))
    else:
        conn.execute("INSERT INTO kv VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", (key, value))
    conn.commit()
