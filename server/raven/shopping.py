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
from decimal import ROUND_FLOOR, ROUND_HALF_UP, Decimal, InvalidOperation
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
# What a model's number may be, in g, ml or each: anything outside is a mistake, not a big pack.
SIZE_OK = {"g": (1, 25_000), "ml": (1, 25_000), "each": (1, 500)}
AMOUNT_OK = {"g": (0.01, 10_000), "ml": (0.01, 10_000), "each": (0.01, 100)}
MAX_PRICE = 100_000  # cents, one pack
COUNT_WORDS = {"each", "ea", "ct", "count", "pc", "pcs", "piece", "pieces", "unit", "units", "loose", "single"}
FRACTIONS = ((1 / 4, "1/4"), (1 / 3, "1/3"), (1 / 2, "1/2"), (2 / 3, "2/3"), (3 / 4, "3/4"))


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
    return int(Decimal(repr(x)).quantize(Decimal(1), ROUND_HALF_UP)) if math.isfinite(x) else 0


def packs_for(need: float, size: float) -> int:
    """Packs that cover `need`. The tolerance keeps float noise (3 x 0.1 against 0.3) from buying one more."""
    if not (math.isfinite(need) and need > 0):
        return 0
    if not (math.isfinite(size) and size > 0):
        return 1
    n = need / size
    return min(max(1, math.ceil(n - 1e-6 * max(1.0, n))), 10**9) if math.isfinite(n) else 10**9


def slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")[:60]


def norm_name(text: str) -> str:
    return " ".join(re.sub(r"[^a-z0-9 ]+", " ", text.lower()).split())


def money(c: int) -> str:
    return f"${c // 100:,}.{c % 100:02d}"


def _dec(x: float, dp: int, how=ROUND_HALF_UP) -> Decimal:
    return Decimal(repr(x)).quantize(Decimal(1).scaleb(-dp), how)


def _text(d: Decimal) -> str:
    return f"{d.normalize():,f}"


def _dp(x: float) -> int:
    """The decimals `num` shows: none from 10, one from 1, else two significant figures."""
    return 0 if x >= 10 else 1 if x >= 1 else 1 - math.floor(math.log10(x))


def num(x: float) -> str:
    """Readable and never 0 for something there: 453, 12, 1.4, 0.25, 0.06."""
    if not math.isfinite(x) or x <= 0:
        return "0"
    return _text(_dec(x, _dp(x)))


def _val(text: str) -> float:
    return float(text.replace(",", ""))


def count(x: float) -> str:
    """A number of things, as a cook says it: 1, 1/3, 1 1/2, else a decimal."""
    whole, part = divmod(x, 1) if math.isfinite(x) and x > 0 else (0, 0)
    if whole and (part < 0.02 or part > 0.98):
        return f"{int(whole + (part > 0.98)):,}"
    for f, s in FRACTIONS:
        if abs(part - f) < 0.02:
            return f"{int(whole)} {s}" if whole else s
    return num(x)


def show(amount: float, kind: str, units: str) -> str:
    """An amount in g, ml or each, in the user's units at a sensible size. The unit is picked after rounding: 999.6 g is 1 kg."""
    if kind == "each":
        return count(amount)
    if units == "us":
        if kind == "g":
            oz = num(amount / UNITS["oz"][1])
            if _val(oz) < 0.25:
                return f"{num(amount)} g"  # a pinch reads better in grams than as 0.056 oz
            return f"{oz} oz" if _val(oz) < 16 else f"{num(amount / UNITS['lb'][1])} lb"
        for unit, up in (("tsp", 3), ("tbsp", 4), ("cup", 4), ("qt", 4), ("gal", None)):
            n = num(amount / UNITS[unit][1])
            if up is None or _val(n) < up:
                break
        return f"{n} {'cups' if unit == 'cup' and _val(n) > 1 else unit}"
    n = num(amount)
    if kind == "g":
        return f"{n} g" if _val(n) < 1000 else f"{num(amount / 1000)} kg"
    return f"{n} ml" if _val(n) < 1000 else f"{num(amount / 1000)} L"


def size_text(size: float) -> str:
    """A pack size as printed on the shelf: 16.9, 0.5, 1,000; never 0 or 1e+06."""
    if not math.isfinite(size) or size <= 0:
        return "0"
    d = _dec(size, 2)
    return _text(d) if d else num(size)


