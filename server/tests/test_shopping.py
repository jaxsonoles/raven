import json
import math
import uuid

import pytest
from fastapi.testclient import TestClient

from raven import app as app_module
from raven import coach, db, shopping
from raven.brain import BrainError
from raven.models import DraftIngredient, DraftProduct, DraftShoppingMeal, ShoppingDraft

D = "2026-06-30"
AUTH = {"Authorization": "Bearer test-token"}
PREFS = {"budget_cents": 10000, "people": 1, "breakfasts": 7, "lunches": 0, "dinners": 7, "snacks": 0, "preferred": ["Oats", "Chicken rice"]}


@pytest.fixture
def client():
    with TestClient(app_module.app, headers=AUTH) as c:
        conn = db.connect(app_module.cfg.db_path)
        for (t,) in conn.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").fetchall():
            conn.execute(f"DELETE FROM {t}")
        conn.commit()
        conn.close()
        yield c


def fake_brain(monkeypatch, *answers):
    """Shopping drafts in turn; an exception is raised instead. Records each prompt."""
    calls, todo = [], list(answers)

    def ask(conn, cfg, kind, out, system, prompt, images=(), effort=None):
        calls.append({"kind": kind, "system": system, "prompt": prompt})
        a = todo.pop(0)
        if isinstance(a, Exception):
            raise a
        return a.model_copy(deep=True)
    monkeypatch.setattr(coach, "ask", ask)
    return calls


def prod(key, size, unit, price, name=None, aisle="other", container="bag", at_home=False):
    return DraftProduct(key=key, name=name or key.replace("-", " ").capitalize(), aisle=aisle, container=container, size=size, unit=unit, price_usd=price, at_home=at_home)


def dmeal(name, slot, times, ingredients, preferred=None, kcal=500, protein=30):
    return DraftShoppingMeal(name=name, slot=slot, times=times, preferred=preferred, how="Cook it.", kcal=kcal, protein_g=protein,
                             ingredients=[DraftIngredient(product=p, amount=a, unit=u) for p, a, u in ingredients])


PRODUCTS = [prod("oats", 42, "oz", 4.50, aisle="grains", container="canister"), prod("milk", 1, "gal", 3.99, aisle="dairy_eggs", container="jug"),
            prod("chicken-breast", 3, "lb", 11.99, aisle="meat_fish", container="pack"), prod("rice", 2, "lb", 2.49, aisle="grains"),
            prod("broccoli", 12, "oz", 1.99, aisle="frozen"), prod("olive-oil", 16.9, "fl_oz", 4.99, aisle="condiments", container="bottle")]
BREAKFAST = dmeal("Oats with milk", "breakfast", 7, [("oats", 80, "g"), ("milk", 1, "cup")], preferred=1, kcal=400, protein=20)
DINNER = dmeal("Chicken rice", "dinner", 7, [("chicken-breast", 6, "oz"), ("rice", 75, "g"), ("broccoli", 100, "g"), ("olive-oil", 1, "tbsp")], preferred=2, kcal=600, protein=50)


def good(**kw):
    return ShoppingDraft(**{"summary": "Simple week.", "products": PRODUCTS, "meals": [BREAKFAST, DINNER], "notes": [], **kw})


def make(client, prefs=None, lid=None, **kw):
    return client.post("/api/shopping", params={"date": D}, json={"id": lid or str(uuid.uuid4()), "prefs": {**PREFS, **(prefs or {})}}, **kw)


def items(lst):
    return {i["id"]: i for i in lst["items"]}


def put_item(client, lid, iid, **body):
    return client.put(f"/api/shopping/{lid}/items/{iid}", json=body)


# --- arithmetic -------------------------------------------------------------------------------------------
def test_money_rounds_half_up_on_what_the_model_wrote():
    assert [shopping.cents(x) for x in (1.005, 2.675, 0.125, 3.999, 4.0, 0.004)] == [101, 268, 13, 400, 400, 0]
    assert shopping.cents(float("nan")) is None and shopping.cents(float("inf")) is None
    assert shopping.money(123456) == "$1,234.56" and shopping.money(5) == "$0.05"


def test_units_convert_exactly():
    assert shopping.base(1, "lb") == ("g", 453.59237) and shopping.base(16, "oz")[1] == pytest.approx(453.59237, abs=1e-9)
    assert shopping.base(1, "gal")[1] == pytest.approx(4 * shopping.base(1, "qt")[1]) == pytest.approx(16 * shopping.base(1, "cup")[1])
    assert shopping.base(3, "tsp")[1] == pytest.approx(shopping.base(1, "tbsp")[1]) and shopping.base(2, "tbsp")[1] == pytest.approx(shopping.base(1, "fl_oz")[1])
    assert shopping.base(2, "pt")[1] == pytest.approx(shopping.base(1, "qt")[1]) and shopping.base(1.5, "l") == ("ml", 1500)
    assert shopping.base(12, "each") == ("each", 12)


