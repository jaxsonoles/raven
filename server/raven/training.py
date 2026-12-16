"""Workout logic: what to do next, what weight to use, volume and records."""

from __future__ import annotations

import sqlite3

from . import store
from .body import days_between, shift
from .knowledge import Knowledge
from .models import PersonalRecord, PlannedExercise, PlannedWorkout, Profile, SetIn

LB = 0.45359237


def exercise(conn: sqlite3.Connection, kb: Knowledge, eid: str) -> dict | None:
    if eid in kb.exercises:
        return kb.exercises[eid]
    import json
    row = conn.execute("SELECT body FROM custom_exercises WHERE id = ?", (eid,)).fetchone()
    return json.loads(row["body"]) if row else None


def e1rm(weight_kg: float | None, reps: int | None) -> float:
    """Epley. Only trusted up to 12 reps; beyond that it drifts badly."""
    if not weight_kg or not reps or reps > 12:
        return 0.0
    return weight_kg if reps == 1 else weight_kg * (1 + reps / 30)


def last_session(conn: sqlite3.Connection, eid: str, before: str | None = None) -> tuple[str | None, list[SetIn]]:
    row = conn.execute(
        """SELECT w.id, w.date FROM workouts w JOIN sets s ON s.workout_id = w.id
           WHERE s.exercise_id = ? AND s.kind = 'work' AND w.finished_at IS NOT NULL AND w.id != ?
           ORDER BY w.started_at DESC LIMIT 1""", (eid, before or "")).fetchone()
    if not row:
        return None, []
    rows = conn.execute("SELECT * FROM sets WHERE workout_id = ? AND exercise_id = ? AND kind = 'work' ORDER BY position", (row["id"], eid))
    return row["date"], [_set(r) for r in rows]


def _set(r: sqlite3.Row) -> SetIn:
    return SetIn(**{k: r[k] for k in SetIn.model_fields})


def increment(ex: dict, units: str) -> float:
    """Smallest sensible jump, in kg."""
    lower = bool({"quads", "hamstrings", "glutes"} & set(ex["primary"]))
    heavy = lower and ex.get("compound") and bool({"barbell", "trap_bar", "smith", "machine"} & set(ex["equipment"]))
    if units == "us":
        return (10 if heavy else 5) * LB
    return 5.0 if heavy else 2.5


def suggest(ex: dict, sets: list[SetIn], rep_min: int, rep_max: int, target_rir: float | None, units: str, days_off: int = 0) -> tuple[float | None, str]:
    """Double progression: earn the top of the rep range on every set, then add weight.

    Rules from knowledge/docs/training/programming-and-progression.md.
    """
    loaded = [s for s in sets if s.weight_kg and s.reps]
    if ex["tracking"] != "weight_reps" or not loaded:
        if ex["tracking"] == "weight_reps":
            return None, f"First time: pick a weight you could lift about {rep_max + 2} times."
        return None, "Beat last time by a rep or a few seconds." if sets else ""
    top = max(s.weight_kg for s in loaded)
    at_top = [s for s in loaded if s.weight_kg >= top - 0.01]
    step = increment(ex, units)
    if days_off > 21:
        share = 0.9 if days_off <= 31 else 0.8
        return top * share, f"It's been {days_off // 7} weeks. Start at about {share:.0%} and you'll be back quickly."
    to_failure = target_rir is not None and target_rir >= 1 and all(s.rir == 0 for s in at_top)
    if len(at_top) == len(loaded) and all(s.reps >= rep_max for s in at_top) and not to_failure:
        if step > 0.1 * top and min(s.reps for s in at_top) < rep_max + 3:
            return top, f"The next weight up is a big jump. Work to {rep_max + 3} reps first."
        return top + step, f"You hit {rep_max} on every set last time, so go up."
    best = max(s.reps for s in at_top)
    if best < rep_min - 1:
        return max(top - step, step), f"Last time fell short of {rep_min} reps. Step back down and build up again."
    return top, f"Same weight. Add a rep until every set reaches {rep_max}."