def need_text(need: float, p: dict, packs: int) -> str:
    """What the meals use, in the pack's own unit, so it can be held against the pack: '58 fl oz' for a 64 fl oz jug.
    Never more than `packs` packs hold, and never so rounded that it looks like fewer packs would do."""
    unit, size = p["unit"], p["size"]
    x = need / UNITS[unit][1]
    lo, hi = (packs - 1) * Decimal(repr(size)), packs * Decimal(repr(size))
    shown = size_text(size)
    start = max(_dp(x), len(shown.split(".")[1]) if "." in shown else 0)
    x = min(Decimal(repr(x)), hi)  # what's over is the float noise packs_for allows for
    for dp in range(start, start + 6):
        d = x.quantize(Decimal(1).scaleb(-dp), ROUND_HALF_UP)
        if d > hi:
            d = x.quantize(Decimal(1).scaleb(-dp), ROUND_FLOOR)
        if lo < d:
            break
    word = "" if unit == "each" else SHOW_UNIT.get(unit, "cups" if unit == "cup" and d > 1 else unit)
    return f"{_text(d)} {word}".strip()


def pack_label(size: float, unit: str, container: str) -> str:
    """'2 lb bag', '18 ct carton', '32 fl oz carton'. Loose items sold one at a time are just 'each'."""
    n, container = size_text(size), container.strip().lower()  # as printed on the shelf: 16.9 fl oz, not 17
    if unit == "each":
        container = "" if container in COUNT_WORDS else container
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
    free: tuple[str, ...] = ()  # in the same part of a name ('with', 'and' start another), it's made without it


CHEESES = ("cheddar", "mozzarella", "parmesan", "parmigiano", "ricotta", "feta", "brie", "camembert", "gouda", "edam", "provolone", "halloumi",
           "burrata", "mascarpone", "gruyere", "emmental", "emmentaler", "havarti", "manchego", "pecorino", "asiago", "gorgonzola", "roquefort",
           "stilton", "colby", "monterey jack", "pepper jack", "fontina", "muenster", "cotija", "queso", "paneer", "labneh", "quark", "skyr",
           "raclette", "stracciatella", "chevre", "boursin")
