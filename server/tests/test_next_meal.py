import re
import uuid
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from raven import app as app_module
from raven import db, next_meal, store
from raven.knowledge import Knowledge
from raven.models import FoodItem, MealIn, Profile, Targets
from raven.next_meal import ALLERGENS, OZ, plan, rules

D = "2026-06-30"
REAL = Knowledge(Path(__file__).resolve().parents[2] / "knowledge", Path("/nonexistent/index.db"))  # structured tables only
DIETS = ["No specific diet", "High protein", "Mediterranean", "Keto / low carb", "Intermittent fasting", "Vegetarian", "Vegan", "Paleo"]
SLOT_HOURS = {"breakfast": 8, "lunch": 12, "snack": 16, "dinner": 19}


@pytest.fixture
def conn(tmp_path):
    db.migrate(tmp_path / "t.db")
    c = db.connect(tmp_path / "t.db")
    store.save_targets(c, Targets(date=D, kcal=2400, protein_g=160, carbs_g=250, fat_g=80, fiber_g=32))
    yield c
    c.close()


def log(c, slot, title, kcal, protein, day=D, fiber=3.0, items=None, food_id=None):
    items = items or [FoodItem(name=title, food_id=food_id, grams=300, kcal=kcal, protein_g=protein, carbs_g=kcal * 0.1, fat_g=kcal * 0.03, fiber_g=fiber)]
    return store.save_meal(c, str(uuid.uuid4()), MealIn(date=day, slot=slot, title=title, source="text", items=items))


def profile(c, **kw):
    store.save_profile(c, Profile(**kw))


def macros_ok(idea):
    """Curated numbers come from the food table, item by item, and add up."""
    for i in idea.items:
        f = REAL.foods[i.food_id]
        assert all(getattr(i, k) == round(f[k] * i.grams / 100, 1) for k in store.MACROS), (idea.title, i)
    assert all(abs(getattr(idea, k) - sum(getattr(i, k) for i in idea.items)) < 0.11 for k in store.MACROS)


def amount(text: str) -> float:
    if m := re.match(r"(\d+) (\d+)/(\d+)", text):
        return int(m[1]) + int(m[2]) / int(m[3])
    if m := re.match(r"(\d+)/(\d+)", text):
        return int(m[1]) / int(m[2])
    return float(m[1]) if (m := re.match(r"(\d+(?:\.\d+)?)", text)) else 1


def portions_match(idea, units):
    """Each part of `portions` is the item at the same place, and says its grams."""
    parts = idea.portions.split(", ")
    assert len(parts) == len(idea.items)
    for said, i in zip(parts, idea.items):
        n = amount(said)
        if " oz " in f" {said} ":
            assert units == "us" and abs(n * OZ - i.grams) <= 0.02 * i.grams + 0.2, said
        elif re.match(r"^\d+ g ", said):
            assert abs(n - i.grams) < 0.6, said
        else:
            assert units == "us" or not re.search(r"\b(?:cups?|oz)\b", said), said
            f = REAL.foods[i.food_id]
            each = [p["grams"] / amount(p["label"]) for p in f["portions"]]
            if re.search(r"\bcups?\b", said) and not any(re.search(r"\bcup\b", p["label"]) for p in f["portions"]):
                each = [p["grams"] * 16 / amount(p["label"]) for p in f["portions"] if "tbsp" in p["label"]]  # 8 tbsp said as 1/2 cup
            assert any(abs(n * e - i.grams) < 0.6 for e in each), (said, i.grams)


# --- slot and aim -----------------------------------------------------------------------------------------------
def test_slot_from_the_clock_and_what_is_logged():
    s = next_meal._slot
    assert [s(h, set(), False) for h in (1, 3, 8, 12, 16, 19, 22)] == ["breakfast", "breakfast", "breakfast", "lunch", "snack", "dinner", "late"]
    assert s(12, {"lunch"}, False) == "dinner" and s(9, {"breakfast"}, False) == "lunch" and s(16, {"snack"}, False) == "dinner"
    assert s(19, {"dinner"}, False) == "late" and s(8, set(), True) == "lunch"


def test_drinks_and_supplements_are_not_a_meal(conn):
    log(conn, "lunch", "6 Michelob Ultras + Monaco watermelon", 700, 3)
    log(conn, "breakfast", "Daily supplement stack", 20, 0)
    log(conn, "lunch", "Latte", 190, 10, food_id="coffee-latte")
    assert plan(conn, REAL, D, 12).title == "Lunch"
    log(conn, "lunch", "Chicken and rice", 650, 45)
    assert plan(conn, REAL, D, 12).title == "Dinner"


def test_nothing_logged_splits_the_whole_day(conn):
    n = plan(conn, REAL, D, 8)
    assert (n.slot, n.kcal, n.protein_g) == ("breakfast", 600, 40)
    assert n.note.startswith("Nothing logged yet today,") and "breakfast, lunch, a snack and dinner" in n.note
    assert plan(conn, REAL, D, 2).slot == "breakfast"  # after midnight the day is only starting


