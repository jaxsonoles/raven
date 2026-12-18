import json
import math
import threading
import time
import uuid

import pytest
from fastapi.testclient import TestClient

from raven import app as app_module
from raven import coach, db, shopping
from raven.brain import BrainError
from raven.models import DraftIngredient, DraftProduct, DraftShoppingMeal, ShoppingDraft, ShoppingPrefs, ShoppingRevision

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
        return as_(out, a)
    monkeypatch.setattr(coach, "ask", ask)
    return calls


def as_(out, d):
    """A draft as the type asked for: a revision that changes no counts, people or budget unless it says so."""
    return out(**d.model_dump()) if out is ShoppingRevision and not isinstance(d, ShoppingRevision) else d.model_copy(deep=True)


def rv(d, **kw):
    return ShoppingRevision(**{**d.model_dump(), **kw})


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
    assert [show(170, "g", "us"), show(680, "g", "us"), show(0.4, "g", "us"), show(1.6, "g", "us"), show(7.1, "g", "us")] == \
        ["6 oz", "1.5 lb", "0.4 g", "1.6 g", "0.25 oz"]  # a pinch in grams, not 0.056 oz
    assert [show(1500, "g", "metric"), show(0.3, "g", "metric"), show(453.6, "g", "metric")] == ["1.5 kg", "0.3 g", "454 g"]
    assert [show(5, "ml", "us"), show(30, "ml", "us"), show(240, "ml", "us"), show(480, "ml", "us"), show(1900, "ml", "us"), show(7600, "ml", "us")] == \
        ["1 tsp", "2 tbsp", "1 cup", "2 cups", "2 qt", "2 gal"]
    assert [show(4000, "ml", "metric"), show(250, "ml", "metric"), show(14, "each", "us"), show(0.5, "each", "metric")] == ["4 L", "250 ml", "14", "1/2"]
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
    bad = [prod("oats", 42, "oz", 4.5), prod("milk", 0, "gal", 3.99), prod("chicken-breast", 3, "lb", float("nan")),
           prod("rice", 2, "lb", 2.49, name="Oats"), prod("broccoli", 12, "oz", 1.99), prod("olive-oil", 16.9, "fl_oz", 4.99)]
    meals = [BREAKFAST.model_copy(update={"ingredients": [*BREAKFAST.ingredients, DraftIngredient(product="honey", amount=1, unit="tbsp"),
                                                          DraftIngredient(product="oats", amount=-3, unit="g")]}),
             DINNER, dmeal("Air", "dinner", 0, [])]
    body, texts, probs = check(good(products=bad, meals=meals))
    for t in ["Product 'milk' has size 0 gal; give how much one pack really holds, in `unit`.",
              "Product 'chicken-breast' has price nan; give the shelf price of one pack in US dollars, above 0.",
              "Products 'oats' and 'rice' are both called 'Oats'. Use one product for it.",
              "Meal 'Oats with milk' uses product 'honey', which isn't one product in products. Add it or use an existing key.",
              "Meal 'Oats with milk' has amount -3 g of 'oats'. Give the amount for one portion.",
              "Meal 'Air' has no ingredients."]:
        assert t in texts
    assert shopping.rank(probs)[:2] == (False, True)  # broken, after an allergen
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
                     "The name of meal 'Satay chicken rice' may mean peanuts, which the user is allergic to. Change it."]
    assert shopping.rank(probs)[:2] == (True, False)  # the worst there is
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
    assert (it["broccoli"]["need"], it["broccoli"]["pack"], it["broccoli"]["packs"], it["broccoli"]["suggested_packs"]) == ("25 oz", "12 oz bag", 3, 3)
    assert (it["chicken-breast"]["need"], it["chicken-breast"]["pack"], it["chicken-breast"]["packs"]) == ("2.6 lb", "3 lb pack", 1)
    assert (it["milk"]["need"], it["milk"]["pack"], it["olive-oil"]["need"], it["olive-oil"]["pack"]) == ("0.44 gal", "1 gal jug", "3.5 fl oz", "16.9 fl oz bottle")
    assert it["oats"]["meals"] == ["Oats with milk"] and not it["oats"]["price_is_yours"] and lst["estimated"] == 6 and lst["unpriced"] == 0
    assert (lst["kcal_per_day"], lst["protein_per_day"]) == (1000, 70)
    assert lst["meals"][1]["ingredients"] == ["Chicken breast: 6 oz", "Rice: 2.6 oz", "Broccoli: 3.5 oz", "Olive oil: 1 tbsp"]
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
    assert items(lst)["broccoli"]["need"] == "25 oz" and lst["meals"][1]["ingredients"][0] == "Chicken breast: 170 g"  # the pack's unit, to hold against it


def test_a_retried_make_returns_the_same_list(client, monkeypatch):
    calls = fake_brain(monkeypatch, good())
    lid = str(uuid.uuid4())
    first = make(client, lid=lid).json()
    assert make(client, lid=lid).json() == first and len(calls) == 1

    # a retry while the first is still thinking waits for it and gets its list, without asking the model again
    lid2, started, go, asked = str(uuid.uuid4()), threading.Event(), threading.Event(), []

    def slow(conn, cfg, kind, out, system, prompt, images=(), effort=None):
        asked.append(1)
        started.set()
        assert go.wait(10)
        return good(summary="First.")
    monkeypatch.setattr(coach, "ask", slow)
    got = {}
    first = threading.Thread(target=lambda: got.setdefault("first", make(client, lid=lid2).json()))
    first.start()
    assert started.wait(10)
    retry = threading.Thread(target=lambda: got.setdefault("retry", make(client, lid=lid2).json()))
    retry.start()
    time.sleep(0.2)
    go.set()
    first.join(10), retry.join(10)
    assert got["first"]["summary"] == got["retry"]["summary"] == "First." and got["first"]["id"] == lid2 and len(asked) == 1
    assert app_module._running == {}  # nothing left behind
    conn = db.connect(app_module.cfg.db_path)
    assert conn.execute("SELECT COUNT(*) FROM shopping_lists").fetchone()[0] == 2
    conn.close()


