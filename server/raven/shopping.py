"""The weekly shopping list without the model: units, amounts, packs, cost, the checks on a draft, and storage.

The model only proposes products and meals (`ShoppingDraft`). Every number the user sees is worked out here, from what
is stored, each time the list is read, so a change to people, meal times, packs or prices can never leave a stale total.
Money is whole US cents.
"""

from __future__ import annotations

import json
import math
import re
import sqlite3
import uuid
from contextlib import contextmanager
from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from typing import Iterator

from .db import now
from .models import ShoppingDraft, ShoppingItem, ShoppingList, ShoppingMeal, ShoppingPrefs

# Exact US customary definitions, to grams, millilitres or a count.
UNITS = {"g": ("g", 1.0), "kg": ("g", 1000.0), "oz": ("g", 28.349523125), "lb": ("g", 453.59237),
         "ml": ("ml", 1.0), "l": ("ml", 1000.0), "tsp": ("ml", 4.92892159375), "tbsp": ("ml", 14.78676478125),
         "fl_oz": ("ml", 29.5735295625), "cup": ("ml", 236.5882365), "pt": ("ml", 473.176473), "qt": ("ml", 946.352946),
         "gal": ("ml", 3785.411784), "each": ("each", 1.0)}
KIND_WORD = {"g": "weight", "ml": "volume", "each": "count"}
SHOW_UNIT = {"fl_oz": "fl oz", "l": "L", "each": "ct"}
SLOTS = ("breakfast", "lunch", "dinner", "snack")
ASKED = {"breakfast": "breakfasts", "lunch": "lunches", "dinner": "dinners", "snack": "snacks"}
AISLES = ("produce", "meat_fish", "dairy_eggs", "bakery", "grains", "canned", "frozen", "condiments", "snacks", "drinks", "other")
TOO_MUCH = {"g": 1500, "ml": 1500, "each": 12}  # one portion of one product above this is a mistake, not a big eater
NO_ALLERGY = {"", "none", "no", "n/a", "na", "nil", "nothing", "none known", "no allergies", "-"}


def base(amount: float, unit: str) -> tuple[str, float]:
    """(kind, amount in g, ml or each)."""
    kind, f = UNITS[unit]
    return kind, amount * f


def cents(usd: float) -> int | None:
    """Dollars to cents, half up on the decimal the model wrote, so 1.005 is 101 and float noise never moves a cent."""
    try:
        if not math.isfinite(usd):
            return None
        return int((Decimal(str(usd)) * 100).quantize(Decimal(1), ROUND_HALF_UP))
    except (InvalidOperation, ValueError, TypeError):
        return None


def half_up(x: float) -> int:
    return int(Decimal(repr(x)).quantize(Decimal(1), ROUND_HALF_UP))


def packs_for(need: float, size: float) -> int:
    """Packs that cover `need`. The tolerance keeps float noise (3 x 0.1 against 0.3) from buying one more."""
    if need <= 0:
        return 0
    n = need / size
    return max(1, math.ceil(n - 1e-6 * max(1.0, n)))


def slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")[:60]


def norm_name(text: str) -> str:
    return " ".join(re.sub(r"[^a-z0-9 ]+", " ", text.lower()).split())


def money(c: int) -> str:
    return f"${c // 100:,}.{c % 100:02d}"


def num(x: float) -> str:
    """Readable and never 0 for something there: 453, 12, 1.4, 0.25, 0.06."""
    if x >= 10:
        return f"{half_up(x):,}"
    if x >= 1:
        return f"{Decimal(repr(x)).quantize(Decimal('0.1'), ROUND_HALF_UP).normalize():f}"
    if x <= 0:
        return "0"
    digits = 1 - math.floor(math.log10(x))  # two significant figures
    return f"{Decimal(repr(x)).quantize(Decimal(1).scaleb(-digits), ROUND_HALF_UP).normalize():f}"


