"""Phone reminders, planned here and scheduled on the phone as local notifications.

Nothing is pushed. Data only changes through the app, and the app asks for a new plan on launch, on return and after
each change, so a plan made from the current state is right. Days ahead assume nothing changes; the next plan fixes that.
"""

from __future__ import annotations

import sqlite3

from . import body, store, training
from .knowledge import Knowledge
from .models import PlannedReminder

LIMIT = 40  # iOS keeps 64 pending notifications per app; leave room for the rest timer
SUPPLEMENT_DAYS = 7


def names(items: list[str]) -> str:
    """"creatine", "creatine and zinc", "creatine, zinc and fish oil"."""
    items = [n.split(" (")[0] for n in items]  # "Fish oil (omega-3 EPA+DHA)" is for the catalog
    items = [n[:1].lower() + n[1:] if n[1:2].islower() else n for n in items]  # "Creatine" reads as a word mid-sentence; "DHA" stays
    return ", ".join(items[:-1]) + f" and {items[-1]}" if len(items) > 1 else "".join(items)


def plan(conn: sqlite3.Connection, kb: Knowledge, day: str, time: str) -> list[PlannedReminder]:
    """Notifications still to come, from the phone's own `day` and `time`, soonest first."""
    r, p = store.reminders(conn), store.profile(conn)
    if not r.enabled or not p.onboarded:
        return []
    out: list[PlannedReminder] = []

    def add(kind: str, d: str, t: str | None, title: str, text: str, to: str | None = None, ids: list[str] | None = None):
        if t and (d, t) > (day, time):
            out.append(PlannedReminder(id=f"{kind}:{d}:{t}", kind=kind, date=d, time=t, title=title, body=text, to=to, supplement_ids=ids or []))

    # Supplements, grouped by time. A tick made by hand today means it's done; an automatic one proves nothing, so it still reminds.
    items = [s for s in store.stack(conn, day, kb.supplements) if s["remind_at"]]
    for i in range(SUPPLEMENT_DAYS):
        d = body.shift(day, i)
        groups: dict[str, list[dict]] = {}
        for s in items:
            if not (i == 0 and s["taken"] and s["by_hand"]):
                groups.setdefault(s["remind_at"], []).append(s)
        for t, group in groups.items():
            auto = [s for s in group if s["auto"]]
            some = names([s["name"] for s in auto])
            text = ("Already ticked for you." if len(auto) == len(group) else f"{some[:1].upper()}{some[1:]} already ticked for you." if auto
                    else "Tick them off on Today.")
            title = f"Time for {names([s['name'] for s in group])}"
            if len(group) > 3:  # the phone cuts a long title off
                title, text = f"Time for your {len(group)} supplements", f"{(full := names([s['name'] for s in group]))[:1].upper()}{full[1:]}."
            add("supplement", d, t, title, text, None, [s["supplement_id"] for s in group])

    # Food. Today's reminders depend on what's logged; later days assume nothing yet, and the next plan corrects that.
    eaten = store.intake_by_day(conn, day, day).get(day)
    targets = store.targets(conn, day)
    for i in range(3):
        d = body.shift(day, i)
        if i or not eaten:
            add("log_food", d, r.log_food, "Nothing logged yet", "A photo or a few words is enough.", "log_food")
            add("behind", d, r.behind, "Nothing logged today", "Add what you've had so far.", "log_food")
        elif targets:
            protein, kcal = targets.protein_g - eaten["protein_g"], targets.kcal - eaten["kcal"]
            short = [f"{protein:.0f} g protein" if protein > 25 else "", f"{kcal:.0f} kcal" if kcal > 0.35 * targets.kcal else ""]
            if any(short):
                add("behind", d, r.behind, "Still to go today", f"{' and '.join(filter(None, short))} to go.", "log_food")

    # Weigh-in: once, on the first day three or more days after the last one.
    if r.weigh_in:
        last = store.weights(conn)[-1:]
        d = max(body.shift(last[0][0], 3), day) if last else day
        if (d, r.weigh_in) <= (day, time):
            d = body.shift(d, 1)
        add("weigh_in", d, r.weigh_in, "Time to weigh in", "After the bathroom, before food.")

    # Workout: today if a session is due and not done yet, and tomorrow if one will be due then.
    trained = store.workout_count(conn, "date = ? AND finished_at IS NOT NULL", (day,))
    for i, d in enumerate((day, body.shift(day, 1))):
        nxt = training.next_session(conn, kb, d)
        if nxt and nxt[2] < nxt[0]["days_per_week"] and not (i == 0 and trained):
            add("workout", d, r.workout, f"Next up: {nxt[1]}", f"About {nxt[0]['minutes']} minutes.", "train")

    return sorted(out, key=lambda x: (x.date, x.time, x.kind))[:LIMIT]