def test_what_is_left_is_split_over_the_meals_to_come(conn):
    log(conn, "breakfast", "Eggs and toast", 600, 40)
    n = plan(conn, REAL, D, 12)
    assert (n.title, n.kcal, n.protein_g) == ("Lunch", 720, 50)  # 30 of the 75 parts still to come: lunch, snack, dinner
    assert "1,800 kcal and 120 g protein left today for lunch, a snack and dinner." in n.note
    log(conn, "lunch", "Turkey sandwich", 700, 40)
    n = plan(conn, REAL, D, 18)
    assert (n.title, n.kcal, n.protein_g) == ("Dinner", 960, 60)
    late = plan(conn, REAL, D, 22)
    assert late.title == "Evening snack" and late.slot == "snack" and late.kcal <= 300 and late.protein_g <= 30 and "light" in late.note


def test_protein_is_capped_at_60_g_a_meal(conn):
    store.save_targets(conn, Targets(date=D, kcal=3000, protein_g=260, carbs_g=300, fat_g=90, fiber_g=35))
    log(conn, "breakfast", "Bagel", 400, 12)
    n = plan(conn, REAL, D, 19)
    assert n.protein_g == 60 and "60 g" in n.note
    assert all(i.protein_g <= 80 for i in n.ideas)


def test_low_fiber_is_named_and_favored(conn):
    log(conn, "breakfast", "Eggs", 500, 35, fiber=0)
    log(conn, "lunch", "Chicken", 600, 50, fiber=0)
    n = plan(conn, REAL, D, 18)
    assert "Fiber is low" in n.note and n.ideas
    assert max(i.fiber_g for i in n.ideas[:3]) >= 8 and any("fiber" in i.why for i in n.ideas)


def test_set_for_today_and_over_is_neutral(conn):
    log(conn, "lunch", "Big day", 2380, 155)
    n = plan(conn, REAL, D, 20)
    assert (n.title, n.kcal, n.protein_g, n.ideas) == ("You're set for today", 0, 0, [])
    log(conn, "dinner", "Pizza night", 900, 30)
    n = plan(conn, REAL, D, 22)
    assert n.title == "You're set for today" and n.ideas == []
    assert not re.search(r"make up|too much|bad|guilt|over ", n.note.lower())


def test_calories_used_up_but_protein_short_gets_small_lean_ideas(conn):
    log(conn, "lunch", "Pasta", 2350, 110)
    n = plan(conn, REAL, D, 20)
    assert n.title == "Dinner" and n.protein_g == 40 and n.kcal <= 250 and "lean" in n.note
    assert len(n.ideas) >= 2 and all(i.protein_g * 4 >= 0.4 * i.kcal for i in n.ideas)
    assert not re.search(r"make up|too much|guilt", n.note.lower())


def test_no_targets_no_card(tmp_path):
    db.migrate(tmp_path / "x.db")
    assert plan(db.connect(tmp_path / "x.db"), REAL, D, 12) is None


def test_today_has_the_card_and_survives_a_past_day_and_no_idea_file(monkeypatch):
    with TestClient(app_module.app, headers={"Authorization": "Bearer test-token"}) as client:
        c = db.connect(app_module.cfg.db_path)
        for (t,) in c.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").fetchall():
            c.execute(f"DELETE FROM {t}")
        c.commit()
        assert client.get("/api/today", params={"date": D, "hour": 12}).json()["next_meal"] is None
        client.put(f"/api/weights/{D}", json={"kg": 80})
        day = client.get("/api/today", params={"date": D, "hour": 12}).json()
        assert day["next_meal"]["title"] == "Lunch" and day["next_meal"]["ideas"] == []  # the test knowledge has no meal_ideas.json
        assert [r["kind"] for r in day["recommendations"]] == ["workout", "food"]  # the old ones are untouched
        assert client.get("/api/today", params={"date": "2026-06-20", "hour": 23}).status_code == 200


# --- ideas --------------------------------------------------------------------------------------------------------
def test_idea_numbers_come_from_the_food_table_and_portions_match(conn):
    for units in ("us", "metric"):
        profile(conn, units=units)
        for h in (8, 12, 16, 19, 22):
            for i in plan(conn, REAL, D, h).ideas:
                macros_ok(i)
                portions_match(i, units)
                assert i.source == "idea" and len(i.why) < 60


def test_units(conn):
    profile(conn, units="us")
    us = plan(conn, REAL, D, 19).ideas
    profile(conn, units="metric")
    metric = plan(conn, REAL, D, 19).ideas
    assert any(" oz " in i.portions for i in us) and any("cup" in i.portions for i in us)
    assert not any(re.search(r"\b(?:oz|cups?)\b", i.portions) for i in metric) and any(re.search(r"\d+ g ", i.portions) for i in metric)