def show(amount: float, kind: str, units: str) -> str:
    """An amount in g, ml or each, in the user's units at a sensible size."""
    if kind == "each":
        return num(amount)
    if units == "us":
        if kind == "g":
            oz = amount / UNITS["oz"][1]
            return f"{num(oz)} oz" if oz < 16 else f"{num(amount / UNITS['lb'][1])} lb"
        for unit, below in (("tsp", 14.7), ("tbsp", 59), ("cup", 946), ("qt", 3785)):
            if amount < below:
                break
        else:
            unit = "gal"
        n = num(amount / UNITS[unit][1])
        return f"{n} {'cups' if unit == 'cup' and amount > UNITS['cup'][1] * 1.05 else unit}"
    if kind == "g":
        return f"{num(amount)} g" if amount < 1000 else f"{num(amount / 1000)} kg"
    return f"{num(amount)} ml" if amount < 1000 else f"{num(amount / 1000)} L"


def pack_label(size: float, unit: str, container: str) -> str:
    """'2 lb bag', '18 ct carton', '32 fl oz carton'. Loose items sold one at a time are just 'each'."""
    n, container = f"{round(size, 2):g}", container.strip().lower()  # as printed on the shelf: 16.9 fl oz, not 17
    if unit == "each":
        if container:
            return f"{n} ct {container}" if n != "1" else f"1 {container}"
        return "each" if n == "1" else f"pack of {n}"
    return " ".join(filter(None, (n, SHOW_UNIT.get(unit, unit), container)))


# --- allergies ------------------------------------------------------------------------------------------------
@dataclass(frozen=True)
class Allergen:
    words: tuple[str, ...]  # what the user may write
    terms: tuple[str, ...]  # what a food name may contain
    safe: tuple[str, ...] = ()  # phrases that look like a hit but aren't
    free: tuple[str, ...] = ()  # a name with one of these is made without it


DAIRY_SAFE = ("coconut milk", "almond milk", "oat milk", "soy milk", "rice milk", "cashew milk", "hemp milk", "plant milk", "peanut butter",
              "almond butter", "cashew butter", "nut butter", "sunflower butter", "seed butter", "cocoa butter", "apple butter", "butter beans",
              "butter bean", "butternut", "buttercup", "cream of tartar", "coconut cream", "coconut yogurt")
ALLERGENS = {
    "dairy": Allergen(("dairy", "milk", "lactose", "cheese", "casein", "whey"),
                      ("milk", "cheese", "butter", "cream", "yogurt", "yoghurt", "whey", "casein", "ghee", "kefir", "cheddar", "mozzarella", "parmesan",
                       "ricotta", "feta", "brie", "gouda", "provolone", "buttermilk", "half-and-half", "creamer", "dairy", "queso", "paneer", "custard",
                       "alfredo"), DAIRY_SAFE, ("dairy-free", "dairy free", "non-dairy", "nondairy", "vegan", "plant-based")),
    "gluten": Allergen(("gluten", "wheat", "celiac", "coeliac"),
                       ("wheat", "flour", "bread", "pasta", "spaghetti", "penne", "macaroni", "noodle", "couscous", "barley", "rye", "bulgur", "seitan",
                        "tortilla", "bagel", "pita", "cracker", "crouton", "breadcrumb", "panko", "semolina", "farro", "spelt", "soy sauce", "teriyaki",
                        "gluten", "muffin", "bun", "pizza", "pastry", "cookie", "cake", "pancake", "waffle"),
                       ("buckwheat", "rice noodle", "rice flour", "almond flour", "coconut flour", "corn tortilla", "corn flour", "cornflour",
                        "rice paper", "rice cake"), ("gluten-free", "gluten free", "wheat-free", "gf")),
    "egg": Allergen(("egg", "eggs"), ("egg", "mayonnaise", "mayo", "meringue", "aioli"), (), ("egg-free", "eggless", "vegan")),
    "soy": Allergen(("soy", "soya", "soybean", "soybeans"), ("soy", "soya", "soybean", "tofu", "edamame", "tempeh", "miso", "tamari"), (), ("soy-free",)),
    "peanut": Allergen(("peanut", "peanuts", "groundnut", "groundnuts"), ("peanut", "groundnut", "satay"), (), ("peanut-free",)),
    "tree nuts": Allergen(("tree nut", "tree nuts", "nut", "nuts"),
                          ("almond", "walnut", "cashew", "pecan", "pistachio", "hazelnut", "macadamia", "brazil nut", "pine nut", "chestnut", "praline",
                           "marzipan", "nut", "pesto", "nutella"), ("water chestnut",), ("nut-free",)),
    "fish": Allergen(("fish",), ("fish", "salmon", "tuna", "cod", "tilapia", "sardine", "anchovy", "trout", "halibut", "mackerel", "pollock", "catfish",
                                 "haddock", "sea bass", "snapper", "swordfish", "mahi", "worcestershire"), (), ("fish-free",)),
    "shellfish": Allergen(("shellfish", "crustacean", "crustaceans", "mollusc", "molluscs", "mollusk", "mollusks"),
                          ("shellfish", "shrimp", "prawn", "crab", "lobster", "crayfish", "crawfish", "scallop", "clam", "mussel", "oyster", "squid",
                           "calamari", "octopus"), ("oyster mushroom",)),
    "sesame": Allergen(("sesame",), ("sesame", "tahini", "hummus", "halva", "benne"), (), ("sesame-free",)),
}