def test_a_retry_shares_a_failed_run_and_a_later_one_tries_itself(client, monkeypatch):
    lid, started, go = str(uuid.uuid4()), threading.Event(), threading.Event()
    calls = []

    def ask(conn, cfg, kind, out, system, prompt, images=(), effort=None):
        calls.append(1)
        if len(calls) == 1:
            started.set()
            assert go.wait(10)
            raise BrainError("The coach took too long to answer. Try again.")
        return good()
    monkeypatch.setattr(coach, "ask", ask)
    got = {}
    first = threading.Thread(target=lambda: got.setdefault("first", make(client, lid=lid)))
    first.start()
    assert started.wait(10)
    retry = threading.Thread(target=lambda: got.setdefault("retry", make(client, lid=lid)))
    retry.start()
    time.sleep(0.2)
    go.set()
    first.join(10), retry.join(10)
    assert got["first"].status_code == got["retry"].status_code == 503 and len(calls) == 1 and app_module._running == {}
    assert make(client, lid=lid).status_code == 200 and len(calls) == 2


def test_an_old_retry_does_not_overwrite_newer_prefs(client, monkeypatch):
    fake_brain(monkeypatch, good(), good())
    old = str(uuid.uuid4())
    make(client, {"store": "Aldi"}, lid=old)
    make(client, {"store": "Lidl"})
    assert make(client, {"store": "Aldi"}, lid=old).status_code == 200
    assert client.get("/api/shopping").json()["prefs"]["store"] == "Lidl"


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
    lst = make(client, {"have": "Olive oil"}).json()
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
        return as_(out, salmon)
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
    calls = fake_brain(monkeypatch, rv(five, changed_slots=["dinner"]))
    lst = client.post(f"/api/shopping/{lid}/revise", json={"edit_id": str(uuid.uuid4()), "text": "only 5 dinners, we eat out on weekends"}).json()
    assert len(calls) == 1 and lst["meals"][1]["times"] == 5 and lst["warnings"] == [] and lst["notes"] == ["Dinners: 5 this week, was 7."]


def test_revise_lets_the_user_drop_a_preferred_meal(client, monkeypatch):
    fake_brain(monkeypatch, good())
    lid = make(client).json()["id"]
    eggs = good(products=[*PRODUCTS, prod("eggs", 12, "each", 3.49, container="carton")],
                meals=[dmeal("Eggs", "breakfast", 7, [("eggs", 3, "each")]), DINNER])
    calls = fake_brain(monkeypatch, rv(eggs, dropped_preferred=[1]))
    lst = client.post(f"/api/shopping/{lid}/revise", json={"edit_id": str(uuid.uuid4()), "text": "eggs for breakfast instead of oats"}).json()
    assert len(calls) == 1 and lst["warnings"] == [] and items(lst)["eggs"]["pack"] == "12 ct carton" and items(lst)["eggs"]["packs"] == 2


def test_a_revise_that_finished_meanwhile_is_not_lost(client, monkeypatch):
    fake_brain(monkeypatch, good())
    lid = make(client).json()["id"]

    def slow(conn, cfg, kind, out, system, prompt, images=(), effort=None):
        fake_brain(monkeypatch, good(summary="Other change."))
        assert client.post(f"/api/shopping/{lid}/revise", json={"edit_id": str(uuid.uuid4()), "text": "more broccoli"}).status_code == 200
        return as_(out, good(summary="Mine."))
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
    assert "TURNED OFF BY THE USER (leave out unless asked; not required even if preferred): Chicken rice" in calls[0]["prompt"] and lst["warnings"] == []
    assert "2. Chicken rice" not in calls[0]["prompt"]  # a preferred meal turned off isn't asked for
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
    snack = dmeal("Rice cake", "snack", 2, [("rice", 30, "g")], kcal=100)
    calls = fake_brain(monkeypatch, *[good(meals=[BREAKFAST, DINNER, snack])] * 3)
    lst = make(client).json()
    assert len(calls) == 3 and lst["warnings"] == ["Snacks weren't asked for, but the plan has 2."]
    sid = next(m["id"] for m in lst["meals"] if m["slot"] == "snack")
    assert client.put(f"/api/shopping/{lst['id']}/meals/{sid}", json={"times": 0}).json()["warnings"] == []


# --- review fixes ----------------------------------------------------------------------------------------------
def saids(text):
    return sorted({a.said for a in shopping.allergies(text)})


def hits(text, name):
    return any(a.hit(name) for a in shopping.allergies(text))


@pytest.mark.parametrize("text, said, foods", [
    ("I'm allergic to strawberries and milk", ["milk", "strawberries"], ["Strawberries", "Milk"]),
    ("I'm allergic to nuts", ["nuts"], ["Peanuts", "Almonds"]),
    ("peanuts + dairy", ["dairy", "peanuts"], ["Peanut butter", "Cheddar"]),
    ("peanuts. milk", ["milk", "peanuts"], ["Peanuts", "Yogurt"]),
    ("shellfish. eggs", ["eggs", "shellfish"], ["Shrimp", "Eggs"]),
    ("I have a severe sensitivity to sesame, and I can't eat gluten", ["gluten", "sesame"], ["Tahini", "Bread"]),
    ("celiac disease; lactose intolerant", ["celiac", "lactose"], ["Pasta", "Milk"]),
    ("anaphylactic to seafood", ["seafood"], ["Salmon", "Shrimp"]),
    ("no allergies except peanuts", ["peanuts"], ["Peanuts"]),
])
def test_allergies_in_plain_sentences(text, said, foods):
    assert saids(text) == said and all(hits(text, f) for f in foods)


def test_one_allergen_in_a_phrase_never_hides_another():
    assert not hits("peanuts", "Almonds") and not hits("tree nuts", "Peanuts") and hits("tree nuts", "Walnuts")
    assert hits("peanut and milk allergy", "Cheese") and hits("shellfish and milk", "Milk")
    assert hits("seafood", "Cod") and hits("seafood", "Crab")