def test_every_diet_gets_ideas_for_every_slot(conn):
    meat = re.compile(r"chicken|beef|steak|pork|bacon|turkey|salmon|tuna|shrimp|burger|egg mcmuffin")
    for diet in DIETS:
        profile(conn, diet_style=diet)
        for slot, h in SLOT_HOURS.items():
            n = plan(conn, REAL, D, h)
            assert len(n.ideas) >= 2, (diet, slot)
            for i in n.ideas:
                names = " ".join(x.name.lower() for x in i.items)
                if diet in ("Vegan", "Vegetarian"):
                    assert not meat.search(names), (diet, i.title)
                if diet == "Vegan":
                    assert not (ALLERGENS["dairy"].hit(names) or ALLERGENS["egg"].hit(names)), i.title
                if diet == "Keto / low carb":
                    assert (i.carbs_g - i.fiber_g) * 4 <= 0.15 * i.kcal or i.carbs_g - i.fiber_g <= 8, i.title
                if diet == "Paleo":
                    assert not any(REAL.foods[x.food_id]["group"] in ("grain", "legume", "dairy") for x in i.items), i.title
            fams = [next_meal._family(max(i.items, key=lambda x: x.protein_g).food_id, "") for i in n.ideas]
            assert max(map(fams.count, fams)) <= 2  # not six chicken dishes


def test_diet_note_after_the_choice(conn):
    profile(conn, diet_style="Paleo. No pork, eat late")
    ideas = plan(conn, REAL, D, 8).ideas
    assert ideas and not any("bacon" in i.portions for i in ideas)
    profile(conn, diet_style="pescatarian, dairy free")
    for h in (8, 12, 19):
        for i in plan(conn, REAL, D, h).ideas:
            text = " ".join(x.name.lower() for x in i.items)
            assert not re.search(r"chicken|beef|pork|turkey|steak", text) and not ALLERGENS["dairy"].hit(text), i.title


def test_curated_tags_cover_what_the_names_say():
    for idea in REAL.meal_ideas:
        text = " ".join([idea["title"], *(i["say"] for i in idea["items"]), *(next_meal._food_text(REAL.foods[i["food"]]) for i in idea["items"])])
        assert {g for g, a in ALLERGENS.items() if a.hit(text)} <= set(idea["contains"]), idea["id"]


@pytest.mark.parametrize("said, groups, unknown", [
    ("none", set(), False), ("No", set(), False), ("n/a", set(), False), ("No known allergies.", set(), False), ("", set(), False),
    ("I'm allergic to peanuts", {"peanut"}, False), ("tree nuts!!", {"tree_nut"}, False), ("nuts", {"peanut", "tree_nut"}, False),
    ("lactose intolerant", {"dairy"}, False), ("Celiac disease", {"gluten"}, False), ("shellfish (shrimp)", {"shellfish"}, False),
    ("no allergies except sesame", {"sesame"}, False), ("seafood", {"fish", "shellfish"}, False), ("cashews", {"tree_nut"}, False),
    ("Eggs and soy", {"egg", "soy"}, False), ("kiwi", set(), True), ("strawberries give me hives", set(), True), ("red dye 40", set(), True),
])
def test_allergy_wording(said, groups, unknown):
    r = rules("No specific diet", said, "", REAL.foods)
    assert (r.groups, r.unknown) == (groups, unknown)


def test_allergies_leave_out_their_foods_and_any_dish_that_could_hide_them(conn):
    for said, group in (("dairy", "dairy"), ("I have a peanut allergy", "peanut"), ("eggs", "egg"), ("gluten", "gluten"), ("shellfish", "shellfish")):
        profile(conn, allergies=said)
        for h in (8, 12, 16, 19):
            for i in plan(conn, REAL, D, h).ideas:
                text = " ".join([i.title, i.portions, *(x.name for x in i.items)])
                assert not ALLERGENS[group].hit(text), (said, i.title)
                assert not any(REAL.foods[x.food_id]["group"] in ("restaurant", "mixed") for x in i.items), (said, i.title)
    profile(conn, allergies="strawberries give me hives")
    ideas = [i for h in (8, 12, 16, 19) for i in plan(conn, REAL, D, h).ideas]
    assert ideas and not any("strawberr" in i.portions.lower() for i in ideas)
    assert not any(REAL.foods[x.food_id]["group"] in ("restaurant", "mixed", "sauce", "snack") for i in ideas for x in i.items)  # can't tell what's in them
    assert not any("safe" in (i.why + i.title).lower() for i in ideas)


def test_dislikes(conn):
    profile(conn, dislikes="mushrooms, olives and salmon")
    ideas = [i for h in (12, 19) for i in plan(conn, REAL, D, h).ideas]
    text = " ".join(i.portions for i in ideas).lower()
    assert ideas and "salmon" not in text and not re.search(r"\bolives?\b(?! oil)", text)
    assert "olive oil" in text  # an olive hater still gets food cooked in olive oil