def _word(term: str) -> str:
    """A whole word or phrase, singular or plural: berry and berries, anchovy and anchovies, tomato and tomatoes."""
    t = re.escape(term)
    if term.endswith("y"):
        t = re.escape(term[:-1]) + "(?:y|ies)"
    return rf"\b{t}(?:s|es)?\b"


@dataclass(frozen=True)
class Allergy:
    said: str  # as the user wrote it, for messages
    pattern: re.Pattern
    safe: tuple[str, ...]
    free: tuple[str, ...]

    def hit(self, name: str) -> bool:
        text = " " + name.lower() + " "
        if any(re.search(rf"(?<![a-z]){re.escape(f)}(?![a-z])", text) for f in self.free):
            return False
        for s in self.safe:
            text = re.sub(_word(s), " ", text)
        return bool(self.pattern.search(text))


def _singular(phrase: str) -> str:
    for end, to in (("ies", "y"), ("oes", "o"), ("ches", "ch"), ("shes", "sh"), ("sses", "ss")):
        if phrase.endswith(end):
            return phrase[: -len(end)] + to
    return phrase[:-1] if phrase.endswith("s") and not phrase.endswith("ss") else phrase


def allergies(text: str) -> list[Allergy]:
    """The user's allergies as matchers. Known groups get their foods; anything else is matched as written."""
    out = []
    if " ".join(text.lower().split()).strip(" .!") in NO_ALLERGY:
        return out
    for phrase in re.split(r"[,;/\n]|\band\b|&|\bor\b", text.lower()):
        phrase = " ".join(re.sub(r"\b(allerg(y|ic|ies)( to)?|intoleran(t|ce)( to)?|severe|mild)\b", " ", phrase).split()).strip(" .!")
        if phrase in NO_ALLERGY or len(phrase) < 3:
            continue
        has = lambda *words: any(re.search(_word(w), phrase) for w in words)  # noqa: E731
        if has("peanut", "groundnut"):
            groups = ["peanut"]
        elif has(*ALLERGENS["shellfish"].words):
            groups = ["shellfish"]
        elif phrase in ("nut", "nuts"):
            groups = ["tree nuts", "peanut"]  # most people mean both
        else:
            groups = [k for k, a in ALLERGENS.items() if has(*a.words)]
        for k in groups:
            g = ALLERGENS[k]
            out.append(Allergy(phrase, re.compile("|".join(_word(t) for t in g.terms)), g.safe, g.free))
        if not groups:
            out.append(Allergy(phrase, re.compile(_word(_singular(phrase))), (), (f"{phrase}-free", f"{_singular(phrase)}-free")))
    return out