ALLERGENS = {
    "dairy": Allergen(("dairy", "milk", "lactose", "cheese", "casein", "whey"),
                      ("milk", "cheese", "butter", "cream", "yogurt", "yoghurt", "whey", "casein", "ghee", "kefir", "buttermilk", "half and half",
                       "creamer", "dairy", "custard", "alfredo", "tzatziki", "raita", "pesto", "ranch", "gelato", "creme fraiche", "bechamel",
                       "butterscotch", "milkshake", "latte", "lassi", "pizza", "lasagna", "lasagne", "quesadilla", "caesar", "brioche", "croissant",
                       "korma", *CHEESES),
                      ("coconut milk", "almond milk", "oat milk", "soy milk", "rice milk", "cashew milk", "hemp milk", "plant milk", "pea milk",
                       "peanut butter", "almond butter", "cashew butter", "nut butter", "sunflower butter", "seed butter", "cocoa butter",
                       "apple butter", "butter beans", "butter bean", "butter lettuce", "butternut", "buttercup", "cream of tartar",
                       "coconut cream", "coconut yogurt", "oat yogurt", "soy yogurt", "almond yogurt", "cashew yogurt"),
                      ("dairy free", "non dairy", "nondairy", "vegan", "plant based")),
    "gluten": Allergen(("gluten", "wheat", "celiac", "coeliac"),
                       ("wheat", "flour", "bread", "pasta", "spaghetti", "penne", "macaroni", "fettuccine", "linguine", "lasagna", "lasagne",
                        "rigatoni", "fusilli", "farfalle", "rotini", "ziti", "orzo", "tortellini", "ravioli", "gnocchi", "noodle", "ramen", "udon",
                        "soba", "lo mein", "chow mein", "couscous", "barley", "rye", "bulgur", "seitan", "freekeh", "spelt", "farro", "kamut",
                        "einkorn", "durum", "semolina", "tortilla", "wrap", "bagel", "pita", "naan", "sourdough", "baguette", "ciabatta",
                        "focaccia", "brioche", "challah", "croissant", "matzo", "cracker", "graham", "crouton", "breadcrumb", "panko", "stuffing",
                        "pretzel", "biscuit", "muffin", "bun", "pizza", "pastry", "pie", "cookie", "cake", "pancake", "waffle", "crepe",
                        "dumpling", "empanada", "tempura", "katsu", "schnitzel", "malt", "malted", "beer", "soy sauce", "teriyaki", "hoisin",
                        "gluten", "baklava"),
                       ("buckwheat", "rice noodle", "glass noodle", "zucchini noodle", "kelp noodle", "shirataki noodle", "sweet potato noodle",
                        "rice vermicelli", "rice pasta", "chickpea pasta", "lentil pasta", "corn pasta", "rice flour", "almond flour",
                        "coconut flour", "oat flour", "chickpea flour", "buckwheat flour", "tapioca flour", "potato flour", "cassava flour",
                        "sorghum flour", "teff flour", "quinoa flour", "millet flour", "arrowroot flour", "corn flour", "cornflour",
                        "corn tortilla", "lettuce wrap", "rice paper", "rice cake", "spaghetti squash", "root beer", "ginger beer"),
                       ("gluten free", "wheat free", "gf")),
    "egg": Allergen(("egg", "eggs"), ("egg", "eggnog", "mayonnaise", "mayo", "meringue", "aioli", "custard", "frittata", "quiche", "omelet",
                                      "omelette", "hollandaise", "bearnaise", "carbonara", "shakshuka", "french toast", "brioche", "challah",
                                      "pancake", "waffle", "caesar", "souffle", "pavlova", "macaron"),
                    (), ("egg free", "eggless", "vegan")),
    "soy": Allergen(("soy", "soya", "soybean", "soybeans"), ("soy", "soya", "soybean", "tofu", "edamame", "tempeh", "miso", "tamari", "natto",
                                                              "shoyu", "teriyaki", "hoisin", "ponzu", "bean curd", "yuba", "tvp"), (), ("soy free",)),
    "peanut": Allergen(("peanut", "peanuts", "groundnut", "groundnuts"), ("peanut", "groundnut", "monkey nut", "satay", "mixed nut",
                                                                          "trail mix", "pad thai", "kung pao", "gado gado"), (), ("peanut free",)),
    "tree nuts": Allergen(("tree nut", "tree nuts"),
                          ("almond", "walnut", "cashew", "pecan", "pistachio", "hazelnut", "macadamia", "brazil nut", "pine nut", "chestnut", "praline",
                           "marzipan", "nougat", "frangipane", "gianduja", "baklava", "macaron", "nut", "pesto", "nutella", "trail mix"),
                          ("water chestnut", "chestnut mushroom"), ("nut free", "tree nut free")),
    "fish": Allergen(("fish", "seafood"), ("fish", "salmon", "tuna", "cod", "tilapia", "sardine", "anchovy", "trout", "halibut", "mackerel", "pollock",
                                           "catfish", "haddock", "bass", "snapper", "swordfish", "mahi", "herring", "whitefish", "branzino", "flounder",
                                           "sole", "carp", "perch", "grouper", "eel", "roe", "caviar", "lox", "kipper", "bonito", "katsuobushi",
                                           "dashi", "surimi", "sushi", "furikake", "worcestershire", "caesar"), (), ("fish free",)),
    "shellfish": Allergen(("shellfish", "crustacean", "crustaceans", "mollusc", "molluscs", "mollusk", "mollusks", "seafood",
                           "shrimp", "prawn", "scampi", "crab", "lobster", "crayfish", "clam", "mussel", "oyster", "scallop"),  # one often means the rest
                          ("shellfish", "shrimp", "prawn", "crab", "lobster", "langoustine", "crayfish", "crawfish", "scampi", "krill", "scallop",
                           "clam", "mussel", "oyster", "cockle", "whelk", "abalone", "squid", "calamari", "octopus", "escargot", "seafood"),
                          ("oyster mushroom",), ("shellfish free",)),
    "sesame": Allergen(("sesame",), ("sesame", "tahini", "hummus", "halva", "halvah", "benne", "baba ganoush", "baba ghanoush", "baba ghanouj",
                                     "everything bagel", "furikake", "za'atar", "zaatar", "za atar", "gomasio", "dukkah"), (), ("sesame free",)),
}
# Words a user writes around an allergy, not the allergy itself.
LEAD_INS = re.compile(r"\b(?:i'?m|i am|i have|i've got|i've|i get|i react to|i (?:can'?t|cannot|don'?t|do not) (?:eat|have|tolerate)|"
                      r"can'?t (?:eat|have)|cannot (?:eat|have)|my|allerg(?:y|ic|ies)|sensitiv(?:e|ity|ities)|intoleran(?:t|ce|ces)|"
                      r"(?:i )?breaks? out (?:from|in hives from)|avoid(?:s|ing)?|severe(?:ly)?|mild(?:ly)?|anaphyla(?:xis|ctic)|disease|reactions?|to|also|very|really|extremely|"
                      r"highly|all|any|kinds? of|types? of|of|a|an|the|too)\b")
NONE_WORDS = re.compile(r"(?:no|none|nil|nothing|n/?a|nkda|nka|nkfa|not|known|food|drug|real|other|at all|allerg(?:y|ies)|"
                        r"intoleranc(?:e|es)|whatsoever|anything|that i know of|i'?m|i am|i have|i've|we have|there are|-|[\s.,!;:])*")