def plan_day(conn: sqlite3.Connection, kb: Knowledge, p: Profile, program: dict, day_index: int, today: str) -> PlannedWorkout:
    day = program["days"][day_index % len(program["days"])]
    out = []
    for e in day["exercises"]:
        ex = exercise(conn, kb, e["exercise_id"])
        if not ex:
            continue
        when, sets = last_session(conn, e["exercise_id"])
        weight, reason = suggest(ex, sets, e["rep_min"], e["rep_max"], e.get("rir"), p.units, days_between(when, today) if when else 0)
        out.append(PlannedExercise(**{k: e.get(k) for k in ("exercise_id", "sets", "rep_min", "rep_max", "rir", "rest_sec")},
                                   note=e.get("note") or "", suggested_weight_kg=weight, reason=reason, last_sets=sets, last_date=when))
    return PlannedWorkout(name=day["name"], program_id=program["id"], program_name=program["name"],
                          day_index=day_index % len(program["days"]), exercises=out)


def next_day_index(conn: sqlite3.Connection, program: dict, since: str) -> int:
    row = conn.execute("""SELECT day_index FROM workouts WHERE program_id = ? AND finished_at IS NOT NULL AND started_at >= ?
                          ORDER BY started_at DESC LIMIT 1""", (program["id"], since)).fetchone()
    return 0 if row is None or row["day_index"] is None else (row["day_index"] + 1) % len(program["days"])


def next_session(conn: sqlite3.Connection, kb: Knowledge, day: str) -> tuple[dict, str, int] | None:
    """(active program, name of its next day, sessions finished in the 7 days to `day`), or None without a program.
    A session is due when that count is under the program's days_per_week."""
    active = store.active_program(conn)
    every = store.programs(conn, kb.programs)
    if not active or active[0] not in every:
        return None
    prog = every[active[0]]
    done = len(store.workouts(conn, "date > ? AND date <= ? AND finished_at IS NOT NULL", (shift(day, -7), day), 14))
    return prog, prog["days"][next_day_index(conn, prog, active[1])]["name"], done


def records(conn: sqlite3.Connection, workout_id: str) -> list[PersonalRecord]:
    """Exercises whose best estimated 1RM beat everything before this workout."""
    out = []
    started = conn.execute("SELECT started_at FROM workouts WHERE id = ?", (workout_id,)).fetchone()["started_at"]
    for (eid,) in conn.execute("SELECT DISTINCT exercise_id FROM sets WHERE workout_id = ?", (workout_id,)).fetchall():
        now = max((e1rm(r["weight_kg"], r["reps"]) for r in conn.execute(
            "SELECT weight_kg, reps FROM sets WHERE workout_id = ? AND exercise_id = ? AND kind = 'work'", (workout_id, eid))), default=0)
        before = max((e1rm(r["weight_kg"], r["reps"]) for r in conn.execute(
            """SELECT s.weight_kg, s.reps FROM sets s JOIN workouts w ON w.id = s.workout_id
               WHERE s.exercise_id = ? AND s.kind = 'work' AND w.started_at < ?""", (eid, started))), default=0)
        if before and now > before + 0.1:
            out.append(PersonalRecord(exercise_id=eid, e1rm_kg=round(now, 1), previous_kg=round(before, 1)))
    return out


def muscle_sets(conn: sqlite3.Connection, kb: Knowledge, start: str, end: str) -> dict[str, float]:
    """Hard sets per muscle: 1 for a main muscle, 0.5 for a helper."""
    out: dict[str, float] = {}
    for r in conn.execute("""SELECT s.exercise_id, COUNT(*) n FROM sets s JOIN workouts w ON w.id = s.workout_id
                             WHERE s.kind = 'work' AND w.date BETWEEN ? AND ? GROUP BY s.exercise_id""", (start, end)):
        ex = exercise(conn, kb, r["exercise_id"])
        if not ex or ex.get("pattern") in ("cardio", "mobility"):
            continue
        for m in ex["primary"]:
            out[m] = out.get(m, 0) + r["n"]
        for m in ex["secondary"]:
            out[m] = out.get(m, 0) + r["n"] / 2
    return dict(sorted(out.items(), key=lambda kv: -kv[1]))