# --- a draft into a plan ----------------------------------------------------------------------------------
@dataclass
class Problem:
    kind: str  # broken | allergy | count | budget | other: the order a candidate is judged in
    text: str  # for the model, precise enough to act on
    user: str = ""  # for the warnings, if it stays


def from_draft(d: ShoppingDraft, preferred: list[str]) -> tuple[dict, list[Problem]]:
    """The draft as stored products and meals, with anything it can't mean taken out and said so."""
    probs: list[Problem] = []
    products: dict[str, dict] = {}
    keys: dict[str, str] = {}  # the model's key, as written and slugged, to ours
    names: dict[str, str] = {}
    for p in d.products:
        key = slug(p.key) or slug(p.name)
        name = " ".join(p.name.split())[:80] or key.replace("-", " ").capitalize()
        if not key:
            probs.append(Problem("broken", f"A product has no key: {p.name!r}."))
            continue
        if key.startswith("own-"):
            key = f"p-{key}"  # own- is for the user's own items
        if key in products:
            probs.append(Problem("broken", f"Two products have the key '{key}'. Keys must be unique."))
            continue
        price = cents(p.price_usd) if p.price_usd > 0 else None
        if not math.isfinite(p.size) or p.size <= 0:
            probs.append(Problem("broken", f"Product '{key}' has size {p.size:g}; give how much one pack holds, above 0.",
                                 f"{name} was left out: its pack size didn't make sense."))
            continue
        if price is None or price <= 0:
            probs.append(Problem("broken", f"Product '{key}' has price {p.price_usd:g}; give the shelf price of one pack, above 0.",
                                 f"{name} was left out: it had no price."))
            continue
        if (n := norm_name(name)) in names:
            probs.append(Problem("other", f"Products '{names[n]}' and '{key}' are both called {name!r}. Use one product for it."))
        names[n] = key
        products[key] = {"name": name, "aisle": p.aisle, "container": p.container.strip()[:30], "size": p.size, "unit": p.unit,
                         "price_cents": price, "at_home": p.at_home}
        keys[p.key] = keys[slug(p.key)] = key
    meals = []
    for m in d.meals:
        name = " ".join(m.name.split())[:80] or "Meal"
        if not m.ingredients:
            probs.append(Problem("broken", f"Meal {name!r} has no ingredients.", f"{name} was left out: it had no ingredients."))
            continue
        ingredients = []
        for i in m.ingredients:
            key = keys.get(i.product) or keys.get(slug(i.product))
            if not key:
                probs.append(Problem("broken", f"Meal {name!r} uses product '{i.product}', which isn't in products. Add it or use an existing key.",
                                     f"Something in {name} was left off the list. Check the recipe."))
            elif not math.isfinite(i.amount) or i.amount <= 0:
                probs.append(Problem("broken", f"Meal {name!r} has amount {i.amount:g} of '{key}'. Give the amount for one portion, above 0.",
                                     f"{products[key]['name']} in {name} was left out: its amount didn't make sense."))
            else:
                ingredients.append({"product": key, "amount": i.amount, "unit": i.unit})
        if not ingredients:
            continue
        if m.times < 1:
            probs.append(Problem("count", f"Meal {name!r} has times {m.times}. Every meal is eaten at least once; leave it out instead."))
        pref = m.preferred if m.preferred is not None and 1 <= m.preferred <= len(preferred) else None
        safe = lambda x: x if math.isfinite(x) and 0 <= x <= 5000 else 0  # noqa: E731
        meals.append({"id": f"m-{uuid.uuid4().hex[:10]}", "name": name, "slot": m.slot, "times": min(max(m.times, 1), 14),
                      "preferred": preferred[pref - 1] if pref else None, "how": m.how.strip()[:300], "kcal": safe(m.kcal),
                      "protein_g": min(safe(m.protein_g), 500), "ingredients": ingredients})
    used = {i["product"] for m in meals for i in m["ingredients"]}
    plan = {"summary": d.summary.strip()[:300], "notes": [n.strip()[:300] for n in d.notes if n.strip()][:3],
            "products": {k: v for k, v in products.items() if k in used}, "meals": meals,
            "issues": [p.user for p in probs if p.user][:5]}
    return plan, probs