EXCEPT = re.compile(r"\b(?:except(?: for)?|but|apart from|other than|besides|aside from)\b")
EFFECT = re.compile(r"\b(?:gives?|makes?|causes?|triggers?)\b")
SEGMENT = re.compile(r"\b(?:with|and|plus|on|topped)\b|[&+;()]")  # parts of a food's name


def _plain(text: str) -> str:
    return " " + " ".join(re.sub(r"[-‐–_/]", " ", text.lower().replace("’", "'")).split()) + " "


def _word(term: str) -> str:
    """A whole word or phrase, singular or plural: berry and berries, anchovy and anchovies, tomato and tomatoes."""
    t = re.escape(term)
    if term.endswith("y"):
        t = re.escape(term[:-1]) + "(?:y|ie|i)"  # "chilies" comes here as chily, and has to find chili; "cookies" cookie
    return rf"\b{t}(?:s|es)?\b"


@dataclass(frozen=True)
class Allergy:
    said: str  # as the user wrote it, for messages
    pattern: re.Pattern
    safe: tuple[str, ...]
    free: tuple[str, ...]

    def hit(self, name: str) -> bool:
        return bool(self.found(name))

    def found(self, name: str) -> list[str]:
        """The words in it that may mean this allergen."""
        text, out = _plain(name), []
        for s in sorted(self.safe, key=len, reverse=True):  # 'buckwheat flour' before 'buckwheat'
            text = re.sub(_word(s), " ", text)
        cuts = [(m.start(), m.end()) for m in SEGMENT.finditer(text)]
        for m in self.pattern.finditer(text):
            part = text[max((e for s, e in cuts if e <= m.start()), default=0):min((s for s, e in cuts if s >= m.end()), default=len(text))]
            if not any(re.search(rf"(?<![a-z']){re.escape(f)}(?![a-z])", part) for f in self.free):
                out.append(m.group())
        return out

    def named(self, text: str) -> bool:
        """The text mentions it at all, 'peanut-free' included."""
        return bool(self.pattern.search(_plain(text))) or f" {self.said} " in _plain(text)


def _singular(phrase: str) -> str:
    for end, to in (("ies", "y"), ("oes", "o"), ("ches", "ch"), ("shes", "sh"), ("sses", "ss")):
        if phrase.endswith(end):
            return phrase[: -len(end)] + to
    return phrase[:-1] if phrase.endswith("s") and not phrase.endswith("ss") else phrase


def _none(text: str) -> bool:
    return bool(NONE_WORDS.fullmatch(text.strip()))


def allergies(text: str) -> list[Allergy]:
    """The user's allergies as matchers, from whatever they wrote: 'I'm allergic to nuts and milk', 'peanuts + dairy', 'none'.
    Known groups get their foods, all that a phrase names; anything else is matched as written."""
    out: dict[tuple, Allergy] = {}
    t = " ".join(text.lower().replace("’", "'").split())
    if (m := EXCEPT.search(t)) and _none(t[:m.start()]):
        t = t[m.end():]  # 'no allergies except peanuts'
    elif _none(t):
        return []
    for phrase in re.split(r"[,;/\n.+&()]|\b(?:and|or|plus|with|but)\b", t):
        phrase = EFFECT.split(phrase)[0]  # 'strawberries give me hives'
        phrase = re.sub(r"^(?:no|not|never)\b(?! known| food| drug)", "", " ".join(LEAD_INS.sub(" ", phrase).split())).strip(" .!?:'\"-*")
        if _none(phrase) or len(phrase) < 3:
            continue
        has = lambda *words: any(re.search(_word(w), phrase) for w in words)  # noqa: E731
        groups = [k for k, a in ALLERGENS.items() if has(*a.words)]
        if re.search(_word("nut"), re.sub(_word("tree nut"), " ", phrase)):
            groups += ["tree nuts", "peanut"]  # 'nuts' means both to most people; 'peanuts' and 'tree nuts' don't
        for k in dict.fromkeys(groups):
            g = ALLERGENS[k]
            out[(k, phrase)] = Allergy(phrase, re.compile("|".join(_word(t) for t in g.terms)), g.safe, g.free)
        if not groups:
            out[("", phrase)] = Allergy(phrase, re.compile(_word(_singular(phrase))), (), (f"{phrase} free", f"{_singular(phrase)} free"))
    return list(out.values())


IN_NOTES = re.compile(r"allerg|intoleran|anaphyla|coeliac|celiac|can'?t (?:eat|have)|cannot (?:eat|have)")