def test_packs_never_buy_an_extra_one_for_float_noise():
    assert 3 * 0.1 != 0.3
    assert shopping.packs_for(3 * shopping.base(0.1, "lb")[1], shopping.base(0.3, "lb")[1]) == 1
    assert shopping.packs_for(3 * 0.1, 0.3) == 1 and shopping.packs_for(0.31, 0.3) == 2 and shopping.packs_for(0.01, 5) == 1
    assert shopping.packs_for(0, 5) == 0


def test_amounts_read_naturally_and_never_round_to_zero():
    show = shopping.show
    assert [show(170, "g", "us"), show(680, "g", "us"), show(0.4, "g", "us")] == ["6 oz", "1.5 lb", "0.014 oz"]
    assert [show(1500, "g", "metric"), show(0.3, "g", "metric"), show(453.6, "g", "metric")] == ["1.5 kg", "0.3 g", "454 g"]
    assert [show(5, "ml", "us"), show(30, "ml", "us"), show(240, "ml", "us"), show(480, "ml", "us"), show(1900, "ml", "us"), show(7600, "ml", "us")] == \
        ["1 tsp", "2 tbsp", "1 cup", "2 cups", "2 qt", "2 gal"]
    assert [show(4000, "ml", "metric"), show(250, "ml", "metric"), show(14, "each", "us"), show(0.5, "each", "metric")] == ["4 L", "250 ml", "14", "0.5"]
    assert all(show(x, "g", u) not in ("0 g", "0 oz") for x in (0.001, 0.01, 0.1) for u in ("us", "metric"))


def test_pack_labels():
    lbl = shopping.pack_label
    assert [lbl(2, "lb", "bag"), lbl(18, "each", "carton"), lbl(1, "each", ""), lbl(6, "each", ""), lbl(1, "each", "head"), lbl(32, "fl_oz", "carton"),
            lbl(1.5, "l", "bottle"), lbl(3, "lb", "")] == ["2 lb bag", "18 ct carton", "each", "pack of 6", "1 head", "32 fl oz carton", "1.5 L bottle", "3 lb"]


# --- allergies ---------------------------------------------------------------------------------------------
@pytest.mark.parametrize("said, hits, misses", [
    ("dairy", ["Milk", "Cheddar cheese", "Greek yogurt", "Butter", "Whey protein"],
     ["Coconut milk", "Almond milk", "Oat milk", "Peanut butter", "Butternut squash", "Dairy-free cheese", "Butter beans", "Chicken breast"]),
    ("gluten", ["Whole wheat bread", "Spaghetti", "Soy sauce", "Flour tortillas"],
     ["Gluten-free bread", "Buckwheat", "Rice noodles", "Corn tortillas", "Rice", "GF pasta"]),
    ("wheat", ["Wheat bread"], ["Buckwheat"]),
    ("eggs", ["Eggs, large", "Mayonnaise"], ["Eggplant", "Egg-free mayo"]),
    ("tree nuts", ["Almonds", "Walnuts", "Almond milk", "Pesto"], ["Nutmeg", "Coconut", "Peanuts", "Butternut squash", "Water chestnuts", "Donuts"]),
    ("peanuts", ["Peanut butter", "Peanuts"], ["Almonds", "Chicken"]),
    ("shellfish", ["Shrimp", "Crab", "Oyster sauce"], ["Oyster mushrooms", "Salmon"]),
    ("fish", ["Salmon fillet", "Canned tuna", "Fish sauce"], ["Shellfish mix", "Chicken"]),
    ("soy", ["Tofu", "Soy sauce", "Edamame"], ["Rice"]),
    ("sesame", ["Sesame oil", "Hummus", "Tahini"], ["Olive oil"]),
    ("strawberries", ["Strawberry jam", "Strawberries"], ["Raspberries"]),
])
def test_allergy_matching_avoids_silly_hits(said, hits, misses):
    a = shopping.allergies(f"Allergic to {said}")
    assert all(any(x.hit(n) for x in a) for n in hits), [n for n in hits if not any(x.hit(n) for x in a)]
    assert not any(x.hit(n) for x in a for n in misses), [n for n in misses if any(x.hit(n) for x in a)]


def test_no_allergies_said_many_ways():
    for none in ("", "none", "None.", "no", "N/A", "n/a", "nothing", "No allergies"):
        assert shopping.allergies(none) == []
    assert {x.said for x in shopping.allergies("nuts")} == {"nuts"} and len(shopping.allergies("nuts")) == 2  # tree nuts and peanuts


# --- checks on a draft --------------------------------------------------------------------------------------
def check(d, prefs=None, budget=10000, allergy="", people=1, **kw):
    p = {**PREFS, **(prefs or {})}
    body = {**shopping.new_body(app_module.ShoppingPrefs(**p)), "budget_cents": budget, "people": people}
    plan, probs = shopping.from_draft(d, body["preferred"])
    body.update(plan)
    probs += shopping.problems(body, shopping.lines(body, {}), shopping.allergies(allergy), **kw)
    return body, [p.text for p in probs], probs


def test_a_good_draft_has_no_problems_and_unused_products_are_dropped_quietly():
    body, texts, _ = check(good(products=[*PRODUCTS, prod("caviar", 1, "oz", 90)]))
    assert texts == [] and "caviar" not in body["products"] and len(body["products"]) == 6