def new_body(prefs: ShoppingPrefs) -> dict:
    return {"budget_cents": prefs.budget_cents, "people": prefs.people, "asked": {s: getattr(prefs, ASKED[s]) for s in SLOTS},
            "preferred": list(prefs.preferred), "summary": "", "notes": [], "issues": [], "products": {}, "meals": [],
            "state": {}, "own": [], "edits": [], "rev": 0}


# --- working it out ----------------------------------------------------------------------------------------
def price_key(name: str, unit: str, size: float) -> tuple[str, str, float]:
    kind, amount = base(size, unit)
    return norm_name(name), kind, round(amount, 1)


def known_prices(conn: sqlite3.Connection) -> dict[tuple, dict]:
    return {(r["name"], r["unit"], r["size"]): dict(r) for r in conn.execute("SELECT * FROM shopping_prices ORDER BY updated_at")}


def remember_price(conn: sqlite3.Connection, p: dict, price: int | None) -> None:
    """The user's price for this product and pack, for every list. None forgets it. Inside the caller's transaction."""
    k = price_key(p["name"], p["unit"], p["size"])
    if price is None:
        conn.execute("DELETE FROM shopping_prices WHERE name = ? AND unit = ? AND size = ?", k)
    else:
        conn.execute("INSERT OR REPLACE INTO shopping_prices VALUES (?,?,?,?,?,?)",
                     (*k, price, f"{p['name']}, {pack_label(p['size'], p['unit'], p['container'])}", now()))


@dataclass
class Line:
    key: str
    product: dict
    need: float  # base units, the part that converts
    mismatch: bool  # some of it couldn't be converted
    suggested: int
    packs: int
    price: int
    yours: bool
    at_home: bool
    meals: list[str]

    @property
    def cost(self) -> int:
        return 0 if self.at_home else self.packs * self.price


def lines(body: dict, prices: dict) -> list[Line]:
    """Every product a meal that is on uses, with what to buy. Products of meals that are off stay stored, not shown."""
    out = []
    for key, p in body["products"].items():
        kind, size = base(p["size"], p["unit"])
        need, mismatch, used = 0.0, False, []
        for m in body["meals"]:
            mine = [i for i in m["ingredients"] if i["product"] == key]
            if not mine or m["times"] <= 0:
                continue
            used.append(m["name"])
            for i in mine:
                k, amount = base(i["amount"], i["unit"])
                if k == kind:
                    need += amount * m["times"] * body["people"]
                else:
                    mismatch = True
        if not used:
            continue
        suggested = max(packs_for(need, size), 1 if mismatch else 0)
        st = body["state"].get(key, {})
        mine_price = prices.get(price_key(p["name"], p["unit"], p["size"]))
        at_home = st.get("at_home") if st.get("at_home") is not None else p["at_home"]
        out.append(Line(key, p, need, mismatch, suggested, st.get("packs") or suggested, mine_price["price_cents"] if mine_price else p["price_cents"],
                        bool(mine_price), at_home, list(dict.fromkeys(used))))
    return out


def total(body: dict, ls: list[Line]) -> int:
    return sum(x.cost for x in ls) + sum(o["packs"] * o["price_cents"] for o in body["own"] if not o["at_home"] and o["price_cents"] is not None)


def slot_counts(body: dict) -> dict[str, int]:
    return {s: sum(m["times"] for m in body["meals"] if m["slot"] == s) for s in SLOTS}