def list_allergies(profile_text: str, body: dict) -> list[Allergy]:
    """The profile's, plus any written in the list's own notes ("my girlfriend is allergic to shellfish")."""
    out = allergies(profile_text)
    for s in re.split(r"[.;!\n]", body.get("week", {}).get("notes", "").lower().replace("’", "'")):
        if IN_NOTES.search(s):
            about = re.split(r"(?:allergic|allergy|allergies|intolerant|intolerance|reacts?) to|(?:can'?t|cannot) (?:eat|have)", s)[-1]
            known = {w for g in ALLERGENS.values() for w in g.words}
            out += [a for a in allergies(about) if len(a.said.split()) <= 2 or any(re.search(_word(w), a.said) for w in known)]
    return list({(a.said, a.pattern.pattern): a for a in out}.values())


SAFE_CLAIM = re.compile(r"\b(?:free|safe|no|none|nothing|without|avoid(?:s|ed|ing)?|exclud(?:e|es|ed|ing)|left out|leaves? out|"
                        r"(?:does|do|did)(?:n'?t| not) (?:contain|include|use|have)|contains? no|not (?:in|used|included))\b")


def claims_safe(text: str, allergy: list[Allergy]) -> bool:
    """The text says or implies something is free of, or safe for, one of the user's allergens. The server never says that."""
    return bool(SAFE_CLAIM.search(_plain(text))) and any(a.named(text) for a in allergy)


# Figures the server works out and the app shows live. The model's own version of one is a guess, and goes stale.
FIGURE = re.compile(r"\$\s?\d|\d[\d,.]*\s*(?:k?cal\b|calories)|protein[^.]*\d|\d[^.]*protein", re.I)


# --- a draft into a plan ----------------------------------------------------------------------------------
@dataclass
class Problem:
    kind: str  # allergy | broken | other | count | budget: the order a candidate is judged in
    text: str  # for the model, precise enough to act on
    user: str = ""  # for the warnings, if it stays
    over: int = 0  # cents over the budget


def _ok(value: float, unit: str, bounds: dict) -> bool:
    kind, x = base(value, unit)
    lo, hi = bounds[kind]
    return lo <= x <= hi  # False for nan


def from_draft(d: ShoppingDraft, preferred: list[str], allergy: list[Allergy] = ()) -> tuple[dict, list[Problem]]:
    """The draft as stored products and meals, with anything it can't mean taken out and said so."""
    probs: list[Problem] = []
    products: dict[str, dict] = {}
    keys: dict[str, str] = {}  # the model's key, slugged, to ours
    names: dict[str, str] = {}
    twice: set[str] = set()
    for p in d.products:
        key = slug(p.key) or slug(p.name)
        name = " ".join(p.name.split())[:80] or key.replace("-", " ").capitalize()
        if not key:
            probs.append(Problem("broken", f"A product has no key: {p.name!r}."))
            continue
        if key.startswith("own-"):
            key = f"p-{key}"  # own- is for the user's own items
        if key in products or key in twice:
            probs.append(Problem("broken", f"Two products have the key '{key}'. Keys must be unique.",
                                 f"{name} was listed twice, so the meals that use '{key}' were left without it. Check them."))
            twice.add(key)
            products.pop(key, None)
            continue
        price = cents(p.price_usd)
        if not _ok(p.size, p.unit, SIZE_OK):
            probs.append(Problem("broken", f"Product '{key}' has size {p.size:g} {p.unit}; give how much one pack really holds, in `unit`.",
                                 f"{name} was left out: its pack size didn't make sense."))
            continue
        if price is None or not 0 < price <= MAX_PRICE:
            probs.append(Problem("broken", f"Product '{key}' has price {p.price_usd:g}; give the shelf price of one pack in US dollars, above 0.",
                                 f"{name} was left out: its price didn't make sense."))
            continue
        if (n := norm_name(name)) in names:
            probs.append(Problem("other", f"Products '{names[n]}' and '{key}' are both called {name!r}. Use one product for it."))
        names[n] = key
        products[key] = {"name": name, "aisle": p.aisle, "container": p.container.strip()[:30], "size": p.size, "unit": p.unit,
                         "price_cents": price, "at_home": p.at_home}
        keys[slug(p.key) or key] = key
    meals = []
    for m in d.meals:
        name = " ".join(m.name.split())[:80] or "Meal"
        if not m.ingredients:
            probs.append(Problem("broken", f"Meal {name!r} has no ingredients.", f"{name} was left out: it had no ingredients."))
            continue
        ingredients = []
        for i in m.ingredients:
            s = slug(i.product)
            key = keys.get(s) if s else None
            key = key if key in products else None  # an empty or doubled key means nothing
            if not key:
                probs.append(Problem("broken", f"Meal {name!r} uses product '{i.product}', which isn't one product in products. "
                                               "Add it or use an existing key.", f"Something in {name} was left off the list. Check the recipe."))
            elif not _ok(i.amount, i.unit, AMOUNT_OK):
                probs.append(Problem("broken", f"Meal {name!r} has amount {i.amount:g} {i.unit} of '{key}'. Give the amount for one portion.",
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
                      "preferred": preferred[pref - 1] if pref else None, "how": "" if claims_safe(m.how, allergy) else m.how.strip()[:300], "kcal": safe(m.kcal),
                      "protein_g": min(safe(m.protein_g), 500), "ingredients": ingredients})
    used = {i["product"] for m in meals for i in m["ingredients"]}
    said = [x.strip()[:300] for x in d.notes if x.strip() and not claims_safe(x, allergy) and not FIGURE.search(x)][:3]  # the server never says anything is safe
    plan = {"summary": "" if claims_safe(d.summary, allergy) or FIGURE.search(d.summary) else d.summary.strip()[:300], "notes": said,
            "products": {k: v for k, v in products.items() if k in used}, "meals": meals,
            "issues": list(dict.fromkeys(p.user for p in probs if p.user))[:5]}
    return plan, probs