def test_meal_counts_per_slot_must_be_exact():
    _, texts, _ = check(good(meals=[BREAKFAST, DINNER.model_copy(update={"times": 5})]))
    assert texts == ["Dinners: the meals' times add up to 5, but exactly 7 are needed. Change `times` so they add up to 7."]
    _, texts, _ = check(good(), prefs={"dinners": 0})
    assert texts == ["Dinners weren't asked for, so remove these meals: Chicken rice."]
    _, texts, _ = check(good(meals=[BREAKFAST, DINNER.model_copy(update={"times": 0}), DINNER.model_copy(update={"name": "Chicken rice 2", "times": 7})]))
    assert "Meal 'Chicken rice' has times 0. Every meal is eaten at least once; leave it out instead." in texts


def test_every_preferred_meal_is_used_as_far_as_meals_allow():
    _, texts, _ = check(good(meals=[BREAKFAST.model_copy(update={"preferred": None}), DINNER.model_copy(update={"preferred": 9})]))
    assert texts == ["These preferred meals aren't in the plan: 1 (Oats), 2 (Chicken rice). Use each at least once and set `preferred` to its number."]
    # more preferred meals than meals in the week: as many as fit
    one = {"breakfasts": 1, "dinners": 1, "preferred": ["Oats", "Chicken rice", "Tacos"]}
    meals = [BREAKFAST.model_copy(update={"times": 1}), DINNER.model_copy(update={"times": 1})]
    assert check(good(meals=meals), prefs=one)[1] == []
    _, texts, _ = check(good(meals=[meals[0], meals[1].model_copy(update={"preferred": None})]), prefs=one)
    assert texts == ["These preferred meals aren't in the plan: 2 (Chicken rice), 3 (Tacos). Use 1 more of them and set `preferred` to its number."]


def test_broken_products_and_references_are_named():
    bad = [prod("oats", 42, "oz", 4.5), prod("Oats ", 10, "oz", 2.0), prod("milk", 0, "gal", 3.99), prod("chicken-breast", 3, "lb", float("nan")),
           prod("rice", 2, "lb", 2.49, name="Oats"), prod("broccoli", 12, "oz", 1.99), prod("olive-oil", 16.9, "fl_oz", 4.99)]
    meals = [BREAKFAST.model_copy(update={"ingredients": [*BREAKFAST.ingredients, DraftIngredient(product="honey", amount=1, unit="tbsp"),
                                                          DraftIngredient(product="oats", amount=-3, unit="g")]}),
             DINNER, dmeal("Air", "dinner", 0, [])]
    body, texts, probs = check(good(products=bad, meals=meals))
    for t in ["Two products have the key 'oats'. Keys must be unique.", "Product 'milk' has size 0; give how much one pack holds, above 0.",
              "Product 'chicken-breast' has price nan; give the shelf price of one pack, above 0.",
              "Products 'oats' and 'rice' are both called 'Oats'. Use one product for it.",
              "Meal 'Oats with milk' uses product 'honey', which isn't in products. Add it or use an existing key.",
              "Meal 'Oats with milk' has amount -3 of 'oats'. Give the amount for one portion, above 0.",
              "Meal 'Air' has no ingredients."]:
        assert t in texts
    assert shopping.rank(probs)[0]  # broken first
    assert [m["name"] for m in body["meals"]] == ["Oats with milk", "Chicken rice"]  # what's left still works
    assert [i["product"] for i in body["meals"][0]["ingredients"]] == ["oats"]


def test_unit_kinds_and_absurd_portions():
    meals = [BREAKFAST.model_copy(update={"ingredients": [DraftIngredient(product="oats", amount=1, unit="cup"), DraftIngredient(product="milk", amount=2, unit="l")]}), DINNER]
    _, texts, _ = check(good(meals=meals))
    assert texts == ["Meal 'Oats with milk' gives Oats in cup, but the product is sold by weight (oz). Give the amount by weight.",
                     "Meal 'Oats with milk' uses 2 L of Milk in one portion, which is too much. Amounts are for one portion for one person."]


def test_allergies_are_checked_against_products_and_meal_names():
    d = good(products=[*PRODUCTS, prod("peanut-butter", 16, "oz", 2.99, container="jar")],
             meals=[BREAKFAST.model_copy(update={"ingredients": [*BREAKFAST.ingredients, DraftIngredient(product="peanut-butter", amount=32, unit="g")]}),
                    DINNER.model_copy(update={"name": "Satay chicken rice"})])
    _, texts, probs = check(d, allergy="peanuts")
    assert texts == ["'Peanut butter' may contain peanuts, which the user is allergic to. Replace it.",
                     "'Satay chicken rice' may contain peanuts, which the user is allergic to. Replace it."]
    assert shopping.rank(probs)[:2] == (False, True)
    assert check(d, allergy="none")[1] == []


def test_budget_problem_gives_the_real_total_and_the_dearest_items():
    _, texts, _ = check(good(), budget=2000)
    assert texts == ["The list costs $33.93, $13.93 over the $20.00 budget. Most expensive: Chicken breast 1 x $11.99 = $11.99; "
                     "Broccoli 3 x $1.99 = $5.97; Olive oil 1 x $4.99 = $4.99; Oats 1 x $4.50 = $4.50. Choose cheaper foods or share ingredients "
                     "between meals, but keep the portions."]