def problems(body: dict, ls: list[Line], allergy: list[Allergy], free_slots: set[str] = frozenset(), free_preferred: set[str] = frozenset(),
             budget: bool = True) -> list[Problem]:
    """Everything wrong with a plan, for the model and, minus the budget, for the warnings."""
    out: list[Problem] = []
    have, asked = slot_counts(body), body["asked"]
    for s in SLOTS:
        if s in free_slots or have[s] == asked[s]:
            continue
        label = ASKED[s].capitalize()
        names = [m["name"] for m in body["meals"] if m["slot"] == s and m["times"] > 0]
        if asked[s] == 0:
            out.append(Problem("count", f"{label} weren't asked for, so remove these meals: {', '.join(names)}.",
                               f"{label} weren't asked for, but the plan has {have[s]}."))
        else:
            out.append(Problem("count", f"{label}: the meals' times add up to {have[s]}, but exactly {asked[s]} are needed. Change `times` so they add up to {asked[s]}.",
                               f"{label}: the plan covers {have[s]} of the {asked[s]} you asked for."))
    used = {m["preferred"] for m in body["meals"] if m["preferred"]}
    want = [p for p in body["preferred"] if p not in free_preferred]
    missing = [p for p in want if p not in used]
    short = min(len(want), sum(asked.values())) - (len(want) - len(missing))  # as many as there are meals for
    if short > 0:
        nums = ", ".join(f"{body['preferred'].index(p) + 1} ({p})" for p in missing)
        how = "Use each at least once" if short == len(missing) else f"Use {short} more of them"
        out.append(Problem("count", f"These preferred meals aren't in the plan: {nums}. {how} and set `preferred` to its number.",
                           f"Not in the plan: {', '.join(missing)}."))
    on = [m for m in body["meals"] if m["times"] > 0]
    for m in on:
        for i in m["ingredients"]:
            p = body["products"][i["product"]]
            kind, amount = base(i["amount"], i["unit"])
            pkind = UNITS[p["unit"]][0]
            if kind != pkind:
                out.append(Problem("other", f"Meal {m['name']!r} gives {p['name']} in {i['unit']}, but the product is sold by {KIND_WORD[pkind]} "
                                            f"({p['unit']}). Give the amount by {KIND_WORD[pkind]}.",
                                   f"Check how much {p['name']} to buy: an amount in {m['name']} couldn't be converted."))
            elif amount > TOO_MUCH[kind]:
                shown = f"{num(amount / 1000)} {'kg' if kind == 'g' else 'L'}" if kind != "each" else f"{num(amount)}"
                out.append(Problem("other", f"Meal {m['name']!r} uses {shown} of {p['name']} in one portion, which is too much. Amounts are for one portion for one person.",
                                   f"Check the amount of {p['name']} in {m['name']}: {shown} a portion looks too much."))
    if allergy:
        names = [(x.product["name"], f"{x.product['name']} may contain") for x in ls] + [(m["name"], f"{m['name']} (a meal) may contain") for m in on]
        names += [(o["name"], f"{o['name']}, your own item, may contain") for o in body["own"]]
        for name, says in names:
            hit = list(dict.fromkeys(a.said for a in allergy if a.hit(name)))
            if hit:
                out.append(Problem("allergy", f"{name!r} may contain {' or '.join(hit)}, which the user is allergic to. Replace it.",
                                   f"{says} {' or '.join(hit)}."))
    if budget and (t := total(body, ls)) > body["budget_cents"]:
        top = sorted((x for x in ls if x.cost), key=lambda x: -x.cost)[:4]
        own = total({"own": body["own"]}, [])
        out.append(Problem("budget", f"The list costs {money(t)}, {money(t - body['budget_cents'])} over the {money(body['budget_cents'])} budget. "
                                     "Most expensive: " + "; ".join(f"{x.product['name']} {x.packs} x {money(x.price)} = {money(x.cost)}" for x in top)
                                     + (f". The user's own items add {money(own)}, which can't change" if own else "")
                                     + ". Choose cheaper foods or share ingredients between meals, but keep the portions."))
    return out


def rank(ps: list[Problem]) -> tuple:
    kinds = {p.kind for p in ps}
    return ("broken" in kinds, "allergy" in kinds, "count" in kinds, "budget" in kinds, len(ps))


