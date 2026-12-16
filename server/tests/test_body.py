import pytest

from raven import body
from raven.models import Profile

P = Profile(sex="male", birth_date="1996-01-01", height_cm=180, goal="lose_fat", days_per_week=4)
DAY = "2026-06-30"


def test_bmr_mifflin_and_katch():
    assert body.bmr(P, 80, DAY) == 10 * 80 + 6.25 * 180 - 5 * 30 + 5
    assert body.bmr(P.model_copy(update={"body_fat_pct": 20}), 80, DAY) == pytest.approx(370 + 21.6 * 64)


def test_targets_add_up_and_respect_floor():
    t = body.make_targets(P, 80, DAY, 2700, "formula")
    assert abs(4 * t.protein_g + 4 * t.carbs_g + 9 * t.fat_g - t.kcal) < 40
    assert t.kcal < 2700
    small = Profile(sex="female", birth_date="1990-01-01", height_cm=152, goal="lose_fat", pace="fast")
    low = body.make_targets(small, 48, DAY, 1350, "formula")
    assert low.kcal == 1200 and any("floor" in n for n in low.notes)


def test_protein_is_not_scaled_to_excess_weight():
    heavy = body.make_targets(P, 150, DAY, 3500, "formula")
    assert heavy.protein_g <= 2.3 * body.reference_weight(P, 150) < 2.3 * 100


def test_trend_smooths_and_handles_gaps():
    base = [("2026-06-01", 80), ("2026-06-02", 80), ("2026-06-03", 80)]
    daily = body.weight_trend([*base, ("2026-06-04", 82)])
    gap = body.weight_trend([*base, ("2026-06-17", 82)])
    assert daily[-1][2] == pytest.approx(80.2)
    assert gap[-1][2] > 81  # two weeks later the old value should count for little


def simulate(intake, tdee, days=28, start=80.0):
    ws, food, kg = [], {}, start
    for i in range(days + 1):
        d = body.shift(DAY, i - days)
        ws.append((d, kg + (0.6 if i % 2 else -0.6)))  # water noise
        food[d] = intake
        kg += (intake - tdee) / body.KCAL_PER_KG
    return ws, food


@pytest.mark.parametrize("true_tdee", [2300, 2700, 3000])
def test_learned_tdee_closes_most_of_the_gap_through_noise(true_tdee):
    ws, food = simulate(2200, true_tdee)
    e = body.learned_tdee(ws, food, prior=2600, rmr=1800, day=DAY)
    assert e.ready
    assert abs(e.kcal - true_tdee) < 0.65 * abs(2600 - true_tdee) + 60


def test_learned_tdee_waits_for_enough_data_and_ignores_empty_days():
    ws, food = simulate(2200, 2700)
    assert not body.learned_tdee(ws[-5:], food, 2600, 1800, DAY).ready
    sparse = {d: (k if i < 12 else 150) for i, (d, k) in enumerate(food.items())}  # one snack logged is not a full day
    e = body.learned_tdee(ws, sparse, 2600, 1800, DAY)
    assert not e.ready and "food days" in e.message


def test_learned_tdee_refuses_implausible_or_noisy_data():
    ws, food = simulate(2200, 2700)
    half_logged = {d: 900 for d in food}
    assert "don't add up" in body.learned_tdee(ws, half_logged, 2600, 1800, DAY).message
    wild = [(d, kg + (3 if i % 2 else -3)) for i, (d, kg) in enumerate(ws)]
    assert body.learned_tdee(wild, food, 2600, 1800, DAY) == body.Expenditure(2600, False, body.learned_tdee(wild, food, 2600, 1800, DAY).message)


def test_deficit_is_capped_unless_fast_and_weekly_steps_are_small():
    assert 2700 - body.make_targets(P, 110, DAY, 2700, "formula").kcal == 500
    assert 2700 - body.make_targets(P.model_copy(update={"pace": "fast"}), 110, DAY, 2700, "formula").kcal > 700
    assert body.make_targets(P, 80, DAY, 3400, "adaptive", previous=2200).kcal == 2400


def test_health_conditions_override_the_goal():
    cut = lambda **kw: body.make_targets(P.model_copy(update=kw), 80, DAY, 2700, "formula")  # noqa: E731
    assert cut().kcal < 2400
    assert cut(conditions="History of an eating disorder").kcal == 2700
    assert cut(birth_date="2012-01-01").kcal == 2700
    assert cut(conditions="CKD stage 3").protein_g <= 70
    assert cut(conditions="kidney stones in 2019").protein_g > 150