def new_body(prefs: ShoppingPrefs) -> dict:
    return {"budget_cents": prefs.budget_cents, "people": prefs.people, "asked": {s: getattr(prefs, ASKED[s]) for s in SLOTS},
            "preferred": list(prefs.preferred), "summary": "", "notes": [], "issues": [], "products": {}, "meals": [],
            "week": {"store": prefs.store.strip(), "have": prefs.have.strip(), "notes": prefs.notes.strip(), "variety": prefs.variety},
            "state": {}, "own": [], "edits": [], "rev": 0, "changes": []}  # `changes`: what the last revision changed, in the server's words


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
    return sum(x.cost for x in ls) + own_total(body)


def own_total(body: dict) -> int:
    return sum(o["packs"] * o["price_cents"] for o in body["own"] if not o["at_home"] and o["price_cents"] is not None)


def slot_counts(body: dict) -> dict[str, int]:
    return {s: sum(m["times"] for m in body["meals"] if m["slot"] == s) for s in SLOTS}


def per_day(body: dict, what: str) -> float:
    return sum(m[what] * m["times"] for m in body["meals"] if m["times"] > 0) / 7


def whole_week(body: dict) -> bool:
    """Breakfast, lunch and dinner every day, so a day's total can be held against the target."""
    have = slot_counts(body)
    return all(have[s] >= 7 for s in ("breakfast", "lunch", "dinner"))


GLUE = {"and", "with", "the", "for", "from", "plus", "free", "low", "fat", "fresh", "frozen", "canned", "dried", "whole", "large", "small", "organic", "plain"}
HAVE = re.compile(r"\b(?:have|has|got|already|at home|on hand|left ?overs?|in (?:the|my|our) (?:pantry|fridge|freezer|cupboard|kitchen|house))\b")
NOT_HAVE = re.compile(r"\b(?:out of|ran out|run out|no more|no|don'?t have|do not have|haven'?t|need|needs|buy|without)\b")


def said_words(*texts: str) -> set[str]:
    return {_singular(w) for w in re.findall(r"[a-z]{3,}", " ".join(texts).lower())}


def have_words(text: str) -> set[str]:
    """The words of the parts of a request that say something is at home: "I have soy sauce", not "add soy sauce" or "I'm out of it"."""
    parts = re.split(r"[,.;!?\n]|\b(?:but|so|then)\b", text.lower().replace("’", "'"))
    return said_words(*(p for p in parts if HAVE.search(p) and not NOT_HAVE.search(p)))


def backed(name: str, said: set[str]) -> bool:
    """Something the user wrote names this product."""
    return bool(said & ({_singular(w) for w in norm_name(name).split()} - GLUE))


def check_home(names: list[str]) -> list[str]:
    return [f"Not on the list because it looks like you have it: {', '.join(names)}. Check you do."] if names else []


def claim_home(plan: dict, week: dict) -> None:
    """Food the model says is at home isn't bought, so it has to come from something the user wrote."""
    said = said_words(week["have"], week["notes"])
    unsure = []
    for p in plan["products"].values():
        if p["at_home"] and not said:
            p["at_home"] = False
        elif p["at_home"] and not backed(p["name"], said):
            unsure.append(p["name"])
    plan["issues"] += check_home(unsure)