# --- yours --------------------------------------------------------------------------------------------------------
def history(c):
    log(c, "dinner", "6 Michelob Ultras + Monaco watermelon", 700, 3, day="2026-06-20")
    log(c, "breakfast", "Daily supplement stack", 20, 0, day="2026-06-20")
    log(c, "dinner", "Steakhouse ribeye dinner with fries", 1700, 90, day="2026-06-21")
    log(c, "dinner", "Iced latte", 300, 15, day="2026-06-22", food_id="coffee-latte")
    log(c, "dinner", "Chicken, rice and beans", 720, 55, day="2026-06-23")
    log(c, "dinner", "Chicken, rice and beans", 720, 55, day="2026-06-25")
    log(c, "lunch", "Salmon poke bowl", 650, 40, day="2026-06-26")
    log(c, "dinner", "Tofu curry", 700, 30, day="2026-06-27")


def test_yours_are_meals_that_fit(conn):
    history(conn)
    log(conn, "breakfast", "Eggs and toast", 600, 40)
    log(conn, "lunch", "Salmon poke bowl", 650, 40)
    n = plan(conn, REAL, D, 19)
    yours = {i.title: i for i in n.ideas if i.source == "yours"}
    assert set(yours) == {"Chicken, rice and beans"}  # not drinks, supplements, the 1,700 kcal steak, what's eaten today, or too little protein
    y = yours["Chicken, rice and beans"]
    assert y.why == "You've had this 2 times" and y.items[0].grams == 300 and y.kcal == 720
    assert y.portions == "10 1/2 oz"
    assert len(n.ideas) <= 6 and sum(i.source == "yours" for i in n.ideas) <= 3


def test_yours_respect_diet_and_allergies(conn):
    history(conn)
    profile(conn, diet_style="Vegetarian")
    assert not any(i.source == "yours" and "Chicken" in i.title for i in plan(conn, REAL, D, 19).ideas)
    profile(conn, allergies="soy")  # meals logged without table foods can't be checked, so they're left out
    assert not any(i.source == "yours" for i in plan(conn, REAL, D, 19).ideas)
    profile(conn, dislikes="beans")
    assert not any(i.title == "Chicken, rice and beans" for i in plan(conn, REAL, D, 19).ideas)


def test_yours_from_table_foods_pass_an_allergy_they_cannot_hold(conn):
    items = [FoodItem(name="Chicken breast", food_id="chicken-breast-roasted", grams=170, kcal=280, protein_g=52.7, carbs_g=0, fat_g=6.1),
             FoodItem(name="Rice", food_id="rice-white-cooked", grams=316, kcal=408, protein_g=8.5, carbs_g=88.5, fat_g=0.9, fiber_g=1.3)]
    log(conn, "dinner", "Chicken and rice", 0, 0, day="2026-06-25", items=items)
    profile(conn, allergies="peanuts")
    y = [i for i in plan(conn, REAL, D, 19).ideas if i.source == "yours"]
    assert [i.title for i in y] == ["Chicken and rice"] and y[0].portions == "6 oz chicken breast, 2 cups rice"
    profile(conn, allergies="kiwi")  # unclear: still fine, nothing here is a dish
    assert any(i.source == "yours" for i in plan(conn, REAL, D, 19).ideas)


# --- allergies fail closed ------------------------------------------------------------------------------------------
def ideas_all_day(c, **kw):
    profile(c, **kw)
    return [i for h in (8, 12, 16, 19, 22) for i in plan(c, REAL, D, h).ideas]


def food_words(ideas):
    return " ".join(" ".join([i.title, i.portions, *(next_meal._food_text(REAL.foods.get(x.food_id)) for x in i.items)]) for i in ideas).lower()


@pytest.mark.parametrize("said", ["penuts", "peauts", "diary", "shelfish", "severe allergy", "anaphylactic", "food allergy!!!!x", "eggs dary", "eggs peantus", "peanuts fihs", "eggs xxxxx", "tona", "carb", "cold", "but", "s", "eggs shelfish", "everything", "stuff"])
def test_an_allergy_that_cannot_be_read_gets_no_ideas_and_says_so(conn, said):
    profile(conn, allergies=said)
    n = plan(conn, REAL, D, 19)
    assert n.ideas == [] and n.kcal > 0 and "can't read" in n.note and "Settings" in n.note