# --- making a list ------------------------------------------------------------------------------------------
def test_a_list_works_out_every_number_itself(client, monkeypatch):
    assert client.get("/api/shopping").json() == {"prefs": client.get("/api/shopping").json()["prefs"], "list": None}
    assert client.get("/api/shopping").json()["prefs"]["budget_cents"] == 10000  # the defaults
    calls = fake_brain(monkeypatch, good())
    lst = make(client, {"preferred": ["Oats", "Chicken rice"], "store": "Aldi", "have": "salt", "notes": "quick dinners"}).json()
    assert lst["total_cents"] == 450 + 399 + 1199 + 249 + 3 * 199 + 499 == 3393
    it = items(lst)
    assert (it["broccoli"]["need"], it["broccoli"]["pack"], it["broccoli"]["packs"], it["broccoli"]["suggested_packs"]) == ("1.5 lb", "12 oz bag", 3, 3)
    assert (it["chicken-breast"]["need"], it["chicken-breast"]["pack"], it["chicken-breast"]["packs"]) == ("2.6 lb", "3 lb pack", 1)
    assert (it["milk"]["need"], it["milk"]["pack"], it["olive-oil"]["need"], it["olive-oil"]["pack"]) == ("1.8 qt", "1 gal jug", "0.44 cup", "16.9 fl oz bottle")
    assert it["oats"]["meals"] == ["Oats with milk"] and not it["oats"]["price_is_yours"] and lst["estimated"] == 6 and lst["unpriced"] == 0
    assert (lst["kcal_per_day"], lst["protein_per_day"]) == (1000, 70)
    assert lst["meals"][1]["ingredients"] == ["6 oz Chicken breast", "2.6 oz Rice", "3.5 oz Broccoli", "1 tbsp Olive oil"]
    assert [m["preferred"] for m in lst["meals"]] == [True, True] and lst["warnings"] == []
    assert [i["aisle"] for i in lst["items"]] == sorted((i["aisle"] for i in lst["items"]), key=shopping.AISLES.index)
    p = calls[0]["prompt"]
    for want in ("1. Oats\n2. Chicken rice", "STORE: Aldi", "ALREADY AT HOME: salt", "quick dinners", "breakfasts 7, lunches 0, dinners 7, snacks 0", "$100.00 for 1 person"):
        assert want in p
    assert "Never make portions smaller" in calls[0]["system"] and "Safety rules" in calls[0]["system"]
    got = client.get("/api/shopping").json()
    assert got["list"] == lst and got["prefs"]["store"] == "Aldi"


def test_metric_users_see_metric(client, monkeypatch):
    client.put("/api/profile", json=client.get("/api/profile").json() | {"units": "metric"}, params={"date": D})
    fake_brain(monkeypatch, good())
    lst = make(client).json()
    assert items(lst)["broccoli"]["need"] == "700 g" and lst["meals"][1]["ingredients"][0] == "170 g Chicken breast"


def test_a_retried_make_returns_the_same_list(client, monkeypatch):
    calls = fake_brain(monkeypatch, good())
    lid = str(uuid.uuid4())
    first = make(client, lid=lid).json()
    assert make(client, lid=lid).json() == first and len(calls) == 1

    # the first try finishes while the retry is still thinking: the retry returns the first one's list
    lid2 = str(uuid.uuid4())

    def slow(conn, cfg, kind, out, system, prompt, images=(), effort=None):
        fake_brain(monkeypatch, good(summary="First."))
        assert make(client, lid=lid2).status_code == 200
        return good(summary="Second.")
    monkeypatch.setattr(coach, "ask", slow)
    assert make(client, lid=lid2).json()["summary"] == "First."
    conn = db.connect(app_module.cfg.db_path)
    assert conn.execute("SELECT COUNT(*) FROM shopping_lists").fetchone()[0] == 2
    conn.close()


def test_prefs_are_kept_when_the_model_fails(client, monkeypatch):
    fake_brain(monkeypatch, BrainError("The coach took too long to answer. Try again."))
    r = make(client, {"budget_cents": 7500, "preferred": ["Tacos"]})
    assert r.status_code == 503 and r.json()["detail"] == "The coach took too long to answer. Try again."
    got = client.get("/api/shopping").json()
    assert got["list"] is None and (got["prefs"]["budget_cents"], got["prefs"]["preferred"]) == (7500, ["Tacos"])


def test_over_budget_is_repaired(client, monkeypatch):
    cheap = good(products=[p.model_copy(update={"price_usd": 1.0}) for p in PRODUCTS])
    calls = fake_brain(monkeypatch, good(), cheap)
    lst = make(client, {"budget_cents": 2000}).json()
    assert len(calls) == 2 and lst["total_cents"] == 8 * 100 and lst["warnings"] == []
    assert "YOUR LAST DRAFT" in calls[1]["prompt"] and "The list costs $33.93, $13.93 over the $20.00 budget" in calls[1]["prompt"]
    assert '"Chicken breast"' in calls[1]["prompt"].split("YOUR LAST DRAFT")[1]