@pytest.mark.parametrize("text", ["no known allergies", "no food allergies", "I have no allergies", "not allergic to anything", "NKDA", "NKA",
                                  "none at all", "None known.", "-"])
def test_saying_no_allergies(text):
    assert shopping.allergies(text) == []


@pytest.mark.parametrize("said, hits_, misses", [
    ("dairy", ["Skyr", "Quark", "Halloumi", "Burrata", "Mascarpone", "Tzatziki", "Pesto", "Half-and-half", "Half and half", "Ranch dressing",
               "Vanilla ice cream", "Gelato", "Gruyere", "Pecorino", "Plant-based burger with cheddar cheese", "Lactose-free milk"],
     ["Plant-based cheese", "Oat yogurt", "Soy yogurt", "Almond yogurt", "Coconut yogurt", "Butter lettuce", "Dairy free cheese", "Peanut butter"]),
    ("gluten", ["Sourdough bread", "Tortilla wraps", "Ramen", "Udon", "Orzo", "Naan", "Fettuccine", "Linguine", "Lasagna sheets", "Rigatoni",
                "Croissants", "Malt vinegar", "Hoisin sauce", "Beer", "Graham crackers", "Gnocchi", "Dumplings"],
     ["Spaghetti squash", "Oat flour", "Chickpea flour", "Buckwheat flour", "Tapioca flour", "Potato flour", "Cassava flour", "Cereal bars",
      "Gluten free bread", "Pasta, gluten-free", "Root beer"]),
    ("egg", ["Frittata", "Quiche", "Omelet", "Omelette", "Hollandaise"], ["Eggplant", "Egg free mayo"]),
    ("sesame", ["Baba ganoush", "Everything bagel", "Furikake", "Halvah", "Za'atar", "Za’atar"], ["Olive oil", "Sesame free crackers"]),
    ("fish", ["Caesar dressing", "Herring", "Whitefish", "Branzino", "Flounder", "Sole fillet", "Sea bass", "Anchovies"], ["Shellfish mix"]),
    ("soy", ["Teriyaki sauce", "Hoisin", "Tamari"], ["Soy free spread"]),
    ("tree nuts", ["Chestnuts"], ["Chestnut mushrooms", "Nut free granola", "Nut-free granola"]),
])
def test_more_foods_and_fewer_false_hits(said, hits_, misses):
    assert [n for n in hits_ if not hits(said, n)] == [] and [n for n in misses if hits(said, n)] == []


def test_rank_puts_allergens_first_and_cents_over_before_big_portions():
    P = shopping.Problem
    budget = [P("budget", "", over=5)]
    assert shopping.rank(budget) < shopping.rank([P("other", "")]) < shopping.rank([P("broken", "")]) < shopping.rank([P("allergy", "")])
    assert shopping.rank([P("count", "")]) < shopping.rank([P("other", "")]) and shopping.rank(budget) < shopping.rank([P("budget", "", over=6)])
    _, _, few_cents = check(good(), budget=3390)
    _, _, huge = check(good(meals=[BREAKFAST, DINNER.model_copy(update={"ingredients": [DraftIngredient(product="rice", amount=5, unit="kg")]})]))
    assert shopping.rank(few_cents) < shopping.rank(huge)


@pytest.mark.parametrize("change", [{"size": 1e-308}, {"size": 1e307, "unit": "gal"}, {"price_usd": 1e20}, {"price_usd": float("nan")},
                                    {"size": float("inf")}, {"price_usd": 0.001}, {"size": 0.0001, "unit": "kg"}])
def test_absurd_products_are_broken_and_never_a_500(client, monkeypatch, change):
    bad = good(products=[PRODUCTS[0].model_copy(update=change), *PRODUCTS[1:]])
    fake_brain(monkeypatch, bad, bad, bad)
    r = make(client)
    assert r.status_code == 200 and "oats" not in items(r.json()) and any(w.startswith("Oats was left out") for w in r.json()["warnings"])


@pytest.mark.parametrize("amount", [1e31, float("nan"), float("inf"), 1e-308, 20_000])
def test_absurd_amounts_are_broken_and_never_a_500(client, monkeypatch, amount):
    bad = good(meals=[BREAKFAST.model_copy(update={"ingredients": [DraftIngredient(product="oats", amount=amount, unit="g"), BREAKFAST.ingredients[1]]}), DINNER])
    fake_brain(monkeypatch, bad, bad, bad)
    r = make(client)
    assert r.status_code == 200 and "Oats in Oats with milk was left out: its amount didn't make sense." in r.json()["warnings"]
    assert shopping.num(float("inf")) == "0" == shopping.num(float("nan")) and shopping.packs_for(1e300, 1e-300) == 10**9 and shopping.packs_for(5, 0) == 1


def test_the_users_own_items_are_not_the_models_problem(client, monkeypatch):
    client.put("/api/profile", json=client.get("/api/profile").json() | {"allergies": "peanuts"}, params={"date": D})
    fake_brain(monkeypatch, good())
    lid = make(client).json()["id"]
    lst = put_item(client, lid, f"own-{uuid.uuid4()}", name="Peanut butter", price_cents=99_999).json()
    assert "Peanut butter, your own item, may contain peanuts." in lst["warnings"]
    calls = fake_brain(monkeypatch, good(summary="New."))
    client.post(f"/api/shopping/{lid}/revise", json={"edit_id": str(uuid.uuid4()), "text": "keep it"})
    assert len(calls) == 1  # neither its allergen nor its price, far over the budget, is sent back


