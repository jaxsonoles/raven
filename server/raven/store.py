"""Reads and writes for the user's own data. Connection first, commits itself."""

from __future__ import annotations

import json
import re
import sqlite3
from datetime import date, datetime, timedelta, timezone

from .db import kv_get, kv_set, now
from .models import FoodItem, Meal, MealIn, Profile, ProgramIn, Reminders, SetIn, StackIn, Targets, Workout, WorkoutIn

MACROS = ("kcal", "protein_g", "carbs_g", "fat_g", "fiber_g")


def profile(conn: sqlite3.Connection) -> Profile:
    raw = kv_get(conn, "profile")
    return Profile.model_validate_json(raw) if raw else Profile()


def save_profile(conn: sqlite3.Connection, p: Profile) -> None:
    kv_set(conn, "profile", p.model_dump_json())


def reminders(conn: sqlite3.Connection) -> Reminders:
    raw = kv_get(conn, "reminders")
    return Reminders.model_validate_json(raw) if raw else Reminders()


def save_reminders(conn: sqlite3.Connection, r: Reminders) -> None:
    kv_set(conn, "reminders", r.model_dump_json())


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


def meal(conn: sqlite3.Connection, meal_id: str) -> Meal | None:
    r = conn.execute("SELECT * FROM meals WHERE id = ?", (meal_id,)).fetchone()
    return _meal(r) if r else None


def meals(conn: sqlite3.Connection, start: str, end: str) -> list[Meal]:
    return [_meal(r) for r in conn.execute("SELECT * FROM meals WHERE date BETWEEN ? AND ? ORDER BY date, logged_at", (start, end))]


def recent_meals(conn: sqlite3.Connection, limit: int = 20, day: str | None = None) -> list[Meal]:
    """Distinct meals, most often and most recently eaten first. For one-tap repeats.
    Only the 180 days up to `day`, or up to the newest meal, count, so this stays quick however long the log gets."""
    return [_meal(r) for r in conn.execute(
        """SELECT * FROM (SELECT *, COUNT(*) OVER (PARTITION BY lower(title)) n,
                          ROW_NUMBER() OVER (PARTITION BY lower(title) ORDER BY logged_at DESC) rn FROM meals
                          WHERE date >= date(COALESCE(?, (SELECT MAX(date) FROM meals)), '-180 days'))
           WHERE rn = 1 ORDER BY n DESC, logged_at DESC LIMIT ?""", (day, limit))]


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
    sets: dict[str, list[SetIn]] = {r["id"]: [] for r in rows}
    for s in conn.execute(f"SELECT * FROM sets WHERE workout_id IN ({','.join('?' * len(rows))}) ORDER BY workout_id, position", tuple(sets)):
        sets[s["workout_id"]].append(SetIn(**{k: s[k] for k in SetIn.model_fields}))
    out = []
    for r in rows:
        volume = sum((s.weight_kg or 0) * (s.reps or 0) for s in sets[r["id"]] if s.kind == "work")
        out.append(Workout(**dict(r), sets=sets[r["id"]], volume_kg=round(volume, 1)))
    return out


def workout_count(conn: sqlite3.Connection, where: str, args: tuple = ()) -> int:
    return conn.execute(f"SELECT COUNT(*) FROM workouts WHERE {where}", args).fetchone()[0]


def active_program(conn: sqlite3.Connection) -> tuple[str, str] | None:
    """(program id, when it was started)"""
    raw = kv_get(conn, "program")
    return tuple(json.loads(raw)) if raw else None


PROGRESSION = ("Double progression, per exercise. Add a rep to a set when you can. When every set reaches the top of the rep range, "
               "the weight goes up by the smallest step next time. Fall well short of the bottom of the range and it steps back down.")


def custom_programs(conn: sqlite3.Connection) -> list[dict]:
    return [json.loads(r["body"]) for r in conn.execute("SELECT body FROM custom_programs ORDER BY updated_at DESC")]


def programs(conn: sqlite3.Connection, built_in: dict[str, dict]) -> dict[str, dict]:
    """Built-in programs plus the user's own, which have ids starting custom-."""
    return {**built_in, **{p["id"]: p for p in custom_programs(conn)}}