@pytest.mark.parametrize("said, never", [
    ("shell fish", "shrimp"), ("sea food", "shrimp|salmon|tuna"), ("finfish", "salmon|tuna"), ("treenuts", "almond|walnut"), ("pb", "peanut"), ("gf", "bread|pasta|oat"),
    ("soyabean", "edamame|tofu|soy"), ("berries", "berry|berries"), ("yogurt", "yogurt|cheese|whey"), ("calamari", "shrimp"), ("tofu", "edamame|soy"),
    ("salmon", "salmon|tuna"), ("not allergic to anything except strawberries", "strawberr"), ("I have no allergies except maybe strawberries", "strawberr"),
    ("no allergies, only strawberries", "strawberr"), ("peanuts strawberries", "strawberr|peanut"), ("peanuts: strawberries", "strawberr"),
    ("eggs - sweet potatoes", "egg|sweet potato"), ("bell peppers", "pepper"), ("sunflower seeds", "sunflower"), ("hot dogs", "hot dog"), ("nightshades", "tomato|pepper|potato(?!es with)|salsa|pico"), ("pork", "mcmuffin|bacon|pork"),
])
def test_odd_allergy_wording_still_leaves_the_food_out(conn, said, never):
    ideas = [i for i in ideas_all_day(conn, allergies=said)]
    text = re.sub(r"sweet potato(?:es)?", "", food_words(ideas)) if said == "nightshades" else food_words(ideas)
    assert ideas and not re.search(rf"\b(?:{never})", text)


def test_things_that_are_not_food_allergies_change_nothing(conn):
    everything = [i.title for i in ideas_all_day(conn)]
    for said in ("penicillin, pollen", "dogs", "I don't have any allergies", "No food or drug allergies", "Not applicable", "None at all", "N/A", "no", "-", "No known allergies", "nothing"):
        assert [i.title for i in ideas_all_day(conn, allergies=said)] == everything, said


def test_allergies_are_found_wherever_they_are_written(conn):
    for kw, never in ((dict(diet_style="No specific diet. Allergic to peanuts, shellfish"), "shrimp|peanut"), (dict(diet_style="Allergic to dairy, eggs, and soy"), "egg|yogurt|edamame"),
                      (dict(diet_style="High protein and allergic to peanuts"), "peanut"), (dict(diet_style="Low carb and allergic to dairy"), "yogurt|cheese"), (dict(diet_style="No specific diet. I cannot eat peanuts"), "peanut"),
                      (dict(diet_style="No allergies, except peanuts"), "peanut"), (dict(diet_style="I don't eat pork, beef, or shellfish"), "bacon|pork|beef|steak|shrimp"),
                      (dict(dislikes="celiac"), "bread|toast|oat|mcmuffin|pasta"), (dict(dislikes="olives, allergic to shrimp"), "shrimp")):
        ideas = ideas_all_day(conn, **kw)
        assert ideas and not re.search(rf"\b(?:{never})", food_words(ideas)), kw
    assert ideas_all_day(conn, dislikes="allergic to penuts") == []
    assert ideas_all_day(conn, dislikes="olives, s")


def test_avocado_allergy_keeps_bread_and_logged_meals_that_do_not_mention_it(conn):
    log(conn, "dinner", "Chicken burrito bowl", 800, 60, day="2026-06-25")
    log(conn, "dinner", "Steak bowl with guac", 800, 60, day="2026-06-26")
    ideas = ideas_all_day(conn, allergies="Avocado")
    titles = {i.title for i in ideas}
    assert "Chicken burrito bowl" in titles and "Steak bowl with guac" not in titles
    assert not re.search("avocado|guac", food_words(ideas)) and re.search("toast|oats", food_words(ideas))
    assert not any(REAL.foods[x.food_id]["group"] in ("restaurant", "mixed") for i in ideas if i.source == "idea" for x in i.items)


def test_diet_note_wording(conn):
    for note, never in (("I don't eat pork", "pork|bacon|mcmuffin"), ("I avoid dairy", "yogurt|cheese|whey"), ("soy free", "tofu|edamame|soy"), ("nut-free", "peanut|almond|walnut"),
                        ("Halal", "bacon|mcmuffin"), ("allergic to shrimp", "shrimp")):
        ideas = ideas_all_day(conn, diet_style=f"No specific diet. {note}")
        assert ideas and not re.search(rf"\b(?:{never})", food_words(ideas)), note
    assert re.search("chicken|turkey", food_words(ideas_all_day(conn, diet_style="High protein. No red meat")))
    assert not any("cheeseburger" in i.title or "Swiss" in i.title for i in ideas_all_day(conn, diet_style="Kosher"))
    assert rules("No specific diet", "", "", REAL.foods).disliked == set()


def test_a_dislike_is_only_that_food(conn):
    assert re.search("greek yogurt", food_words(ideas_all_day(conn, dislikes="cottage cheese")))
    assert "walnut" not in food_words(ideas_all_day(conn, dislikes="walnuts"))
    r = rules("", "", "walnuts", REAL.foods)
    assert (r.groups, r.disliked) == (set(), {"walnut"})