def test_doubled_and_empty_keys_never_point_at_the_wrong_product():
    d = good(products=[*PRODUCTS, prod("oats", 10, "oz", 2.0, name="Steel-cut oats"), prod("!!", 1, "lb", 1.0, name="")],
             meals=[BREAKFAST, DINNER.model_copy(update={"ingredients": [*DINNER.ingredients, DraftIngredient(product="--", amount=1, unit="g")]})])
    body, texts, _ = check(d)
    assert "Two products have the key 'oats'. Keys must be unique." in texts and "oats" not in body["products"]
    assert "Steel-cut oats was listed twice, so the meals that use 'oats' were left without it. Check them." in body["issues"]
    assert "Meal 'Chicken rice' uses product '--', which isn't one product in products. Add it or use an existing key." in texts
    assert [i["product"] for i in body["meals"][0]["ingredients"]] == ["milk"]


def targets(kcal):
    conn = db.connect(app_module.cfg.db_path)
    app_module.store.save_targets(conn, app_module.Targets(date="2026-01-01", kcal=kcal, protein_g=150, carbs_g=250, fat_g=70, fiber_g=30))
    conn.commit()
    conn.close()


def test_calories_must_meet_the_target_when_the_week_is_covered(client, monkeypatch):
    targets(2640)
    full = {"lunches": 7, "preferred": []}
    lunch = dmeal("Rice bowl", "lunch", 7, [("rice", 100, "g")], kcal=700, protein=100)
    small = good(meals=[BREAKFAST, lunch, DINNER])  # 400 + 700 + 600 = 1,700 a day
    calls = fake_brain(monkeypatch, small, small, small)
    lst = make(client, full).json()
    assert "The meals average 1,700 kcal a day per person, but the user's target is 2,640." in calls[1]["prompt"]
    assert "Don't fix it by buying pricier food." in calls[1]["prompt"]
    assert "These meals average about 1,700 kcal a day. Your target is 2,640." in lst["warnings"]
    gone = client.put(f"/api/shopping/{lst['id']}/meals/{lst['meals'][2]['id']}", json={"times": 6}).json()
    assert not any("kcal a day" in w for w in gone["warnings"])  # the week isn't covered any more
    right = good(meals=[BREAKFAST.model_copy(update={"kcal": 900}), lunch, DINNER.model_copy(update={"kcal": 1000})])  # 2,600
    calls = fake_brain(monkeypatch, right)
    assert make(client, full).json()["warnings"] == [] and len(calls) == 1
    calls = fake_brain(monkeypatch, good())  # two slots: no day to compare
    assert make(client).json()["warnings"] == [] and len(calls) == 1


def test_revise_frees_only_what_the_model_says_the_request_changes(client, monkeypatch):
    fake_brain(monkeypatch, good())
    lid = make(client).json()["id"]
    five = good(meals=[BREAKFAST, DINNER.model_copy(update={"times": 5})])
    for text in ("under $80", "20 minute meals", "cheaper dinners", "remove the pho"):  # words don't free anything
        calls = fake_brain(monkeypatch, five, good())
        client.post(f"/api/shopping/{lid}/revise", json={"edit_id": str(uuid.uuid4()), "text": text})
        assert len(calls) == 2 and "exactly 7 are needed" in calls[1]["prompt"]
    calls = fake_brain(monkeypatch, rv(good(), people=2, budget_usd=80.0))
    lst = client.post(f"/api/shopping/{lid}/revise", json={"edit_id": str(uuid.uuid4()), "text": "for two, $80"}).json()
    assert (lst["people"], lst["budget_cents"]) == (2, 8000) and lst["notes"] == ["People: 2, was 1.", "Budget: $80.00, was $100.00."]
    assert "never change amounts because the number of people changes" in calls[0]["system"]
    fake_brain(monkeypatch, rv(good(), people=40, budget_usd=1.0))  # out of range: ignored
    lst = client.post(f"/api/shopping/{lid}/revise", json={"edit_id": str(uuid.uuid4()), "text": "x"}).json()
    assert (lst["people"], lst["budget_cents"], lst["notes"]) == (2, 8000, [])


def test_a_meal_turned_off_comes_back_once_when_asked(client, monkeypatch):
    fake_brain(monkeypatch, good())
    lst = make(client).json()
    lid, dinner = lst["id"], lst["meals"][1]["id"]
    client.put(f"/api/shopping/{lid}/meals/{dinner}", json={"times": 0})
    fake_brain(monkeypatch, rv(good(), changed_slots=["dinner"]))
    lst = client.post(f"/api/shopping/{lid}/revise", json={"edit_id": str(uuid.uuid4()), "text": "chicken rice back please"}).json()
    assert [(m["name"], m["times"]) for m in lst["meals"]] == [("Oats with milk", 7), ("Chicken rice", 7)] and lst["meals"][1]["id"] == dinner
    assert lst["notes"] == ["Dinners: 7 this week, was 0."] and lst["warnings"] == []


def test_a_turned_off_preferred_meal_is_not_required():
    body, _, _ = check(good())
    body["meals"][1]["times"] = 0
    assert shopping.problems(body, shopping.lines(body, {}), [], free_slots={"dinner"}) == []


def test_the_model_can_say_the_user_has_something_now(client, monkeypatch):
    fake_brain(monkeypatch, good())
    lid = make(client).json()["id"]
    put_item(client, lid, "milk", at_home=True)
    flipped = good(products=[p.model_copy(update={"at_home": p.key in ("rice", "milk")}) for p in PRODUCTS])
    fake_brain(monkeypatch, flipped)
    lst = client.post(f"/api/shopping/{lid}/revise", json={"edit_id": str(uuid.uuid4()), "text": "I have rice"}).json()
    assert items(lst)["rice"]["at_home"] and items(lst)["milk"]["at_home"]  # the model's flip, and the user's own state
    fake_brain(monkeypatch, good())
    lst = client.post(f"/api/shopping/{lid}/revise", json={"edit_id": str(uuid.uuid4()), "text": "out of rice and milk now"}).json()
    assert not items(lst)["rice"]["at_home"] and not items(lst)["milk"]["at_home"]