def save_program(conn: sqlite3.Connection, pid: str, p: ProgramIn) -> dict:
    """Stored in the same shape as a built-in program, so planning and display treat both alike."""
    days = [d.model_dump() for d in p.days]
    # About 45 s a set plus the rest after it, averaged over the days.
    minutes = sum(sum(e["sets"] * (45 + e["rest_sec"]) for e in d["exercises"]) for d in days) / len(days) / 60
    row = {"id": pid, "name": p.name.strip(), "custom": True, "goals": [], "level": "custom", "days_per_week": len(days),
           "minutes": max(5, round(minutes / 5) * 5), "equipment": "gym", "schedule": p.schedule.strip(),
           "summary": f"Your own program, {len(days)} day{'s' if len(days) != 1 else ''}.", "progression": PROGRESSION,
           "deload": "", "doc": "", "pmids": [], "days": days}
    conn.execute("INSERT OR REPLACE INTO custom_programs VALUES (?, ?, ?)", (pid, json.dumps(row), now()))
    conn.commit()
    return row


def delete_program(conn: sqlite3.Connection, pid: str) -> bool:
    gone = conn.execute("DELETE FROM custom_programs WHERE id = ?", (pid,)).rowcount > 0
    active = active_program(conn)
    if gone and active and active[0] == pid:
        kv_set(conn, "program", None)
    conn.commit()
    return gone


# --- supplements, metrics, memory -------------------------------------------------------
CUSTOM_ID = re.compile(r"custom-[a-z0-9-]{1,50}")


def custom_id(name: str) -> str:
    """The id for the user's own supplement. Same rule as customId() in the app, so a name always gives the same id."""
    return "custom-" + (re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:40].strip("-") or "item")


def fill_stack(conn: sqlite3.Connection, day: str) -> None:
    """Tick every auto item for each day from its `auto_from` to `day`, then move `auto_from` past it.

    So days the app wasn't opened are filled in, while a day already filled and then un-ticked stays un-ticked.
    `day` is the user's own date; the server's UTC clock only caps it, against a phone with a wrong date.
    """
    last = min(date.fromisoformat(day), datetime.now(timezone.utc).date() + timedelta(days=1))
    due = lambda: conn.execute("SELECT supplement_id, auto_from FROM stack WHERE auto_from IS NOT NULL AND auto_from <= ?", (last.isoformat(),)).fetchall()  # noqa: E731
    if not due():  # the usual case, which needs no write lock
        return
    # The app asks for several things at once. Look again under the lock, or a stale read could undo an un-tick or turn auto back on.
    conn.execute("BEGIN IMMEDIATE")
    for r in due():
        first = max(date.fromisoformat(r["auto_from"]), last - timedelta(days=120))
        days = [(first + timedelta(days=i)).isoformat() for i in range((last - first).days + 1)]
        conn.executemany("INSERT OR IGNORE INTO stack_log VALUES (?, ?, 1)", [(d, r["supplement_id"]) for d in days])
        conn.execute("UPDATE stack SET auto_from = ? WHERE supplement_id = ?", ((last + timedelta(days=1)).isoformat(), r["supplement_id"]))
    conn.commit()


def stack(conn: sqlite3.Connection, day: str, catalog: dict[str, dict]) -> list[dict]:
    """The stack as it stands on `day`, auto ticks filled in. `by_hand` is False for a tick made automatically."""
    fill_stack(conn, day)
    log = {r["supplement_id"]: not r["auto"] for r in conn.execute("SELECT supplement_id, auto FROM stack_log WHERE date = ?", (day,))}
    return [{"supplement_id": r["supplement_id"], "name": catalog.get(r["supplement_id"], {}).get("name") or r["name"] or r["supplement_id"],
             "dose": r["dose"], "timing": r["timing"], "added": r["added"], "taken": r["supplement_id"] in log, "by_hand": log.get(r["supplement_id"], False),
             "auto": r["auto_from"] is not None, "remind_at": r["remind_at"]}
            for r in conn.execute("SELECT * FROM stack ORDER BY added, supplement_id")]