def test_a_failed_repair_keeps_the_candidate_and_over_budget_is_not_a_warning(client, monkeypatch):
    calls = fake_brain(monkeypatch, good(), BrainError("The coach took too long to answer. Try again."))
    lst = make(client, {"budget_cents": 2000}).json()
    assert len(calls) == 2 and lst["total_cents"] == 3393 > lst["budget_cents"] and lst["warnings"] == []


def test_the_best_candidate_wins(client, monkeypatch):
    short = good(meals=[BREAKFAST, DINNER.model_copy(update={"times": 6})])
    peanut = good(products=[*PRODUCTS[:3], prod("rice", 16, "oz", 1.5, name="Peanut noodles"), *PRODUCTS[4:]])
    broken = good(meals=[BREAKFAST, dmeal("Ghost", "dinner", 7, [("nothing", 1, "g")])])
    client.put("/api/profile", json=client.get("/api/profile").json() | {"allergies": "peanuts"}, params={"date": D})
    calls = fake_brain(monkeypatch, short, peanut, broken)
    lst = make(client).json()
    assert len(calls) == 3 and lst["meals"][1]["times"] == 6
    assert lst["warnings"] == ["You listed peanuts. Check every label: packaged food can contain them.", "Dinners: the plan covers 6 of the 7 you asked for."]


def test_no_repair_once_time_is_up(client, monkeypatch):
    monkeypatch.setattr(coach, "REPAIR_WINDOW_S", -1)
    calls = fake_brain(monkeypatch, good(meals=[BREAKFAST, DINNER.model_copy(update={"times": 6})]))
    assert make(client).status_code == 200 and len(calls) == 1


def test_a_hopeless_plan_says_so_and_saves_nothing(client, monkeypatch):
    hopeless = good(meals=[dmeal("Ghost", "dinner", 7, [("nothing", 1, "g")])])
    calls = fake_brain(monkeypatch, hopeless, hopeless, hopeless)
    r = make(client)
    assert r.status_code == 503 and r.json()["detail"] == "The plan didn't come out right, so no list was made. Try again." and len(calls) == 3
    assert client.get("/api/shopping").json()["list"] is None


def test_a_unit_mismatch_still_buys_a_pack_and_says_so(client, monkeypatch):
    odd = BREAKFAST.model_copy(update={"ingredients": [DraftIngredient(product="oats", amount=1, unit="cup"), DraftIngredient(product="milk", amount=1, unit="cup")]})
    odd2 = DINNER.model_copy(update={"ingredients": [*DINNER.ingredients, DraftIngredient(product="chicken-breast", amount=1, unit="each")]})
    calls = fake_brain(monkeypatch, *[good(meals=[odd, odd2])] * 3)
    lst = make(client).json()
    assert len(calls) == 3 and "sold by weight (oz)" in calls[1]["prompt"]
    oats, chicken = items(lst)["oats"], items(lst)["chicken-breast"]
    assert (oats["packs"], oats["need"]) == (1, "") and "Check how much you need" in oats["note"]
    assert (chicken["need"], chicken["packs"]) == ("2.6 lb", 1) and chicken["note"]  # the part that converts is still counted
    assert "Check how much Oats to buy: an amount in Oats with milk couldn't be converted." in lst["warnings"]


# --- changing it -----------------------------------------------------------------------------------------------
def test_people_and_budget_change_everything_but_a_chosen_pack_count(client, monkeypatch):
    fake_brain(monkeypatch, good())
    lid = make(client).json()["id"]
    put_item(client, lid, "rice", packs=4)
    lst = client.put(f"/api/shopping/{lid}", json={"people": 2, "budget_cents": 5000}).json()
    it = items(lst)
    assert (lst["people"], lst["budget_cents"]) == (2, 5000)
    assert (it["chicken-breast"]["packs"], it["broccoli"]["packs"], it["rice"]["packs"], it["rice"]["suggested_packs"]) == (2, 5, 4, 2)
    assert lst["total_cents"] == 450 + 399 + 2 * 1199 + 4 * 249 + 5 * 199 + 499
    assert (lst["kcal_per_day"], lst["protein_per_day"]) == (1000, 70)  # per person
    lst = put_item(client, lid, "rice", packs=None).json()
    assert items(lst)["rice"]["packs"] == 2
    assert client.put(f"/api/shopping/{lid}", json={"people": None}).json()["people"] == 2  # null keeps it
    assert client.put(f"/api/shopping/{uuid.uuid4()}", json={"people": 3}).status_code == 404


def test_meals_off_and_on_keep_their_items_as_they_were(client, monkeypatch):
    fake_brain(monkeypatch, good())
    lst = make(client).json()
    lid, dinner = lst["id"], lst["meals"][1]["id"]
    put_item(client, lid, "broccoli", checked=True, packs=4, price_cents=250)
    off = client.put(f"/api/shopping/{lid}/meals/{dinner}", json={"times": 0}).json()
    assert set(items(off)) == {"oats", "milk"} and off["total_cents"] == 450 + 399 and off["warnings"] == []
    assert off["meals"][1]["times"] == 0 and off["kcal_per_day"] == 400
    on = client.put(f"/api/shopping/{lid}/meals/{dinner}", json={"times": 7}).json()
    b = items(on)["broccoli"]
    assert (b["checked"], b["packs"], b["price_cents"], b["price_is_yours"]) == (True, 4, 250, True)
    fewer = client.put(f"/api/shopping/{lid}/meals/{dinner}", json={"times": 3}).json()
    assert items(fewer)["chicken-breast"]["need"] == "1.1 lb" and fewer["warnings"] == []
    assert client.put(f"/api/shopping/{lid}/meals/nope", json={"times": 1}).status_code == 404