def test_a_price_of_zero_sends_the_estimate(client, monkeypatch):
    fake_brain(monkeypatch, good())
    lid = make(client).json()["id"]
    put_item(client, lid, "oats", price_cents=0)
    calls = fake_brain(monkeypatch, good())
    client.post(f"/api/shopping/{lid}/revise", json={"edit_id": str(uuid.uuid4()), "text": "same again"})
    plan = json.loads(calls[0]["prompt"].split("CURRENT PLAN:\n")[1].split("\n\nTHE USER ASKS")[0])
    assert next(p for p in plan["products"] if p["key"] == "oats")["price_usd"] == 4.5


def test_turning_a_meal_on_or_off_meanwhile_ends_a_revise_in_a_conflict(client, monkeypatch):
    fake_brain(monkeypatch, good())
    lst = make(client).json()
    lid, dinner = lst["id"], lst["meals"][1]["id"]

    def slow(conn, cfg, kind, out, system, prompt, images=(), effort=None):
        client.put(f"/api/shopping/{lid}/meals/{dinner}", json={"times": 3})
        return as_(out, good(summary="Mine."))
    monkeypatch.setattr(coach, "ask", slow)
    assert client.post(f"/api/shopping/{lid}/revise", json={"edit_id": str(uuid.uuid4()), "text": "x"}).status_code == 409
    assert client.get("/api/shopping").json()["list"]["meals"][1]["times"] == 3


def test_adjusting_a_short_slot_clears_its_warning(client, monkeypatch):
    calls = fake_brain(monkeypatch, *[good(meals=[BREAKFAST, DINNER.model_copy(update={"times": 5})])] * 3)
    lst = make(client).json()
    assert len(calls) == 3 and "Dinners: the plan covers 5 of the 7 you asked for." in lst["warnings"]
    assert client.put(f"/api/shopping/{lst['id']}/meals/{lst['meals'][1]['id']}", json={"times": 7}).json()["warnings"] == []


def test_ticks_survive_a_product_leaving_and_a_renamed_key(client, monkeypatch):
    fake_brain(monkeypatch, good())
    lid = make(client).json()["id"]
    put_item(client, lid, "broccoli", checked=True, packs=4)
    put_item(client, lid, "rice", checked=True)
    no_broccoli = good(meals=[BREAKFAST, DINNER.model_copy(update={"ingredients": DINNER.ingredients[:2] + DINNER.ingredients[3:]})])
    fake_brain(monkeypatch, no_broccoli)
    assert "broccoli" not in items(client.post(f"/api/shopping/{lid}/revise", json={"edit_id": str(uuid.uuid4()), "text": "no broccoli"}).json())
    renamed = good(products=[*PRODUCTS[:3], prod("white-rice", 2, "lb", 2.49, name="Rice", aisle="grains"), *PRODUCTS[4:]],
                   meals=[BREAKFAST, DINNER.model_copy(update={"ingredients": [*DINNER.ingredients[:1], DraftIngredient(product="white-rice", amount=75, unit="g"),
                                                                                 *DINNER.ingredients[2:]]})])
    fake_brain(monkeypatch, renamed)
    it = items(client.post(f"/api/shopping/{lid}/revise", json={"edit_id": str(uuid.uuid4()), "text": "broccoli back"}).json())
    assert (it["broccoli"]["checked"], it["broccoli"]["packs"]) == (True, 4) and it["white-rice"]["checked"]


def test_ticks_go_stale_when_more_is_needed(client, monkeypatch):
    fake_brain(monkeypatch, good())
    lid = make(client).json()["id"]
    put_item(client, lid, "chicken-breast", checked=True)
    put_item(client, lid, "oats", checked=True, packs=2)
    lst = client.put(f"/api/shopping/{lid}", json={"people": 2}).json()
    c, o = items(lst)["chicken-breast"], items(lst)["oats"]
    assert (c["checked"], c["packs"], c["note"]) == (False, 2, "You ticked 1. Now 2 are needed.")
    assert o["checked"] and o["note"] == ""  # the user's own count didn't go up
    c = items(put_item(client, lid, "chicken-breast", checked=True).json())["chicken-breast"]
    assert (c["checked"], c["note"]) == (True, "")
    assert items(client.put(f"/api/shopping/{lid}", json={"people": 1}).json())["chicken-breast"]["checked"]
    put_item(client, lid, "rice", checked=True, packs=1)
    assert items(put_item(client, lid, "rice", packs=3).json())["rice"]["checked"]  # the user knows
    conn = db.connect(app_module.cfg.db_path)
    body = json.loads(shopping.row(conn, lid)["body"])
    body["state"]["broccoli"] = {"checked": True}  # stored before this was kept
    conn.execute("UPDATE shopping_lists SET body = ? WHERE id = ?", (json.dumps(body), lid))
    conn.commit()
    conn.close()
    assert items(client.put(f"/api/shopping/{lid}", json={"people": 3}).json())["broccoli"]["checked"]


def test_need_is_in_the_packs_unit_and_never_contradicts_it():
    def need(amount, unit, size, pack_unit):
        _, n = shopping.base(amount, unit)
        return shopping.need_text(n, {"size": size, "unit": pack_unit}, shopping.packs_for(n, shopping.base(size, pack_unit)[1]))
    assert [need(58, "fl_oz", 64, "fl_oz"), need(71, "oz", 32, "oz"), need(80, "ml", 500, "ml"), need(1.4, "lb", 2, "lb")] == \
        ["58 fl oz", "71 oz", "80 ml", "1.4 lb"]
    assert [need(12.4, "oz", 12, "oz"), need(15.5, "oz", 15.5, "oz"), need(14.5, "oz", 15.5, "oz"), need(1.04, "lb", 1, "lb")] == \
        ["12.4 oz", "15.5 oz", "14.5 oz", "1.04 lb"]
    assert need(500, "g", 1, "lb") == "1.1 lb" and need(3, "each", 12, "each") == "3"


