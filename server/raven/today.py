"""The daily to-do list. Plain rules, no model, so it's instant and works when Claude is down."""

from __future__ import annotations

import sqlite3

from . import body, store, training
from .coach import current_targets
from .knowledge import Knowledge
from .models import Recommendation

PROTEIN_IDEAS = "chicken breast, Greek yogurt, eggs, tuna, lean beef, tofu or a whey shake"


def recommendations(conn: sqlite3.Connection, kb: Knowledge, day: str, hour: int) -> list[Recommendation]:
    p = store.profile(conn)
    out: list[Recommendation] = []
    where = {"workout": "train", "food": "log_food", "supplement": "supplements", "safety": "coach", "recovery": "train", "setup": "progress"}

    def add(kind, title, detail, to=None):
        out.append(Recommendation(kind=kind, title=title, detail=detail, to=to or where.get(kind)))

    ws = store.weights(conn, body.shift(day, -60), day)
    if not ws:
        out.append(Recommendation(kind="weight", title="Log your weight", detail="Your calorie and protein targets are built from it."))
        return out

    targets, learned = current_targets(conn, day)
    eaten = store.intake_by_day(conn, day, day).get(day, dict.fromkeys(store.MACROS, 0))

    # Safety first: losing too fast costs muscle and can signal a problem.
    recent = [w for w in ws if w[0] >= body.shift(day, -21)]
    if len(recent) >= 6 and body.days_between(recent[0][0], recent[-1][0]) >= 13:
        weekly = body.slope_kg_per_day(recent) * 7
        if weekly < -0.01 * recent[-1][1]:
            add("safety", "You're losing weight fast", "Your trend is down more than 1% of body weight a week. Eat 200 to 300 kcal more a day, and see a doctor if you aren't trying to lose weight.")

    # Lifters past the beginner stage do better with an easier week every 6 to 8.
    streak = 0
    while streak < 8 and len(store.workouts(conn, "finished_at IS NOT NULL AND date > ? AND date <= ?", (body.shift(day, -7 * (streak + 1)), body.shift(day, -7 * streak)), 2)) == 2:
        streak += 1
    if p.experience != "beginner" and streak >= 7:
        add("recovery", "Consider a lighter week", f"{streak}+ straight weeks of training. If lifts are stalling or joints ache, halve your sets for a week and keep the weights.")

    active = store.active_program(conn)
    trained = store.workouts(conn, "date = ? AND finished_at IS NOT NULL", (day,), 1)
    if not active:
        add("workout", "Pick a training program", f"{p.days_per_week} days a week is set in your profile. Choose a plan that fits.", "programs")
    elif not trained and active[0] in (every := store.programs(conn, kb.programs)):
        prog = every[active[0]]
        n = len(store.workouts(conn, "date > ? AND finished_at IS NOT NULL", (body.shift(day, -7),), 14))
        name = prog["days"][training.next_day_index(conn, prog, active[1])]["name"]
        if n < prog["days_per_week"]:
            add("workout", f"Next up: {name}", f"{n} of {prog['days_per_week']} sessions done in the last 7 days. About {prog['minutes']} minutes.")
        else:
            add("recovery", "Rest day earned", f"You've done {n} sessions in 7 days. An easy walk is plenty.")

    if targets:
        left_p, left_k = targets.protein_g - eaten["protein_g"], targets.kcal - eaten["kcal"]
        if hour >= 11 and not eaten["kcal"]:
            add("food", "Nothing logged yet today", "Take a photo or just type what you've had. Rough is fine.")
        elif hour >= 11 and left_p > 25:
            meals_left = 1 if hour >= 18 else 2 if hour >= 14 else 3
            each = left_p / meals_left
            if each > 60:  # more than most people can comfortably eat at once
                tip = f"Too much to make up comfortably today. Aim for 40 to 60 g in your next meal ({PROTEIN_IDEAS}) and start earlier tomorrow."
            elif meals_left > 1:
                tip = f"That's about {each:.0f} g in each of your next {meals_left} meals. Try {PROTEIN_IDEAS}."
            else:
                tip = f"Make your next meal count: {PROTEIN_IDEAS}."
            add("food", f"{left_p:.0f} g protein to go", tip)
        if hour >= 19 and left_k > 0.35 * targets.kcal and eaten["kcal"]:
            add("food", f"{left_k:.0f} kcal still open", "If you've eaten more than you logged, add it. If not, don't skip dinner.")
        if hour >= 15 and eaten["kcal"] and eaten["fiber_g"] < targets.fiber_g * 0.4:
            add("food", "Low on fiber today", "Add beans, berries, oats or a big serving of vegetables.")
    if body.days_between(ws[-1][0], day) >= 3:
        add("weight", "Weigh in tomorrow morning", "After the bathroom, before food. Three or more a week gives a trend you can trust.")
    due = [s for s in store.stack(conn, day) if not s["taken"]]
    if due:
        names = ", ".join(kb.supplements.get(s["supplement_id"], {}).get("name", s["supplement_id"]) for s in due)
        add("supplement", "Supplements left today", names)
    if not store.stack(conn, day) and len(ws) >= 3:
        add("supplement", "Get your supplement plan", "A short list matched to your goal, diet and health notes.")
    if learned and not learned.ready and len(ws) >= 3:
        add("setup", "Calories are still calibrating", learned.message)
    return out