def problems(body: dict, ls: list[Line], allergy: list[Allergy], free_slots: set[str] = frozenset(), free_preferred: set[str] = frozenset(),
             model: bool = True, kcal_target: int | None = None) -> list[Problem]:
    """Everything wrong with a plan: for the model (`model`), or for the user's warnings, which leave out the budget and include
    the user's own items, which the model can't change."""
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
    on = [m for m in body["meals"] if m["times"] > 0]
    used = {m["preferred"] for m in on if m["preferred"]}
    off = {m["preferred"] for m in body["meals"] if m["times"] <= 0 and m["preferred"]} - used  # the user turned it off
    want = [p for p in body["preferred"] if p not in free_preferred and p not in off]
    missing = [p for p in want if p not in used]
    short = min(len(want), sum(asked.values())) - (len(want) - len(missing))  # as many as there are meals for
    if short > 0:
        nums = ", ".join(f"{body['preferred'].index(p) + 1} ({p})" for p in missing)
        how = "Use each at least once" if short == len(missing) else f"Use {short} more of them"
        out.append(Problem("count", f"These preferred meals aren't in the plan: {nums}. {how} and set `preferred` to its number.",
                           f"Not in the plan: {', '.join(missing)}."))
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
        weight = [base(i["amount"], i["unit"]) for i in m["ingredients"]]
        if all(k != "each" for k, _ in weight) and m["kcal"] > 9.1 * sum(x for _, x in weight):  # nothing is denser than pure fat
            out.append(Problem("other", f"Meal {m['name']!r} says {m['kcal']:.0f} kcal a portion, more than its ingredients can hold. Fix the amounts or the kcal.",
                               f"The calories for {m['name']} don't fit its ingredients. Check the amounts."))
    if kcal_target and whole_week(body):
        day = per_day(body, "kcal")
        if not 0.85 * kcal_target <= day <= 1.15 * kcal_target:
            about = f"{half_up(day / 10) * 10:,}"
            out.append(Problem("other", f"The meals average {about} kcal a day per person, but the user's target is {kcal_target:,}. Change the portions "
                                        f"(amounts and each meal's kcal) so a day lands between {half_up(0.9 * kcal_target):,} and "
                                        f"{half_up(1.1 * kcal_target):,}. Don't fix it by buying pricier food.",
                               f"These meals average about {about} kcal a day. Your target is {kcal_target:,}."))
    if allergy:
        names = [(x.product["name"], f"{x.product['name']} may contain") for x in ls]
        if not model:
            names += [(o["name"], f"{o['name']}, your own item, may contain") for o in body["own"]]
        for name, says in names:
            hit = list(dict.fromkeys(a.said for a in allergy if a.hit(name)))
            if hit:
                out.append(Problem("allergy", f"{name!r} may contain {' or '.join(hit)}, which the user is allergic to. Replace it.",
                                   f"{says} {' or '.join(hit)}."))
        for m in on:
            names_in = " ".join(_plain(body["products"][i["product"]]["name"]) for i in m["ingredients"])  # checked above: 'milk' may be the oat milk
            for what, text, says in (("name", m["name"], f"{m['name']} (a meal) may contain"), ("steps", m["how"], f"The steps for {m['name']} may use")):
                hit = list(dict.fromkeys(a.said for a in allergy if any(_singular(w) not in names_in for w in a.found(text))))
                if hit:
                    out.append(Problem("allergy", f"The {what} of meal {m['name']!r} may mean {' or '.join(hit)}, which the user is allergic to. Change it.",
                                       f"{says} {' or '.join(hit)}."))
    own = own_total(body)
    if model and own < body["budget_cents"] and (t := total(body, ls)) > body["budget_cents"]:
        top = sorted((x for x in ls if x.cost), key=lambda x: -x.cost)[:4]
        out.append(Problem("budget", f"The list costs {money(t)}, {money(t - body['budget_cents'])} over the {money(body['budget_cents'])} budget. "
                                     "Most expensive: " + "; ".join(f"{x.product['name']} {x.packs} x {money(x.price)} = {money(x.cost)}" for x in top)
                                     + (f". The user's own items add {money(own)}, which can't change" if own else "")
                                     + ". Choose cheaper foods or share ingredients between meals, but keep the portions.", over=t - body["budget_cents"]))
    return out


def rank(ps: list[Problem]) -> tuple:
    """Lower is better. An allergen is worst; a list a few cents over budget beats one with 5 kg portions."""
    kinds = {p.kind for p in ps}
    return (*(k in kinds for k in ("allergy", "broken", "other", "count", "budget")), sum(p.over for p in ps), len(ps))


def ticked(st: dict, packs: int) -> bool:
    """Ticked, and still covers what's to buy. A tick from before the count went up doesn't."""
    return bool(st.get("checked")) and (st.get("ticked") is None or packs <= st["ticked"])