def test_at_home_is_not_bought(client, monkeypatch):
    fake_brain(monkeypatch, good(products=[*PRODUCTS[:5], PRODUCTS[5].model_copy(update={"at_home": True})]))
    lst = make(client).json()
    assert items(lst)["olive-oil"]["at_home"] and lst["total_cents"] == 3393 - 499 and lst["estimated"] == 5
    lst = put_item(client, lst["id"], "olive-oil", at_home=False).json()
    lst = put_item(client, lst["id"], "milk", at_home=True).json()
    assert lst["total_cents"] == 3393 - 399
    # a planned item's name and aisle come from the plan
    assert items(put_item(client, lst["id"], "milk", name="Soy milk", aisle="drinks").json())["milk"]["name"] == "Milk"


def test_the_users_prices_are_remembered_for_later_lists(client, monkeypatch):
    calls = fake_brain(monkeypatch, good(), good(products=[*PRODUCTS[:2], prod("chicken", 3, "lb", 13.0, name="Chicken breast"), *PRODUCTS[3:]],
                                                 meals=[BREAKFAST, DINNER.model_copy(update={"ingredients": [DraftIngredient(product="chicken", amount=6, unit="oz"),
                                                                                                             *DINNER.ingredients[1:]]})]),
                       good(products=[*PRODUCTS[:2], prod("chicken-breast", 5, "lb", 18.0), *PRODUCTS[3:]]))
    lid = make(client).json()["id"]
    lst = put_item(client, lid, "chicken-breast", price_cents=899).json()
    c = items(lst)["chicken-breast"]
    assert (c["price_cents"], c["price_is_yours"], lst["total_cents"], lst["estimated"]) == (899, True, 3393 - 1199 + 899, 5)
    # a later list: the prompt carries the price, and the same name and pack get it whatever the key
    later = make(client).json()
    assert "Chicken breast, 3 lb pack: $8.99" in calls[1]["prompt"]
    assert items(later)["chicken"]["price_cents"] == 899 and items(later)["chicken"]["price_is_yours"]
    other_pack = make(client).json()
    assert items(other_pack)["chicken-breast"]["price_cents"] == 1800 and not items(other_pack)["chicken-breast"]["price_is_yours"]
    # null goes back to the estimate and forgets it
    lst = put_item(client, lid, "chicken-breast", price_cents=None).json()
    assert items(lst)["chicken-breast"]["price_cents"] == 1199 and not items(lst)["chicken-breast"]["price_is_yours"]
    assert items(client.get("/api/shopping").json()["list"])["chicken-breast"]["price_cents"] == 1800
    conn = db.connect(app_module.cfg.db_path)
    assert conn.execute("SELECT COUNT(*) FROM shopping_prices").fetchone()[0] == 0
    conn.close()


def test_own_items(client, monkeypatch):
    fake_brain(monkeypatch, good())
    lid = make(client).json()["id"]
    own = f"own-{uuid.uuid4()}"
    assert put_item(client, lid, own, checked=True).status_code == 422  # needs a name the first time
    assert put_item(client, lid, own, name="   ").status_code == 422
    lst = put_item(client, lid, own, name="  Paper   towels ").json()
    o = items(lst)[own]
    assert (o["name"], o["aisle"], o["packs"], o["price_cents"], o["own"], o["pack"], o["suggested_packs"]) == ("Paper towels", "other", 1, None, True, "", None)
    assert lst["unpriced"] == 1 and lst["total_cents"] == 3393
    lst = put_item(client, lid, own, price_cents=599, packs=2).json()
    assert put_item(client, lid, own, price_cents=599, packs=2).json() == lst  # safe twice
    assert lst["unpriced"] == 0 and lst["total_cents"] == 3393 + 1198 and items(lst)[own]["price_is_yours"]
    lst = put_item(client, lid, own, packs=None, aisle="snacks", at_home=True).json()
    assert (items(lst)[own]["packs"], items(lst)[own]["aisle"], lst["total_cents"]) == (1, "snacks", 3393)
    assert client.delete(f"/api/shopping/{lid}/items/{own}").status_code == 200
    assert own not in items(client.delete(f"/api/shopping/{lid}/items/{own}").json())  # idempotent
    assert client.delete(f"/api/shopping/{lid}/items/rice").status_code == 422
    assert put_item(client, lid, "caviar", checked=True).status_code == 404
    assert put_item(client, lid, "own-123", name="x").status_code == 422
    assert client.delete(f"/api/shopping/{lid}/items/caviar").status_code == 404
    assert put_item(client, str(uuid.uuid4()), "rice", checked=True).json()["detail"] == "No such shopping list."