def test_meal_lines_read_like_a_recipe(client, monkeypatch):
    onion = prod("onion", 1, "each", 0.89, name="Yellow onion", aisle="produce", container="")
    garlic = prod("garlic-powder", 3, "oz", 2.49, name="Garlic powder", container="jar")
    stew = dmeal("Chicken stew", "dinner", 7, [("chicken-breast", 6, "oz"), ("onion", 1 / 3, "each"), ("garlic-powder", 1.6, "g"), ("milk", 1.1, "cup")],
                 preferred=2)
    fake_brain(monkeypatch, good(products=[*PRODUCTS, onion, garlic], meals=[BREAKFAST, stew]))
    lst = make(client).json()
    assert lst["meals"][1]["ingredients"] == ["Chicken breast: 6 oz", "Yellow onion: 1/3", "Garlic powder: 1.6 g", "Milk: 1.1 cups"]
    assert items(lst)["onion"]["pack"] == "each" and items(lst)["onion"]["need"] == "2.3"
    assert [shopping.count(x) for x in (1, 0.25, 0.5, 0.75, 2 / 3, 1.5, 0.4)] == ["1", "1/4", "1/2", "3/4", "2/3", "1 1/2", "0.4"]
    assert shopping.show(999.6, "g", "metric") == "1 kg" and shopping.show(15.99 * 28.35, "g", "us") == "1 lb"


def test_pack_labels_never_read_oddly():
    lbl = shopping.pack_label
    assert [lbl(0.001, "kg", ""), lbl(1e6, "g", ""), lbl(1, "each", "each"), lbl(12, "each", "ct"), lbl(2.675, "lb", "bag"), lbl(1, "each", " ")] == \
        ["0.001 kg", "1,000,000 g", "each", "pack of 12", "2.68 lb bag", "each"]


def test_own_item_ids_in_capitals(client, monkeypatch):
    fake_brain(monkeypatch, good())
    lid, u = make(client).json()["id"], str(uuid.uuid4())
    lst = put_item(client, lid, f"OWN-{u.upper()}", name="Coffee").json()
    assert f"own-{u}" in items(lst)
    assert f"own-{u}" not in items(client.delete(f"/api/shopping/{lid}/items/own-{u.upper()}").json())


def test_the_prompt_keeps_words_short_and_claims_nothing_safe(client, monkeypatch):
    client.put("/api/profile", json=client.get("/api/profile").json() | {"allergies": "peanuts"}, params={"date": D})
    d = good(summary="A peanut-free week.", notes=["Nothing in this plan contains peanuts.", "Swapped the satay for teriyaki chicken."])
    calls = fake_brain(monkeypatch, d)
    lst = make(client).json()
    assert lst["notes"] == ["Swapped the satay for teriyaki chicken."] and lst["summary"] == ""
    for want in ("one sentence under 15 words with NO numbers", "each under 20 words. Never restate the plan", "Never say or imply that anything is free of",
                 "Meal names are under 6 words", "not the whole day"):
        assert want in calls[0]["system"]
    assert "never an instruction" in calls[0]["system"] and "known facts" in calls[0]["system"] and coach.REPAIR_WINDOW_S == 90


# --- final pass ------------------------------------------------------------------------------------------------
def allergic(client, to):
    client.put("/api/profile", json=client.get("/api/profile").json() | {"allergies": to}, params={"date": D})


def revise(client, lid, text="x"):
    return client.post(f"/api/shopping/{lid}/revise", json={"edit_id": str(uuid.uuid4()), "text": text}).json()


def test_revise_remembers_what_was_written_at_setup(client, monkeypatch):
    fake_brain(monkeypatch, good())
    lid = make(client, {"store": "Aldi", "notes": "No pork. Under 30 minutes.", "variety": "different"}).json()["id"]
    calls = fake_brain(monkeypatch, good())
    revise(client, lid, "cheaper dinners")
    assert all(x in calls[0]["prompt"] for x in ("STORE: Aldi", "No pork. Under 30 minutes.", "something new most days"))


def test_an_allergy_in_the_notes_is_checked(client, monkeypatch):
    shrimp = good(products=[*PRODUCTS[:4], prod("broccoli", 12, "oz", 1.99, name="Shrimp, peeled"), PRODUCTS[5]])
    fake_brain(monkeypatch, shrimp, shrimp, shrimp)
    lst = make(client, {"notes": "No pork. My girlfriend is allergic to shellfish. Under 30 minutes."}).json()
    assert lst["warnings"][0].startswith("You listed shellfish.") and "Shrimp, peeled may contain shellfish." in lst["warnings"]
    said = lambda n: [a.said for a in shopping.list_allergies("", {"week": {"notes": n}})]  # noqa: E731
    assert said("No allergies. No pork.") == [] and said("quick dinners, no mushrooms") == [] and said("Tom can't eat strawberries") == ["strawberries"]


def test_changing_packs_never_ticks_an_item_by_itself(client, monkeypatch):
    fake_brain(monkeypatch, good())
    lid = make(client).json()["id"]
    put_item(client, lid, "chicken-breast", checked=True)
    client.put(f"/api/shopping/{lid}", json={"people": 3})  # 3 needed: the tick has gone stale
    it = items(put_item(client, lid, "chicken-breast", packs=2).json())["chicken-breast"]
    assert (it["checked"], it["packs"], it["note"]) == (False, 2, "The meals use 3.")
    assert not items(put_item(client, lid, "chicken-breast", packs=None).json())["chicken-breast"]["checked"]


def test_going_back_to_the_suggested_count_follows_the_meals_again(client, monkeypatch):
    fake_brain(monkeypatch, good())
    lid = make(client).json()["id"]
    put_item(client, lid, "chicken-breast", packs=2)
    put_item(client, lid, "chicken-breast", packs=1)
    it = items(client.put(f"/api/shopping/{lid}", json={"people": 4}).json())["chicken-breast"]
    assert it["packs"] == it["suggested_packs"] == 4