def stack_row(conn: sqlite3.Connection, sid: str) -> dict | None:
    r = conn.execute("SELECT * FROM stack WHERE supplement_id = ?", (sid,)).fetchone()
    return dict(r) if r else None


def save_stack(conn: sqlite3.Connection, catalog: dict[str, dict], sid: str, s: StackIn, day: str) -> None:
    """Add or change an item: a catalog id, or custom-... with a name. Only the fields sent change.
    Raises LookupError for an unknown id and ValueError for an item of your own with no name."""
    item = catalog.get(sid)
    if not item and not CUSTOM_ID.fullmatch(sid):
        raise LookupError("No such supplement.")
    conn.execute("BEGIN IMMEDIATE")  # nothing may move auto_from between this read and the write
    with conn:
        old, sent = stack_row(conn, sid), s.model_fields_set
        keep = lambda k, default: old[k] if old else default  # noqa: E731
        name = "" if item else (s.name.strip() if "name" in sent else "") or keep("name", "")
        if not item and not name:
            raise ValueError("Give it a name.")
        dose = (s.dose.strip() or (item["dose"] if item else "")) if "dose" in sent else keep("dose", item["dose"] if item else "")
        timing = (s.timing.strip() or (item["timing"] if item else "")) if "timing" in sent else keep("timing", item["timing"] if item else "")
        # Turning auto on starts today; leaving it on keeps its place, so a day already filled is never filled again.
        auto_from = keep("auto_from", None)
        if "auto" in sent:
            auto_from = (auto_from or day) if s.auto else None
        remind_at = s.remind_at if "remind_at" in sent else keep("remind_at", None)
        conn.execute("""INSERT INTO stack (supplement_id, dose, timing, added, name, remind_at, auto_from) VALUES (?,?,?,?,?,?,?)
                        ON CONFLICT(supplement_id) DO UPDATE SET dose = excluded.dose, timing = excluded.timing, name = excluded.name,
                        remind_at = excluded.remind_at, auto_from = excluded.auto_from""", (sid, dose, timing, day, name, remind_at, auto_from))


def restore_stack(conn: sqlite3.Connection, sid: str, row: dict | None) -> None:
    """Put an item back exactly as it was, or take it off if it wasn't there."""
    if row is None:
        conn.execute("DELETE FROM stack WHERE supplement_id = ?", (sid,))
    else:
        conn.execute("INSERT OR REPLACE INTO stack (supplement_id, dose, timing, added, name, remind_at, auto_from) VALUES (?,?,?,?,?,?,?)",
                     (sid, row["dose"], row["timing"], row["added"], row["name"], row["remind_at"], row["auto_from"]))
    conn.commit()


def stack_state(conn: sqlite3.Connection, a: dict):
    """What a coach change to the stack looks like now: the item's row, or for a tick, the log row's `auto` (None if not ticked)."""
    if a["op"] == "taken":
        r = conn.execute("SELECT auto FROM stack_log WHERE date = ? AND supplement_id = ?", (a["date"], a["id"])).fetchone()
        return r["auto"] if r else None
    return stack_row(conn, a["id"])


def setting_state(conn: sqlite3.Connection, field: str, day: str):
    """A setting's raw value now: a profile field, a target on `day`, a reminder, or the stored program (with when it started)."""
    if field in MACROS:
        t = targets(conn, day)
        return getattr(t, field) if t else None
    if field == "program":
        return kv_get(conn, "program")
    if field.startswith("reminder"):
        return getattr(reminders(conn), "enabled" if field == "reminders_enabled" else field.removeprefix("reminder_"))
    return getattr(profile(conn), field)


def same_state(a, b) -> bool:
    """Stack rows compare on what the user sees: `auto_from` moves on every day while auto is on."""
    norm = lambda x: {**{k: x[k] for k in ("name", "dose", "timing", "remind_at")}, "auto": x["auto_from"] is not None} if isinstance(x, dict) else x  # noqa: E731
    return norm(a) == norm(b)