def test_revise_merges_what_changed_while_it_was_thinking(client, monkeypatch):
    fake_brain(monkeypatch, good())
    lst = make(client).json()
    lid, own = lst["id"], f"own-{uuid.uuid4()}"
    put_item(client, lid, "milk", checked=True)
    put_item(client, lid, "oats", price_cents=399)
    salmon = good(products=[*PRODUCTS[:2], prod("salmon", 1, "lb", 9.99, aisle="meat_fish"), *PRODUCTS[3:]],
                  meals=[BREAKFAST, DINNER.model_copy(update={"name": "Salmon rice", "ingredients": [DraftIngredient(product="salmon", amount=6, unit="oz"),
                                                                                                    *DINNER.ingredients[1:]]})])
    calls = []

    def slow(conn, cfg, kind, out, system, prompt, images=(), effort=None):
        calls.append(prompt)
        put_item(client, lid, "rice", checked=True, packs=3)
        put_item(client, lid, own, name="Coffee", price_cents=899)
        client.put(f"/api/shopping/{lid}", json={"budget_cents": 9000})
        return salmon.model_copy(deep=True)
    monkeypatch.setattr(coach, "ask", slow)
    edit = str(uuid.uuid4())
    r = client.post(f"/api/shopping/{lid}/revise", json={"edit_id": edit, "text": "salmon instead of chicken"})
    assert r.status_code == 200
    new = r.json()
    it = items(new)
    assert "chicken-breast" not in it and it["salmon"]["packs"] == 3 and new["meals"][1]["name"] == "Salmon rice"
    assert it["milk"]["checked"] and it["oats"]["price_cents"] == 399 and (it["rice"]["checked"], it["rice"]["packs"]) == (True, 3)
    assert it[own]["name"] == "Coffee" and new["budget_cents"] == 9000
    assert "THE USER ASKS: salmon instead of chicken" in calls[0] and '"chicken-breast"' in calls[0]
    assert "$3.99" in calls[0]  # the user's price is what the model sees
    # a retry of the same edit changes nothing and asks nothing
    assert client.post(f"/api/shopping/{lid}/revise", json={"edit_id": edit, "text": "salmon instead of chicken"}).json() == new and len(calls) == 1
    assert client.post(f"/api/shopping/{lid}/revise", json={"edit_id": edit, "text": "   "}).status_code == 422
    assert client.post(f"/api/shopping/{uuid.uuid4()}/revise", json={"edit_id": edit, "text": "x"}).status_code == 404


def test_revise_keeps_meal_counts_unless_asked(client, monkeypatch):
    fake_brain(monkeypatch, good())
    lid = make(client).json()["id"]
    five = good(meals=[BREAKFAST, DINNER.model_copy(update={"times": 5})])
    calls = fake_brain(monkeypatch, five, good())
    lst = client.post(f"/api/shopping/{lid}/revise", json={"edit_id": str(uuid.uuid4()), "text": "cheaper rice"}).json()
    assert len(calls) == 2 and "exactly 7 are needed" in calls[1]["prompt"] and lst["meals"][1]["times"] == 7
    calls = fake_brain(monkeypatch, five)
    lst = client.post(f"/api/shopping/{lid}/revise", json={"edit_id": str(uuid.uuid4()), "text": "only 5 dinners, we eat out on weekends"}).json()
    assert len(calls) == 1 and lst["meals"][1]["times"] == 5 and lst["warnings"] == []


def test_revise_lets_the_user_drop_a_preferred_meal(client, monkeypatch):
    fake_brain(monkeypatch, good())
    lid = make(client).json()["id"]
    eggs = good(products=[*PRODUCTS, prod("eggs", 12, "each", 3.49, container="carton")],
                meals=[dmeal("Eggs", "breakfast", 7, [("eggs", 3, "each")]), DINNER])
    calls = fake_brain(monkeypatch, eggs)
    lst = client.post(f"/api/shopping/{lid}/revise", json={"edit_id": str(uuid.uuid4()), "text": "eggs for breakfast instead of oats"}).json()
    assert len(calls) == 1 and lst["warnings"] == [] and items(lst)["eggs"]["pack"] == "12 ct carton" and items(lst)["eggs"]["packs"] == 2


def test_a_revise_that_finished_meanwhile_is_not_lost(client, monkeypatch):
    fake_brain(monkeypatch, good())
    lid = make(client).json()["id"]

    def slow(conn, cfg, kind, out, system, prompt, images=(), effort=None):
        fake_brain(monkeypatch, good(summary="Other change."))
        assert client.post(f"/api/shopping/{lid}/revise", json={"edit_id": str(uuid.uuid4()), "text": "more broccoli"}).status_code == 200
        return good(summary="Mine.")
    monkeypatch.setattr(coach, "ask", slow)
    r = client.post(f"/api/shopping/{lid}/revise", json={"edit_id": str(uuid.uuid4()), "text": "less rice"})
    assert r.status_code == 409 and "changed by another request" in r.json()["detail"]
    assert client.get("/api/shopping").json()["list"]["summary"] == "Other change."


