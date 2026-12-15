"""Reads and writes for the user's own data. Connection first, commits itself."""

from __future__ import annotations

import json
import sqlite3

from .db import kv_get, kv_set, now
from .models import FoodItem, Meal, MealIn, Profile, SetIn, Targets, Workout, WorkoutIn

MACROS = ("kcal", "protein_g", "carbs_g", "fat_g", "fiber_g")


def profile(conn: sqlite3.Connection) -> Profile:
    raw = kv_get(conn, "profile")
    return Profile.model_validate_json(raw) if raw else Profile()


def save_profile(conn: sqlite3.Connection, p: Profile) -> None:
    kv_set(conn, "profile", p.model_dump_json())


# --- weight and targets -----------------------------------------------------------
def weights(conn: sqlite3.Connection, start: str = "0000", end: str = "9999") -> list[tuple[str, float]]:
    return [(r["date"], r["kg"]) for r in conn.execute("SELECT date, kg FROM weights WHERE date BETWEEN ? AND ? ORDER BY date", (start, end))]


def save_weight(conn: sqlite3.Connection, day: str, kg: float, body_fat: float | None = None) -> None:
    conn.execute("""INSERT INTO weights VALUES (?, ?, ?) ON CONFLICT(date) DO UPDATE SET kg = excluded.kg,
                    body_fat_pct = COALESCE(excluded.body_fat_pct, body_fat_pct)""", (day, kg, body_fat))
    conn.commit()


def targets(conn: sqlite3.Connection, day: str) -> Targets | None:
    """The targets in force on a day (the first ones ever set, for days before that)."""
    row = conn.execute("SELECT * FROM targets WHERE date <= ? ORDER BY date DESC LIMIT 1", (day,)).fetchone() \
        or conn.execute("SELECT * FROM targets ORDER BY date LIMIT 1").fetchone()
    return Targets(**{**dict(row), "notes": json.loads(row["notes"])}) if row else None


def save_targets(conn: sqlite3.Connection, t: Targets) -> None:
    conn.execute("INSERT OR REPLACE INTO targets VALUES (?,?,?,?,?,?,?,?,?)",
                 (t.date, t.kcal, t.protein_g, t.carbs_g, t.fat_g, t.fiber_g, t.tdee, t.source, json.dumps(t.notes)))
    conn.commit()


# --- meals -------------------------------------------------------------------------
def total(items: list[FoodItem]) -> dict[str, float]:
    return {k: round(sum(getattr(i, k) for i in items), 1) for k in MACROS}


def save_meal(conn: sqlite3.Connection, meal_id: str, m: MealIn) -> Meal:
    t = total(m.items)
    conn.execute(
        """INSERT INTO meals (id, date, logged_at, slot, title, source, note, photo, items, kcal, protein_g, carbs_g, fat_g, fiber_g)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)
           ON CONFLICT(id) DO UPDATE SET date=excluded.date, slot=excluded.slot, title=excluded.title, note=excluded.note,
             photo=excluded.photo, items=excluded.items, kcal=excluded.kcal, protein_g=excluded.protein_g,
             carbs_g=excluded.carbs_g, fat_g=excluded.fat_g, fiber_g=excluded.fiber_g""",
        (meal_id, m.date, now(), m.slot, m.title, m.source, m.note, m.photo,
         json.dumps([i.model_dump() for i in m.items]), *(t[k] for k in MACROS)))
    conn.commit()
    return _meal(conn.execute("SELECT * FROM meals WHERE id = ?", (meal_id,)).fetchone())


def _meal(r: sqlite3.Row) -> Meal:
    return Meal(**{**dict(r), "items": json.loads(r["items"])})


def meals(conn: sqlite3.Connection, start: str, end: str) -> list[Meal]:
    return [_meal(r) for r in conn.execute("SELECT * FROM meals WHERE date BETWEEN ? AND ? ORDER BY date, logged_at", (start, end))]


def recent_meals(conn: sqlite3.Connection, limit: int = 20) -> list[Meal]:
    """Distinct meals, most often and most recently eaten first. For one-tap repeats."""
    return [_meal(r) for r in conn.execute(
        """SELECT * FROM (SELECT *, COUNT(*) OVER (PARTITION BY lower(title)) n,
                          ROW_NUMBER() OVER (PARTITION BY lower(title) ORDER BY logged_at DESC) rn FROM meals)
           WHERE rn = 1 ORDER BY n DESC, logged_at DESC LIMIT ?""", (limit,))]


