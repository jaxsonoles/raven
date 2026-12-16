"""Body maths: calorie and macro targets, weight trend, learned expenditure.

All pure functions of their inputs. The evidence and formulas are in
knowledge/docs/nutrition/energy-balance-and-calorie-targets.md and
knowledge/docs/tracking/body-composition-and-progress.md.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import date, timedelta

from .models import Profile, Targets

# The textbook 7,700 overstates it: measured values in dieters run about 4,900 to 6,800 as the diet goes on.
KCAL_PER_KG = 7000
MAX_DEFICIT = 500  # larger daily deficits cost lean mass even with lifting; only "fast" goes past it
MAX_STEP = 200  # most a target moves in one weekly adjustment
KCAL_FLOOR = {"male": 1500, "female": 1200}
ACTIVITY = {"sedentary": 1.3, "light": 1.4, "moderate": 1.55, "high": 1.7}
PER_SESSION = 0.025  # added to the multiplier per weekly training session
# Share of body weight to change per week. Negative = lose.
RATE = {
    "lose_fat": {"slow": -0.004, "moderate": -0.006, "fast": -0.009},
    "build_muscle": {"slow": 0.002, "moderate": 0.003, "fast": 0.0045},
    "recomp": {"slow": 0.0, "moderate": -0.001, "fast": -0.002},
    "strength": {"slow": 0.0, "moderate": 0.001, "fast": 0.002},
    "endurance": {"slow": 0.0, "moderate": 0.0, "fast": 0.0},
    "health": {"slow": 0.0, "moderate": 0.0, "fast": 0.0},
}
PROTEIN_G_PER_KG = {"lose_fat": 2.2, "build_muscle": 1.8, "recomp": 2.0, "strength": 1.8, "endurance": 1.6, "health": 1.4}


def days_between(a: str, b: str) -> int:
    return (date.fromisoformat(b) - date.fromisoformat(a)).days


def shift(day: str, n: int) -> str:
    return (date.fromisoformat(day) + timedelta(days=n)).isoformat()


def age_on(birth: str, day: str) -> int:
    b, d = date.fromisoformat(birth), date.fromisoformat(day)
    return d.year - b.year - ((d.month, d.day) < (b.month, b.day))


def bmr(p: Profile, kg: float, day: str) -> float:
    """Katch-McArdle when body fat is known, else Mifflin-St Jeor."""
    if p.body_fat_pct:
        return 370 + 21.6 * kg * (1 - p.body_fat_pct / 100)
    return 10 * kg + 6.25 * p.height_cm - 5 * age_on(p.birth_date, day) + (5 if p.sex == "male" else -161)


def formula_tdee(p: Profile, kg: float, day: str) -> float:
    return bmr(p, kg, day) * (ACTIVITY[p.activity] + PER_SESSION * p.days_per_week)


def reference_weight(p: Profile, kg: float) -> float:
    """Protein scales with lean mass, so cap the weight used for it when body fat is high."""
    if p.body_fat_pct:
        return min(kg, kg * (1 - p.body_fat_pct / 100) / 0.8)
    return min(kg, 27.5 * (p.height_cm / 100) ** 2)


NO_DEFICIT = re.compile(r"pregnan|breastfeed|eating disorder|anorexi|bulimi|binge", re.I)
KIDNEY = re.compile(r"kidney (disease|failure|damage)|\bckd\b|renal|dialysis", re.I)


def make_targets(p: Profile, kg: float, day: str, tdee: float, source: str, previous: int | None = None) -> Targets:
    notes = []
    weekly = RATE[p.goal][p.pace] * kg
    # Hard limits from knowledge/docs/safety/red-flags-and-limits.md, enforced here so they never depend on the model.
    if weekly < 0 and (age_on(p.birth_date, day) < 18 or NO_DEFICIT.search(p.conditions)):
        weekly = 0.0
        notes.append("Set to maintenance. With what's in your profile, only a clinician should plan a calorie deficit.")
    change = weekly * KCAL_PER_KG / 7
    if change < -MAX_DEFICIT and p.pace != "fast":
        change, weekly = -MAX_DEFICIT, -MAX_DEFICIT * 7 / KCAL_PER_KG
    kcal = tdee + change
    if previous and abs(kcal - previous) > MAX_STEP:
        kcal = previous + (MAX_STEP if kcal > previous else -MAX_STEP)
        notes.append(f"Moving in steps of {MAX_STEP} kcal, so this will keep adjusting over the next weeks.")
    floor = KCAL_FLOOR[p.sex]
    if kcal < floor:
        notes.append(f"Raised to a {floor} kcal floor. Going lower needs medical supervision.")
        kcal = floor
    ref = reference_weight(p, kg)
    protein = PROTEIN_G_PER_KG[p.goal] * ref
    if KIDNEY.search(p.conditions):
        protein = 0.8 * ref
        notes.append("Protein is kept low because you listed a kidney condition. Ask your doctor what's right for you.")
    fat = max(0.7 * ref, 0.25 * kcal / 9)
    carbs = (kcal - 4 * protein - 9 * fat) / 4
    if carbs < 50:  # only at very low calories: protect protein, give back fat down to the 0.5 g/kg floor
        fat = max(0.5 * ref, (kcal - 4 * protein - 200) / 9)
        carbs = max(0, (kcal - 4 * protein - 9 * fat) / 4)
    if weekly:
        lb = abs(weekly) * 2.20462
        if p.pace == "fast" and change < -MAX_DEFICIT:
            notes.append("A deficit this size can cost some muscle. Keep protein high and keep lifting, or pick a slower pace.")
        notes.append(f"Aims to {'lose' if weekly < 0 else 'gain'} about {abs(weekly):.2f} kg ({lb:.1f} lb) a week.")
    if source == "formula":
        notes.append("Starting estimate from a formula that can be off by 10% or more. It corrects itself once you have about two weeks of weigh-ins and food logs.")
    else:
        notes.append("Based on your own logged food and weight trend.")
    return Targets(date=day, kcal=round(kcal / 10) * 10, protein_g=round(protein / 5) * 5, carbs_g=round(carbs / 5) * 5,
                   fat_g=round(fat), fiber_g=round(min(max(14 * kcal / 1000, 25), 45)), tdee=round(tdee), source=source, notes=notes)


def weight_trend(weights: list[tuple[str, float]], alpha: float = 0.1) -> list[tuple[str, float, float]]:
    """[(date, kg)] in date order → [(date, kg, trend)].

    Exponentially weighted average, with alpha compounded over skipped days so
    a gap doesn't make the trend lag.
    """
    out: list[tuple[str, float, float]] = []
    for day, kg in weights:
        if not out:
            first = [x for _, x in weights[:3]]
            trend = sum(first) / len(first)
        else:
            a = 1 - (1 - alpha) ** max(1, days_between(out[-1][0], day))
            trend = out[-1][2] + a * (kg - out[-1][2])
        out.append((day, kg, trend))
    return out


def slope_kg_per_day(points: list[tuple[str, float]]) -> float:
    """Least-squares slope. Less biased than subtracting two lagging trend values."""
    xs = [days_between(points[0][0], d) for d, _ in points]
    mx, my = sum(xs) / len(xs), sum(y for _, y in points) / len(points)
    var = sum((x - mx) ** 2 for x in xs)
    return sum((x - mx) * (y - my) for x, (_, y) in zip(xs, points)) / var if var else 0.0


@dataclass(frozen=True)
class Expenditure:
    kcal: float
    ready: bool
    message: str


def learned_tdee(weights: list[tuple[str, float]], intake: dict[str, float], prior: float, rmr: float, day: str, window: int = 21) -> Expenditure:
    """Expenditure = average intake − energy stored, moved toward gradually.

    The algorithm and thresholds come from knowledge/docs/tracking/body-composition-and-progress.md.
    How far the estimate moves from `prior` depends on how precisely the weight slope is known, so noisy or
    sparse weigh-ins can't swing a target. Today's food is excluded because the day isn't over.
    """
    start = shift(day, -window)
    w = [(d, kg) for d, kg in weights if start <= d <= day]
    span = days_between(w[0][0], w[-1][0]) if len(w) > 1 else 0
    food = {d: k for d, k in intake.items() if start <= d < day and k >= 800}
    need = []
    if len(w) < 7 or span < 13:
        need.append(f"weigh-ins ({len(w)} so far; needs 7 or more across two weeks)")
    if len(food) < 10:
        need.append(f"full food days ({len(food)} of 10)")
    if need:
        return Expenditure(prior, False, "Still learning your real calorie burn. Needs more " + " and ".join(need) + ".")

    slope = slope_kg_per_day(w)
    xs = [days_between(w[0][0], d) for d, _ in w]
    mx, my = sum(xs) / len(xs), sum(kg for _, kg in w) / len(w)
    sd = (sum((kg - my - slope * (x - mx)) ** 2 for x, (_, kg) in zip(xs, w)) / (len(w) - 2)) ** 0.5
    error = KCAL_PER_KG * sd / sum((x - mx) ** 2 for x in xs) ** 0.5
    raw = sum(food.values()) / len(food) - slope * KCAL_PER_KG
    if not 1.2 * rmr <= raw <= 2.4 * rmr:
        return Expenditure(prior, False, "Your food log and weight trend don't add up yet, usually because some food isn't logged. Keeping the current estimate.")
    if error > 200:
        return Expenditure(prior, False, "Your weight is bouncing too much to read yet. More morning weigh-ins will settle it.")
    # Two weekly steps of 0.5 (or 0.25), because targets change every two weeks.
    trust, word = (0.75, "good") if error <= 100 and span >= 18 else (0.45, "fair")
    return Expenditure(prior + trust * (raw - prior), True, f"Learned from {len(food)} days of food and {len(w)} weigh-ins. Confidence is {word}.")