def test_revise_keeps_meals_the_user_turned_off(client, monkeypatch):
    fake_brain(monkeypatch, good())
    lst = make(client).json()
    lid, dinner = lst["id"], lst["meals"][1]["id"]
    put_item(client, lid, "broccoli", checked=True)
    client.put(f"/api/shopping/{lid}/meals/{dinner}", json={"times": 0})
    calls = fake_brain(monkeypatch, good(meals=[BREAKFAST]))
    lst = client.post(f"/api/shopping/{lid}/revise", json={"edit_id": str(uuid.uuid4()), "text": "add cinnamon to the oats"}).json()
    assert "TURNED OFF BY THE USER (leave out unless asked): Chicken rice" in calls[0]["prompt"] and lst["warnings"] == []
    back = client.put(f"/api/shopping/{lid}/meals/{dinner}", json={"times": 7}).json()
    assert items(back)["broccoli"]["checked"] and back["total_cents"] == 3393


def test_allergy_warnings_are_worked_out_on_every_read(client, monkeypatch):
    client.put("/api/profile", json=client.get("/api/profile").json() | {"allergies": "peanuts, dairy"}, params={"date": D})
    satay = dmeal("Satay noodles", "dinner", 1, [("peanut-butter", 32, "g"), ("coconut-milk", 0.5, "cup")])
    d = good(products=[*PRODUCTS, prod("peanut-butter", 16, "oz", 2.99, container="jar"), prod("coconut-milk", 13.5, "fl_oz", 1.99, container="can")],
             meals=[BREAKFAST.model_copy(update={"name": "Oats", "ingredients": BREAKFAST.ingredients[:1]}), DINNER.model_copy(update={"times": 6}), satay])
    calls = fake_brain(monkeypatch, d, d, d)
    lst = make(client).json()
    assert len(calls) == 3 and "Allergies: peanuts, dairy" in calls[0]["prompt"]
    assert lst["warnings"] == ["You listed peanuts, dairy. Check every label: packaged food can contain them.", "Peanut butter may contain peanuts.",
                               "Satay noodles (a meal) may contain peanuts."]
    satay_id = next(m["id"] for m in lst["meals"] if m["name"] == "Satay noodles")
    off = client.put(f"/api/shopping/{lst['id']}/meals/{satay_id}", json={"times": 0}).json()
    assert off["warnings"] == ["You listed peanuts, dairy. Check every label: packaged food can contain them."]
    client.put("/api/profile", json=client.get("/api/profile").json() | {"allergies": "none"}, params={"date": D})
    assert client.get("/api/shopping").json()["list"]["warnings"] == []


# --- storage ---------------------------------------------------------------------------------------------------
def test_migration_keeps_a_version_3_database(tmp_path):
    path = tmp_path / "old.db"
    conn = db.connect(path)
    for i, sql in enumerate(db.MIGRATIONS[:3], start=1):
        conn.executescript(f"BEGIN; {sql} PRAGMA user_version = {i}; COMMIT;")
    conn.execute("INSERT INTO stack VALUES ('creatine', '5 g', 'any', '2026-01-01', '', '08:00', NULL)")
    conn.execute("INSERT INTO kv VALUES ('profile', '{}')")
    conn.commit()
    conn.close()
    db.migrate(path)
    conn = db.connect(path)
    assert conn.execute("PRAGMA user_version").fetchone()[0] == len(db.MIGRATIONS) == 4
    assert dict(conn.execute("SELECT supplement_id, remind_at FROM stack").fetchone()) == {"supplement_id": "creatine", "remind_at": "08:00"}
    assert conn.execute("SELECT value FROM kv").fetchone()[0] == "{}"
    assert conn.execute("SELECT COUNT(*) FROM shopping_lists").fetchone()[0] == 0 == conn.execute("SELECT COUNT(*) FROM shopping_prices").fetchone()[0]
    conn.close()


def test_export_includes_shopping(client, monkeypatch):
    fake_brain(monkeypatch, good())
    lid = make(client).json()["id"]
    put_item(client, lid, "rice", price_cents=199)
    out = client.get("/api/export").json()
    assert out["shopping_lists"][0]["id"] == lid and json.loads(out["shopping_lists"][0]["body"])["products"]["rice"]["name"] == "Rice"
    assert out["shopping_prices"][0]["price_cents"] == 199 and "kv" in out


def test_prefs_are_validated(client):
    assert make(client, {"breakfasts": 0, "lunches": 0, "dinners": 0, "snacks": 0}).status_code == 422
    assert make(client, {"budget_cents": 100}).status_code == 422
    assert math.isclose(shopping.price_key("Chicken breast", "lb", 2)[2], 907.2)


def test_turning_off_a_meal_nobody_asked_for_clears_its_warning(client, monkeypatch):
    snack = dmeal("Rice cake", "snack", 2, [("rice", 30, "g")])
    calls = fake_brain(monkeypatch, *[good(meals=[BREAKFAST, DINNER, snack])] * 3)
    lst = make(client).json()
    assert len(calls) == 3 and lst["warnings"] == ["Snacks weren't asked for, but the plan has 2."]
    sid = next(m["id"] for m in lst["meals"] if m["slot"] == "snack")
    assert client.put(f"/api/shopping/{lst['id']}/meals/{sid}", json={"times": 0}).json()["warnings"] == []