def intake_by_day(conn: sqlite3.Connection, start: str, end: str) -> dict[str, dict[str, float]]:
    cols = ", ".join(f"SUM({k}) {k}" for k in MACROS)
    return {r["date"]: {k: round(r[k], 1) for k in MACROS} for r in conn.execute(
        f"SELECT date, {cols} FROM meals WHERE date BETWEEN ? AND ? GROUP BY date ORDER BY date", (start, end))}


def complete_intake(conn: sqlite3.Connection, start: str, end: str) -> dict[str, float]:
    """Calories for days that look fully logged. A day the user marked incomplete never counts."""
    flags = dict(conn.execute("SELECT date, complete FROM day_flags").fetchall())
    return {d: t["kcal"] for d, t in intake_by_day(conn, start, end).items() if flags.get(d, 1)}


# --- workouts ------------------------------------------------------------------------
def save_workout(conn: sqlite3.Connection, wid: str, w: WorkoutIn) -> None:
    conn.execute(
        """INSERT INTO workouts (id, date, started_at, finished_at, name, program_id, day_index, note) VALUES (?,?,?,?,?,?,?,?)
           ON CONFLICT(id) DO UPDATE SET date=excluded.date, started_at=excluded.started_at, finished_at=excluded.finished_at,
             name=excluded.name, program_id=excluded.program_id, day_index=excluded.day_index, note=excluded.note""",
        (wid, w.date, w.started_at, w.finished_at, w.name, w.program_id, w.day_index, w.note))
    conn.execute("DELETE FROM sets WHERE workout_id = ?", (wid,))
    conn.executemany("INSERT INTO sets VALUES (?,?,?,?,?,?,?,?,?)",
                     [(wid, i, s.exercise_id, s.kind, s.weight_kg, s.reps, s.rir, s.seconds, s.distance_m) for i, s in enumerate(w.sets)])
    conn.commit()


def workouts(conn: sqlite3.Connection, where: str = "1", args: tuple = (), limit: int = 50) -> list[Workout]:
    rows = conn.execute(f"SELECT * FROM workouts WHERE {where} ORDER BY started_at DESC LIMIT ?", (*args, limit)).fetchall()
    out = []
    for r in rows:
        sets = [SetIn(**{k: s[k] for k in SetIn.model_fields})
                for s in conn.execute("SELECT * FROM sets WHERE workout_id = ? ORDER BY position", (r["id"],))]
        volume = sum((s.weight_kg or 0) * (s.reps or 0) for s in sets if s.kind == "work")
        out.append(Workout(**dict(r), sets=sets, volume_kg=round(volume, 1)))
    return out


def active_program(conn: sqlite3.Connection) -> tuple[str, str] | None:
    """(program id, when it was started)"""
    raw = kv_get(conn, "program")
    return tuple(json.loads(raw)) if raw else None


# --- supplements, metrics, memory -------------------------------------------------------
def stack(conn: sqlite3.Connection, day: str) -> list[dict]:
    taken = {r[0] for r in conn.execute("SELECT supplement_id FROM stack_log WHERE date = ?", (day,))}
    return [{**dict(r), "taken": r["supplement_id"] in taken} for r in conn.execute("SELECT * FROM stack ORDER BY added, supplement_id")]


def metrics(conn: sqlite3.Connection, start: str, end: str) -> list[dict]:
    return [dict(r) for r in conn.execute(
        "SELECT date, source, metric, value, unit FROM daily_metrics WHERE date BETWEEN ? AND ? ORDER BY date, metric", (start, end))]


def save_metrics(conn: sqlite3.Connection, rows: list) -> None:
    conn.executemany("""INSERT INTO daily_metrics VALUES (?,?,?,?,?,?) ON CONFLICT(date, source, metric)
                        DO UPDATE SET value = excluded.value, unit = excluded.unit, updated_at = excluded.updated_at""",
                     [(m.date, m.source, m.metric, m.value, m.unit, now()) for m in rows])
    conn.commit()


def memories(conn: sqlite3.Connection) -> list[dict]:
    return [dict(r) for r in conn.execute("SELECT * FROM memories ORDER BY id")]


def remember(conn: sqlite3.Connection, facts: list[str]) -> None:
    conn.executemany("INSERT OR IGNORE INTO memories (text, created_at) VALUES (?, ?)", [(f.strip()[:300], now()) for f in facts if f.strip()])
    conn.commit()