def test_a_meal_with_a_drink_still_counts_as_the_meal(conn):
    for title in ("Chicken bowl and seltzer", "Chicken marsala with red wine sauce", "Steak and a glass of wine"):
        log(conn, "lunch", title, 600, 45, day="2026-06-10")
        conn.execute("UPDATE meals SET date = ? WHERE title = ?", (D, title))
        assert plan(conn, REAL, D, 12).title == "Dinner", title
        conn.execute("DELETE FROM meals")
    log(conn, "breakfast", "Old fashioned oats with berries", 350, 9)
    assert plan(conn, REAL, D, 8).title == "Lunch"
    log(conn, "lunch", "3 Miller Lites + Corona", 450, 4)
    assert plan(conn, REAL, D, 12).title == "Lunch"


def test_logged_portions_read_well_and_the_future_stays_out(conn):
    items = [FoodItem(name="Hard-boiled eggs", food_id="egg-hard-boiled", grams=100, kcal=155, protein_g=12.6, carbs_g=1, fat_g=10),
             FoodItem(name="Greek yogurt", food_id="yogurt-greek-nonfat", grams=170, kcal=600, protein_g=45, carbs_g=6, fat_g=1),
             FoodItem(name="Salt", grams=0, kcal=0, protein_g=0, carbs_g=0, fat_g=0)]
    log(conn, "dinner", "Eggs and yogurt", 0, 0, day="2026-06-20", items=items)
    log(conn, "dinner", " eggs and yogurt ", 0, 0, day="2026-06-21", items=items)
    log(conn, "dinner", "Future steak", 800, 60, day="2026-07-05")
    yours = [i for i in plan(conn, REAL, D, 19).ideas if i.source == "yours"]
    assert [i.portions for i in yours] == ["2 hard-boiled eggs, 1 container Greek yogurt"]


def test_wording_fits_the_hour(conn):
    for s in ("breakfast", "lunch", "dinner"):
        log(conn, s, f"{s} plate", 450, 35)
    early, late = plan(conn, REAL, D, 14), plan(conn, REAL, D, 22)
    assert early.title == "Snack" and "late" not in early.note and "late" in late.note


def test_odd_portion_labels_fall_back_to_weight():
    say = lambda fid, g, units="us": next_meal._logged_say(FoodItem(name=fid, food_id=fid, grams=g, kcal=1, protein_g=0, carbs_g=0, fat_g=0), REAL.foods[fid], units)  # noqa: E731
    assert say("cranberries-dried", 20).startswith("1/2 oz") and say("tofu-firm", 81).startswith("3 oz")
    assert "12 " not in say("asparagus-cooked", 180) and say("peanut-butter", 128, "metric").startswith("130 g")


def test_a_long_logged_meal_is_shortened(conn):
    items = [FoodItem(name=n, grams=100, kcal=160, protein_g=12, carbs_g=10, fat_g=5) for n in ("Chicken", "Rice", "Beans", "Corn", "Cheese", "Salsa")]
    log(conn, "dinner", "Bowl", 0, 0, day="2026-06-20", items=items)
    y = next(i for i in plan(conn, REAL, D, 19).ideas if i.source == "yours")
    assert y.portions == "3 1/2 oz chicken, 3 1/2 oz rice, 3 1/2 oz beans and 3 more" and len(y.items) == 6


# --- from the review before merging -------------------------------------------------------------------------------
@pytest.mark.parametrize("said, groups", [
    ("soy, milk", {"soy", "dairy"}), ("Soy/milk", {"soy", "dairy"}), ("wheat, soy, milk", {"gluten", "soy", "dairy"}), ("Shellfish; soy; milk", {"shellfish", "soy", "dairy"}),
    ("almond, milk", {"tree_nut", "dairy"}), ("soy\nmilk", {"soy", "dairy"}), ("soy milk eggs", {"soy", "dairy", "egg"}), ("peanut, butter", {"peanut", "dairy"}),
    ("oyster, mushroom", {"shellfish"}), ("gluten free, shellfish", {"gluten", "shellfish"}), ("dairy free, gluten free", {"dairy", "gluten"}), ("gluten free", {"gluten"}),
    ("soy milk", {"soy"}), ("allergic to almond milk", {"tree_nut"}), ("peanut butter", {"peanut"}), ("oyster mushrooms", set()), ("peanut butter and almond milk", {"peanut", "tree_nut"}),
])
def test_each_item_of_an_allergy_list_counts(said, groups):
    r = rules("No specific diet", said, "", REAL.foods)
    assert (r.groups, r.allergic, r.unread) == (groups, groups, "")


def test_a_list_of_allergies_leaves_all_of_them_out(conn):
    for said, never in (("soy, milk", "yogurt|cheese|feta|milk|tofu|edamame"), ("gluten free, shellfish", "toast|bread|oat|pita|sandwich|shrimp"), ("oyster, mushroom", "shrimp|mushroom")):
        ideas = ideas_all_day(conn, allergies=said)
        assert ideas and not re.search(rf"\b(?:{never})", food_words(ideas)), said