def tick(conn: sqlite3.Connection, day: str, sid: str, taken: bool) -> None:
    """Fills first, so an un-tick that arrives before the day was ever read still sticks."""
    fill_stack(conn, day)
    if taken:
        conn.execute("INSERT INTO stack_log VALUES (?, ?, 0) ON CONFLICT(date, supplement_id) DO UPDATE SET auto = 0", (day, sid))
    else:
        conn.execute("DELETE FROM stack_log WHERE date = ? AND supplement_id = ?", (day, sid))
    conn.commit()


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


# --- chat ------------------------------------------------------------------------------------
def forget_old_chat(conn: sqlite3.Connection, minutes: int = 30) -> int:
    """Chats are not kept. Once the newest message is over `minutes` old the conversation is deleted; `memories` stay."""
    cutoff = (datetime.now(timezone.utc) - timedelta(minutes=minutes)).isoformat(timespec="seconds")
    newest = conn.execute("SELECT MAX(created_at) FROM chat").fetchone()[0]
    if not newest or newest >= cutoff:  # the usual case, which needs no write lock
        return 0
    conn.execute("PRAGMA secure_delete = ON")  # overwrite the freed pages too
    n = conn.execute("DELETE FROM chat WHERE (SELECT MAX(created_at) FROM chat) < ?", (cutoff,)).rowcount
    conn.commit()
    return n


def chat_reply(conn: sqlite3.Connection, meal_id: str) -> dict | None:
    """The reply already given to a message sent with this id, if the app lost it and is asking again."""
    r = conn.execute("""SELECT chat.id FROM chat, json_each(chat.actions) a WHERE json_extract(a.value, '$.type') = 'sent'
                        AND json_extract(a.value, '$.id') = ? LIMIT 1""", (meal_id,)).fetchone()
    return chat(conn, "id = ?", (r["id"],), 1)[0] if r else None


def _action(conn: sqlite3.Connection, a: dict, index: int) -> dict | None:
    """A stored action filled in from what is saved now, so later edits and deletions show."""
    if a.get("type") in ("stack", "setting"):  # shown as stored; "removed" once undone or changed since
        state = stack_state(conn, a) if a["type"] == "stack" else setting_state(conn, a["field"], a["date"])
        shown = {k: v for k, v in a.items() if k not in ("previous", "after", "replaced")} | {"index": index}
        return shown if same_state(state, a["after"]) else {**shown, "removed": True, "undone": same_state(state, a["previous"])}
    if a.get("type") == "meal":
        r = conn.execute("SELECT id, date, slot, title, kcal, protein_g, carbs_g, fat_g FROM meals WHERE id = ?", (a["id"],)).fetchone()
        return {"type": "meal", **dict(r)} if r else {"type": "meal", "id": a["id"], "removed": True}
    if a.get("type") == "weight":
        r = conn.execute("SELECT kg FROM weights WHERE date = ?", (a["date"],)).fetchone()
        return a if r and abs(r["kg"] - a["kg"]) < 1e-6 else {**a, "removed": True}
    if a.get("type") == "sent":
        return a  # tells the app which message this answers; see chat_reply
    return None  # a draft from before meals were saved at once


def chat(conn: sqlite3.Connection, where: str = "1", args: tuple = (), limit: int = 60) -> list[dict]:
    """Messages oldest first. A meal or a day's weight corrected later in the chat keeps its card only on the newest message about it."""
    rows = [dict(r) for r in conn.execute(f"SELECT * FROM chat WHERE {where} ORDER BY id DESC LIMIT ?", (*args, limit))]
    seen: set[tuple] = set()
    for r in rows:
        actions = []
        for i, a in enumerate(json.loads(r["actions"])):
            t = a.get("type")
            key = (t, a.get("field")) if t == "setting" else (t, a.get("id"), a.get("op") == "taken") if t == "stack" else (t, a.get("id") or a.get("date"))
            if key in seen:
                continue
            seen.add(key)
            if filled := _action(conn, a, i):
                actions.append(filled)
        r["citations"], r["actions"] = json.loads(r["citations"]), actions
    return rows[::-1]