def view(conn: sqlite3.Connection, row: sqlite3.Row, units: str, allergy_text: str) -> ShoppingList:
    body = json.loads(row["body"])
    ls = lines(body, known_prices(conn))
    allergy = allergies(allergy_text)
    on = [m for m in body["meals"] if m["times"] > 0]
    warnings = [p.user for p in problems(body, ls, allergy, budget=False)] + body["issues"]
    if allergy:
        warnings.insert(0, f"You listed {', '.join(dict.fromkeys(a.said for a in allergy))}. Check every label: packaged food can contain them.")
    meals = [ShoppingMeal(id=m["id"], name=m["name"], slot=m["slot"], times=m["times"], preferred=bool(m["preferred"]), how=m["how"], kcal=m["kcal"],
                          protein_g=m["protein_g"],
                          ingredients=[f"{show(base(i['amount'], i['unit'])[1], base(i['amount'], i['unit'])[0], units)} {body['products'][i['product']]['name']}"
                                       for i in m["ingredients"]])
             for m in sorted(body["meals"], key=lambda m: SLOTS.index(m["slot"]))]
    items = [ShoppingItem(id=x.key, name=x.product["name"], aisle=x.product["aisle"], pack=pack_label(x.product["size"], x.product["unit"], x.product["container"]),
                          need=show(x.need, UNITS[x.product["unit"]][0], units) if x.need > 0 else "", packs=x.packs, suggested_packs=x.suggested,
                          price_cents=x.price, price_is_yours=x.yours, checked=bool(body["state"].get(x.key, {}).get("checked")), at_home=x.at_home,
                          own=False, meals=x.meals,
                          note="Some of what the meals use couldn't be worked out in this pack's unit. Check how much you need." if x.mismatch else "")
             for x in ls]
    items += [ShoppingItem(id=o["id"], name=o["name"], aisle=o["aisle"], pack="", need="", packs=o["packs"], suggested_packs=None, price_cents=o["price_cents"],
                           price_is_yours=o["price_cents"] is not None, checked=o["checked"], at_home=o["at_home"], own=True, meals=[]) for o in body["own"]]
    items.sort(key=lambda i: (AISLES.index(i.aisle), i.name.lower()))
    buy = [i for i in items if not i.at_home]
    return ShoppingList(id=row["id"], date=row["date"], created_at=row["created_at"], budget_cents=body["budget_cents"], people=body["people"],
                        total_cents=total(body, ls), unpriced=sum(i.price_cents is None for i in buy), estimated=sum(not i.own and not i.price_is_yours for i in buy),
                        kcal_per_day=half_up(sum(m["kcal"] * m["times"] for m in on) / 7), protein_per_day=half_up(sum(m["protein_g"] * m["times"] for m in on) / 7),
                        summary=body["summary"], notes=body["notes"], warnings=list(dict.fromkeys(warnings)), meals=meals, items=items)


# --- storage ---------------------------------------------------------------------------------------------------
def row(conn: sqlite3.Connection, lid: str) -> sqlite3.Row | None:
    return conn.execute("SELECT * FROM shopping_lists WHERE id = ?", (lid,)).fetchone()


def latest(conn: sqlite3.Connection) -> sqlite3.Row | None:
    return conn.execute("SELECT * FROM shopping_lists ORDER BY created_at DESC, rowid DESC LIMIT 1").fetchone()


def insert(conn: sqlite3.Connection, lid: str, day: str, body: dict) -> None:
    """A second insert of the same id (a retry that also finished) keeps the first."""
    conn.execute("INSERT OR IGNORE INTO shopping_lists VALUES (?,?,?,?)", (lid, day, now(), json.dumps(body)))
    conn.commit()


@contextmanager
def editing(conn: sqlite3.Connection, lid: str) -> Iterator[dict]:
    """Read, change and write one list under the write lock, so two requests can't lose each other's change."""
    conn.execute("BEGIN IMMEDIATE")
    try:
        r = row(conn, lid)
        if not r:
            raise LookupError("No such shopping list.")
        body = json.loads(r["body"])
        yield body
        conn.execute("UPDATE shopping_lists SET body = ? WHERE id = ?", (json.dumps(body), lid))
        conn.commit()
    except BaseException:
        conn.rollback()
        raise