def test_conditions_are_read_for_allergies_but_never_stop_the_ideas(conn):
    for said, never in (("celiac disease", "toast|bread|oat|mcmuffin|pasta|granola"), ("Type 2 diabetes, lactose intolerance", "yogurt|cheese|milk"),
                        ("Asthma. Allergies: peanuts, shellfish", "peanut|shrimp")):
        ideas = ideas_all_day(conn, conditions=said)
        assert ideas and not re.search(rf"\b(?:{never})", food_words(ideas)), said
    everything = [i.title for i in ideas_all_day(conn)]
    for said in ("allergic rhinitis", "asthma, seasonal allergies", "high blood pressure", "IBS", "celiac ruled out? no: fatty liver", "no known allergies"):
        r = rules("", "", "", REAL.foods, said)
        assert r.unread == "", said
    for said in ("allergic rhinitis", "asthma, seasonal allergies", "high blood pressure", "no known allergies", "hypothyroid, fatty liver"):
        assert [i.title for i in ideas_all_day(conn, conditions=said)] == everything, said


def test_gluten_free_as_a_diet_is_as_strict_as_an_allergy(conn):
    items = lambda fid: [FoodItem(name=REAL.foods[fid]["name"], food_id=fid, grams=400, kcal=720, protein_g=55, carbs_g=60, fat_g=25)]  # noqa: E731
    for n, fid in enumerate(("lasagna-meat", "mac-and-cheese", "cornbread", "cheesecake", "half-and-half", "chicken-breast-roasted")):
        log(conn, "dinner", f"Dinner {fid}", 0, 0, day="2026-06-2%d" % n, items=items(fid))
    for note, ok in (("Gluten free", {"half-and-half", "chicken-breast-roasted"}), ("dairy free", {"chicken-breast-roasted"}), ("No specific diet. Gluten-free", {"half-and-half", "chicken-breast-roasted"})):
        profile(conn, diet_style=note)
        assert {i.title for i in plan(conn, REAL, D, 19).ideas if i.source == "yours"} == {f"Dinner {x}" for x in ok}, note
    assert ALLERGENS["gluten"].hit("Lasagna with meat") and ALLERGENS["gluten"].hit("Cinnamon roll") and ALLERGENS["dairy"].hit("Half and half")
    assert not ALLERGENS["gluten"].hit("Bunless cheeseburger with salad")


def test_the_note_names_the_field_it_could_not_read(conn):
    for kw, where, word in ((dict(allergies="penuts"), "allergies", "penuts"), (dict(diet_style="I'm celiac so no bread"), "diet", "so"),
                            (dict(dislikes="olives, allergic to penuts"), "dislikes", "penuts")):
        profile(conn, **kw)
        n = plan(conn, REAL, D, 19)
        assert n.ideas == [] and f'can\'t read "{word}" in your {where}.' in n.note, kw
    ideas = ideas_all_day(conn, dislikes="not allergic to anything, just hate olives")
    assert ideas and not re.search(r"\bolives?\b(?! oil)", food_words(ideas))


def test_disliking_an_oil_leaves_out_that_oil(conn):
    assert "olive oil" in " ".join(i.portions for i in ideas_all_day(conn, dislikes="olives"))
    for said in ("olive oil", "oil"):
        ideas = ideas_all_day(conn, dislikes=said)
        assert ideas and "olive oil" not in " ".join(i.portions for i in ideas), said


def test_an_idea_once_logged_is_not_listed_twice_or_again_the_same_day(conn):
    first = next(i for i in plan(conn, REAL, D, 19).ideas if i.source == "idea")
    store.save_meal(conn, str(uuid.uuid4()), MealIn(date="2026-06-29", slot="dinner", title=first.title, source="manual", items=first.items))
    titles = [i.title for i in plan(conn, REAL, D, 19).ideas]
    assert titles.count(first.title) == 1 and len(titles) == len(set(titles))
    yours = next(i for i in plan(conn, REAL, D, 19).ideas if i.title == first.title)
    assert yours.source == "yours" and "," not in re.sub(r", (?=\d)", "; ", yours.portions) and "(" not in yours.portions  # "salmon", not the table's full name
    store.save_meal(conn, str(uuid.uuid4()), MealIn(date=D, slot="lunch", title=first.title, source="manual", items=first.items))
    assert first.title not in [i.title for i in plan(conn, REAL, D, 19).ideas]


def test_table_names_are_said_short_and_plural_on_the_noun():
    say = lambda fid, g: next_meal._logged_say(FoodItem(name=REAL.foods[fid]["name"], food_id=fid, grams=g, kcal=1, protein_g=0, carbs_g=0, fat_g=0), REAL.foods[fid], "us")  # noqa: E731
    assert say("salmon-farmed-cooked", 213).endswith("oz salmon") or "," not in say("salmon-farmed-cooked", 213)
    assert "(" not in say("pasta-whole-grain-cooked", 310) and next_meal._plural("lasagna with meat", 2) == "lasagnas with meat"