def view(conn: sqlite3.Connection, row: sqlite3.Row, units: str, allergy_text: str, kcal_target: int | None = None,
         protein_target: int | None = None) -> ShoppingList:
    body = json.loads(row["body"])
    ls = lines(body, known_prices(conn))
    allergy = list_allergies(allergy_text, body)
    warnings = [p.user for p in problems(body, ls, allergy, model=False, kcal_target=kcal_target)] + body["issues"]
    protein = per_day(body, "protein_g")
    if protein_target and whole_week(body) and protein < 0.85 * protein_target:
        warnings.append(f"These meals average about {half_up(protein)} g protein a day. Your target is {protein_target} g.")
    if allergy:
        warnings.insert(0, f"You listed {', '.join(dict.fromkeys(a.said for a in allergy))}. Check every label: packaged food can contain them.")
    meals = [ShoppingMeal(id=m["id"], name=m["name"], slot=m["slot"], times=m["times"], preferred=bool(m["preferred"]), how=m["how"], kcal=m["kcal"],
                          protein_g=m["protein_g"],
                          ingredients=[f"{body['products'][i['product']]['name']}: {show(*reversed(base(i['amount'], i['unit'])), units)}"
                                       for i in m["ingredients"]])
             for m in sorted(body["meals"], key=lambda m: SLOTS.index(m["slot"]))]
    items = []
    for x in ls:
        st = body["state"].get(x.key, {})
        stale = bool(st.get("checked")) and not ticked(st, x.packs)
        note = " ".join(filter(None, ("Some of what the meals use couldn't be worked out in this pack's unit. Check how much you need." if x.mismatch else "",
                                      f"You ticked {st.get('ticked')}. Now {x.packs} are needed." if stale else "",
                                      f"The meals use {x.suggested}." if x.packs < x.suggested else "")))
        items.append(ShoppingItem(id=x.key, name=x.product["name"], aisle=x.product["aisle"], pack=pack_label(x.product["size"], x.product["unit"], x.product["container"]),
                                  need=need_text(x.need, x.product, x.suggested) if x.need > 0 else "", packs=x.packs, suggested_packs=x.suggested,
                                  price_cents=x.price, price_is_yours=x.yours, checked=ticked(st, x.packs), at_home=x.at_home, own=False, meals=x.meals, note=note))
    items += [ShoppingItem(id=o["id"], name=o["name"], aisle=o["aisle"], pack="", need="", packs=o["packs"], suggested_packs=None, price_cents=o["price_cents"],
                           price_is_yours=o["price_cents"] is not None, checked=o["checked"], at_home=o["at_home"], own=True, meals=[]) for o in body["own"]]
    items.sort(key=lambda i: (AISLES.index(i.aisle), i.name.lower()))
    buy = [i for i in items if not i.at_home]
    return ShoppingList(id=row["id"], date=row["date"], created_at=row["created_at"], budget_cents=body["budget_cents"], people=body["people"],
                        total_cents=total(body, ls), unpriced=sum(i.price_cents is None for i in buy), estimated=sum(not i.own and not i.price_is_yours for i in buy),
                        kcal_per_day=half_up(per_day(body, "kcal")), protein_per_day=half_up(protein),
                        summary=body["summary"], notes=[*body.get("changes", []), *body["notes"]], warnings=list(dict.fromkeys(warnings)), meals=meals, items=items)


# --- storage ---------------------------------------------------------------------------------------------------
def row(conn: sqlite3.Connection, lid: str) -> sqlite3.Row | None:
    return conn.execute("SELECT * FROM shopping_lists WHERE id = ?", (lid,)).fetchone()


def latest(conn: sqlite3.Connection) -> sqlite3.Row | None:
    return conn.execute("SELECT * FROM shopping_lists ORDER BY created_at DESC, rowid DESC LIMIT 1").fetchone()


def insert(conn: sqlite3.Connection, lid: str, day: str, body: dict) -> None:
    """A second insert of the same id (a retry that also finished) keeps the first."""
    conn.execute("INSERT OR IGNORE INTO shopping_lists VALUES (?,?,?,?)", (lid, day, now(), json.dumps(body)))
    conn.commit()


class NoList(Exception):
    """No list with that id. Its own error, so a fault inside an edit isn't answered as "not found"."""


@contextmanager
def editing(conn: sqlite3.Connection, lid: str) -> Iterator[dict]:
    """Read, change and write one list under the write lock, so two requests can't lose each other's change."""
    conn.execute("BEGIN IMMEDIATE")
    try:
        r = row(conn, lid)
        if not r:
            raise NoList("No such shopping list.")
        body = json.loads(r["body"])
        yield body
        conn.execute("UPDATE shopping_lists SET body = ? WHERE id = ?", (json.dumps(body), lid))
        conn.commit()
    except BaseException:
        conn.rollback()
        raise