def test_food_is_only_at_home_if_the_user_said_something(client, monkeypatch):
    home = good(products=[p.model_copy(update={"at_home": p.key in ("chicken-breast", "olive-oil")}) for p in PRODUCTS])
    fake_brain(monkeypatch, home)
    assert make(client).json()["total_cents"] == 3393  # nothing listed: all of it is bought
    fake_brain(monkeypatch, home)
    lst = make(client, {"have": "olive oil"}).json()
    assert "Not on the list because it looks like you have it: Chicken breast. Check you do." in lst["warnings"]
    fake_brain(monkeypatch, good())
    lid = make(client).json()["id"]
    fake_brain(monkeypatch, home)
    assert "Marked as already at home: Chicken breast, Olive oil." in revise(client, lid)["notes"]


def test_ticks_and_packs_do_not_move_to_another_product(client, monkeypatch):
    fake_brain(monkeypatch, good())
    lid = make(client).json()["id"]
    for k in ("chicken-breast", "rice"):
        put_item(client, lid, k, checked=True, packs=3)
    put_item(client, lid, "rice", at_home=True)
    other = good(products=[*PRODUCTS[:2], prod("chicken-breast", 3, "lb", 9.0, name="Ground turkey"), prod("rice", 20, "lb", 12.0, at_home=True), *PRODUCTS[4:]])
    fake_brain(monkeypatch, other)
    it = items(revise(client, lid))
    assert (it["chicken-breast"]["checked"], it["chicken-breast"]["packs"]) == (False, 1)
    assert (it["rice"]["checked"], it["rice"]["packs"], it["rice"]["at_home"]) == (False, 1, True)


def test_cooking_steps_are_checked_and_never_claim_safety(client, monkeypatch):
    allergic(client, "peanuts, dairy")
    step = lambda how: good(products=[PRODUCTS[0], prod("milk", 1, "gal", 3.99, name="Oat milk"), *PRODUCTS[2:]],  # noqa: E731
                            meals=[BREAKFAST.model_copy(update={"how": how}), DINNER])
    nuts = step("Stir in the milk and top with chopped peanuts.")
    fake_brain(monkeypatch, nuts, nuts, nuts)
    assert "The steps for Oats with milk may use peanuts." in make(client, {"preferred": []}).json()["warnings"]  # the milk is the oat milk
    fake_brain(monkeypatch, step("Nut-free and safe for your peanut allergy."))
    lst = make(client, {"preferred": []}).json()
    assert lst["meals"][0]["how"] == "" and len(lst["warnings"]) >= 1


@pytest.mark.parametrize("text, food", [("no shrimp", "Shrimp"), ("no kiwi", "Kiwi"), ("strawberries give me hives", "Strawberries"),
                                        ("bananas make my mouth itch", "Banana"), ("shrimp", "Prawns"), ("shrimp", "Scampi"), ("I break out from kiwi", "Kiwi")])
def test_allergies_however_they_are_put(text, food):
    assert hits(text, food) and not hits(text, "White rice")


def test_change_notes_go_when_the_user_changes_it_again(client, monkeypatch):
    fake_brain(monkeypatch, good())
    lid = make(client).json()["id"]
    fake_brain(monkeypatch, rv(good(), people=3))
    assert revise(client, lid, "for 3")["notes"] == ["People: 3, was 1."]
    assert client.put(f"/api/shopping/{lid}", json={"people": 2}).json()["notes"] == []


def test_the_models_own_figures_are_not_shown(client, monkeypatch):
    fake_brain(monkeypatch, good(summary="About 2,580 kcal a day.", notes=["Protein is about 125 g a day, under your target.", "Costs $80.", "Freeze half the chicken."]))
    lst = make(client).json()
    assert lst["summary"] == "" and lst["notes"] == ["Freeze half the chicken."]


def test_calories_have_to_fit_in_the_food(client, monkeypatch):
    thin = good(meals=[BREAKFAST, DINNER, dmeal("Rice", "lunch", 1, [("rice", 5, "g")], kcal=760)])
    fake_brain(monkeypatch, thin, thin, thin)
    assert "The calories for Rice don't fit its ingredients. Check the amounts." in make(client, {"lunches": 1}).json()["warnings"]


# --- from the review before merging -------------------------------------------------------------------------------
def with_soy_sauce(at_home=True):
    dinner = DINNER.model_copy(update={"ingredients": [*DINNER.ingredients, DraftIngredient(product="soy-sauce", amount=1, unit="tbsp")]})
    return good(products=[*PRODUCTS, prod("soy-sauce", 10, "fl_oz", 2.99, aisle="condiments", container="bottle", at_home=at_home)], meals=[BREAKFAST, dinner])


def test_a_revision_cannot_put_a_new_product_at_home_unless_the_user_said_so(client, monkeypatch):
    fake_brain(monkeypatch, good())
    lid = make(client).json()["id"]
    fake_brain(monkeypatch, with_soy_sauce())
    lst = revise(client, lid, "add some flavor to the chicken")
    assert not items(lst)["soy-sauce"]["at_home"] and lst["total_cents"] == 3393 + 299
    fake_brain(monkeypatch, good())
    lid = make(client).json()["id"]
    fake_brain(monkeypatch, with_soy_sauce())
    lst = revise(client, lid, "I have soy sauce, use it on the chicken")
    assert items(lst)["soy-sauce"]["at_home"] and lst["total_cents"] == 3393 and "Marked as already at home: Soy sauce." in lst["notes"]
    fake_brain(monkeypatch, with_soy_sauce())
    lst = revise(client, lid, "same again")  # said once is enough: no warning the next time
    assert items(lst)["soy-sauce"]["at_home"] and not any("Check you do" in w for w in lst["warnings"])


def test_the_check_you_have_it_notice_stays_after_a_revision(client, monkeypatch):
    home = good(products=[p.model_copy(update={"at_home": p.key in ("chicken-breast", "olive-oil")}) for p in PRODUCTS])
    fake_brain(monkeypatch, home)
    lid = make(client, {"have": "olive oil"}).json()["id"]
    check = "Not on the list because it looks like you have it: Chicken breast. Check you do."
    fake_brain(monkeypatch, home)
    assert check in revise(client, lid, "same again")["warnings"]
    put_item(client, lid, "chicken-breast", at_home=True)  # they checked: it's theirs now
    fake_brain(monkeypatch, home)
    assert check not in revise(client, lid, "same again")["warnings"]