def test_a_real_meal_named_after_a_drink_can_come_back(conn):
    for n, title in enumerate(("Penne alla vodka with chicken", "Rum-glazed pork", "Turkey chili")):
        log(conn, "dinner", title, 720, 55, day="2026-06-2%d" % n)
    log(conn, "dinner", "3 Miller Lites + Corona", 720, 8, day="2026-06-24")
    log(conn, "dinner", "Daily supplement stack", 720, 20, day="2026-06-24")
    titles = {i.title for i in plan(conn, REAL, D, 19).ideas if i.source == "yours"}
    assert titles == {"Penne alla vodka with chicken", "Rum-glazed pork", "Turkey chili"}


def test_the_plan_says_which_hour_it_is_for(conn):
    assert plan(conn, REAL, D, 8).hour == 8 and plan(conn, REAL, D, 19).hour == 19
    log(conn, "breakfast", "Everything", 2400, 170)
    assert plan(conn, REAL, D, 13).hour == 13


@pytest.mark.parametrize("sep", [" - ", " – ", " • ", " * ", "\t", "  ", " -", "- ", " | ", " and ", " or ", " + ", " & ", "\n- "])
@pytest.mark.parametrize("a, b, groups", [("soy", "milk", {"soy", "dairy"}), ("almond", "milk", {"tree_nut", "dairy"}), ("peanut", "butter", {"peanut", "dairy"}),
                                          ("oyster", "mushroom", {"shellfish"})])
def test_whatever_separates_two_allergies_they_are_two(sep, a, b, groups):
    r = rules("No specific diet", f"{a}{sep}{b}", "", REAL.foods)
    assert r.unread or groups <= r.allergic, (a, sep, b, r.allergic)


@pytest.mark.parametrize("said, groups, words", [
    ("Allergies:\n- peanuts\n- shellfish", {"peanut", "shellfish"}, set()), ("Food allergies: milk; eggs", {"dairy", "egg"}, set()),
    ("allergic to shellfish, strawberries", {"shellfish"}, {"strawberry"}), ("allergic to strawberries, shellfish", {"shellfish"}, {"strawberry"}),
    ("gluten sensitivity", {"gluten"}, set()), ("dairy sensitivity, asthma", {"dairy"}, set()), ("Asthma. Sensitive stomach. High blood pressure.", set(), set()),
    ("Lactose intolerant. Low iron.", {"dairy"}, set()), ("Asthma\nAllergies: none\nHigh blood sugar", set(), set()),
    ("No known allergies, high blood sugar", set(), set()), ("no dairy allergy but shellfish\nshrimp", {"dairy", "shellfish"}, set()),
])
def test_conditions_carry_a_list_over_lines(said, groups, words):
    r = rules("", "", "", REAL.foods, said)
    assert (r.allergic, r.unread) == (groups, "") and words <= r.words and (words or not r.unknown)


@pytest.mark.parametrize("kw, groups", [
    (dict(dislikes="I'm allergic to peanuts, I don't like olives, and shellfish gives me hives"), {"peanut", "shellfish"}),
    (dict(dislikes="allergic to peanuts, not a fan of olives, tree nuts too"), {"peanut", "tree_nut"}),
    (dict(dislikes="allergic to shellfish, hate olives, milk"), {"shellfish", "dairy"}),
    (dict(diet_style="Gluten and dairy free"), {"gluten", "dairy"}), (dict(diet_style="High protein. dairy & gluten free"), {"gluten", "dairy"}),
    (dict(diet_style="gluten/dairy-free"), {"gluten", "dairy"}), (dict(diet_style="GF"), {"gluten"}), (dict(diet_style="Keto, DF"), {"dairy"}),
    (dict(diet_style="nut free"), {"peanut", "tree_nut"}), (dict(diet_style="tree nut free"), {"tree_nut"}), (dict(diet_style="gluten sensitivity"), {"gluten"}),
    (dict(diet_style="I eat fish, gluten free"), {"gluten"}), (dict(diet_style="High protein, sugar free"), set()),
])
def test_every_allergen_in_a_sentence_is_kept(kw, groups):
    r = rules(kw.get("diet_style", ""), "", kw.get("dislikes", ""), REAL.foods)
    assert r.unread or r.allergic == groups, (kw, r.allergic, r.unread)
    if "olives" in kw.get("dislikes", ""):
        assert "olive" in r.disliked and not any(" " in d for d in r.disliked)


def test_a_plural_before_with_is_left_alone():
    assert next_meal._plural("eggs with toast", 2) == "eggs with toast" and next_meal._plural("pancake with syrup", 2) == "pancakes with syrup"