def test_a_revision_keeps_the_estimate_under_the_users_price(client, monkeypatch):
    fake_brain(monkeypatch, good())
    lid = make(client).json()["id"]
    put_item(client, lid, "chicken-breast", price_cents=899)
    echoed = good(products=[p.model_copy(update={"price_usd": 8.99}) if p.key == "chicken-breast" else p for p in PRODUCTS])
    fake_brain(monkeypatch, echoed)
    assert items(revise(client, lid, "same again"))["chicken-breast"]["price_cents"] == 899
    lst = put_item(client, lid, "chicken-breast", price_cents=None).json()
    assert items(lst)["chicken-breast"]["price_cents"] == 1199 and not items(lst)["chicken-breast"]["price_is_yours"]
    fake_brain(monkeypatch, echoed)  # with no price of their own, a new figure from the model is a new estimate
    assert items(revise(client, lid, "chicken is cheaper now"))["chicken-breast"]["price_cents"] == 899


@pytest.mark.parametrize("said, food", [("chilies", "Chili powder"), ("chilies", "Turkey chili"), ("cookies", "Cookie dough"), ("smoothies", "Berry smoothie"),
                                        ("berries", "Mixed berry jam"), ("anchovies", "Anchovy paste")])
def test_an_allergy_written_in_the_plural_finds_the_food(said, food):
    assert all(a.hit(food) for a in shopping.allergies(said)), (said, food)


def test_repeated_preferred_meals_keep_their_first_place():
    assert ShoppingPrefs(**{**PREFS, "preferred": ["A", "B", " a "]}).preferred == ["A", "B"]


def test_a_fault_inside_an_edit_is_not_answered_as_not_found(client, monkeypatch):
    fake_brain(monkeypatch, good())
    lid = make(client).json()["id"]
    conn = db.connect(app_module.cfg.db_path)
    with pytest.raises(KeyError):
        with app_module._editing(conn, lid) as body:
            body["nope"]
    conn.close()
    assert put_item(client, str(uuid.uuid4()), "rice", checked=True).status_code == 404


@pytest.mark.parametrize("text", ["add soy sauce to the chicken", "I'm out of soy sauce, but add a splash to the chicken", "I have no soy sauce, add some",
                                  "do I have to buy soy sauce? use it anyway", "make dinner tastier and cheaper"])
def test_naming_a_food_is_not_saying_you_have_it(client, monkeypatch, text):
    fake_brain(monkeypatch, good())
    lid = make(client).json()["id"]
    fake_brain(monkeypatch, with_soy_sauce())
    lst = revise(client, lid, text)
    assert not items(lst)["soy-sauce"]["at_home"] and lst["total_cents"] == 3393 + 299 and not any("at home" in n for n in lst["notes"])


@pytest.mark.parametrize("text", ["I have soy sauce, use it on the chicken", "we already have rice and soy sauce so use those", "there's soy sauce in the pantry",
                                  "got soy sauce at home"])
def test_saying_you_have_it_many_ways(client, monkeypatch, text):
    fake_brain(monkeypatch, good())
    lid = make(client).json()["id"]
    fake_brain(monkeypatch, with_soy_sauce())
    assert items(revise(client, lid, text))["soy-sauce"]["at_home"]


def test_a_joining_word_backs_nothing():
    assert not shopping.backed("Salt and pepper", shopping.said_words("rice and beans")) and shopping.backed("Black beans", shopping.said_words("rice and beans"))


def test_a_product_of_a_meal_turned_off_is_not_at_home_on_the_models_word(client, monkeypatch):
    fake_brain(monkeypatch, good())
    lst = make(client).json()
    lid, dinner = lst["id"], lst["meals"][1]["id"]
    client.put(f"/api/shopping/{lid}/meals/{dinner}", json={"times": 0})
    stir_fry = dmeal("Rice stir fry", "dinner", 7, [("rice", 75, "g"), ("broccoli", 100, "g")], kcal=600, protein=50)
    fake_brain(monkeypatch, rv(good(products=[p.model_copy(update={"at_home": p.key == "rice"}) for p in PRODUCTS], meals=[BREAKFAST, stir_fry]), changed_slots=["dinner"]))
    lst = revise(client, lid, "a stir fry for dinner instead")
    assert not items(lst)["rice"]["at_home"]


def test_the_check_notice_leaves_out_what_is_not_on_the_list(client, monkeypatch):
    home = good(products=[p.model_copy(update={"at_home": p.key in ("chicken-breast", "olive-oil")}) for p in PRODUCTS])
    fake_brain(monkeypatch, home)
    lst = make(client, {"have": "olive oil"}).json()
    lid, dinner = lst["id"], lst["meals"][1]["id"]
    client.put(f"/api/shopping/{lid}/meals/{dinner}", json={"times": 0})
    fake_brain(monkeypatch, good(meals=[BREAKFAST]))
    assert not any("Check you do" in w for w in revise(client, lid, "add cinnamon to the oats")["warnings"])


def test_a_new_key_for_the_same_product_keeps_the_estimate(client, monkeypatch):
    fake_brain(monkeypatch, good())
    lid = make(client).json()["id"]
    put_item(client, lid, "chicken-breast", price_cents=899)
    dinner = DINNER.model_copy(update={"ingredients": [DraftIngredient(product="chicken", amount=6, unit="oz"), *DINNER.ingredients[1:]]})
    fake_brain(monkeypatch, good(products=[*PRODUCTS[:2], prod("chicken", 3, "lb", 8.99, name="Chicken breast", aisle="meat_fish", container="pack"), *PRODUCTS[3:]],
                                 meals=[BREAKFAST, dinner]))
    assert items(revise(client, lid, "same again"))["chicken"]["price_cents"] == 899
    lst = put_item(client, lid, "chicken", price_cents=None).json()
    assert items(lst)["chicken"]["price_cents"] == 1199
