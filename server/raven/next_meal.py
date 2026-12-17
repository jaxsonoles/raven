"""What to eat next, for Today's "Up next" card. Plain rules over the food table, no model, so it's instant and works offline.

Two sources of ideas: meals the user logged before, sent back unchanged, and the curated meal_ideas.json, whose
numbers are always worked out from foods.json. Allergies are read conservatively: anything unclear leaves food out.
"""

from __future__ import annotations

import re
import sqlite3
from dataclasses import dataclass, field
from functools import lru_cache

from . import store
from .knowledge import Knowledge
from .models import FoodIdea, FoodItem, Meal, NextMeal

# "late" is the evening snack; it is sent as slot "snack".
TITLE = {"breakfast": "Breakfast", "lunch": "Lunch", "snack": "Snack", "dinner": "Dinner", "late": "Evening snack"}
SHARE = {"breakfast": 25, "lunch": 30, "snack": 12, "dinner": 33}  # rough split of a day's food over its meals
PROTEIN_CAP = 60  # g; more than most people can comfortably eat at once
FACTORS = (0.5, 0.75, 1, 1.25, 1.5, 2)  # how far a curated idea may be scaled
MAX_IDEAS, MAX_YOURS = 6, 3
OZ = 28.35


# --- reading free text -----------------------------------------------------------------------------------------
def _plain(text: str) -> str:
    return " " + " ".join(re.sub(r"[^a-z0-9%' ]", " ", text.lower().replace("’", "'").replace("-", " ").replace("_", " ")).split()) + " "


def _singular(w: str) -> str:
    for end, to in (("ies", "y"), ("oes", "o"), ("ches", "ch"), ("shes", "sh"), ("sses", "ss")):
        if w.endswith(end):
            return w[: -len(end)] + to
    return w[:-1] if w.endswith("s") and not w.endswith(("ss", "us")) else w


def _word(term: str) -> str:
    """A whole word or phrase, singular or plural: berry and berries, tomato and tomatoes."""
    t = re.escape(_plain(term).strip()).replace(r"\ ", " ")
    if t.endswith("y"):
        t = t[:-1] + "(?:y|ies)"
    return rf"\b{t}(?:s|es)?\b"


@lru_cache(maxsize=512)
def _terms(words: tuple[str, ...]) -> re.Pattern:
    return re.compile("|".join(_word(w) for w in sorted(words, key=len, reverse=True)))


def _split(*words: str) -> tuple[str, ...]:
    return tuple(w.strip() for s in words for w in s.split(",") if w.strip())


@dataclass(frozen=True)
class Allergen:
    said: tuple[str, ...]  # what a person may write
    terms: tuple[str, ...]  # what a food or dish name may contain
    safe: tuple[str, ...] = ()  # look like a hit but aren't

    def hit(self, text: str) -> bool:
        t = _plain(text)
        for s in self.safe:
            t = re.sub(_word(s), " ", t)
        return bool(_terms(self.terms).search(t))


ALLERGENS = {
    "dairy": Allergen(_split("dairy, milk, lactose, cheese, casein, whey, cow's milk"),
                      _split("milk, cheese, butter, cream, creamer, yogurt, yoghurt, whey, casein, ghee, kefir, latte, cappuccino, mocha, queso, mozzarella,"
                             "cheddar, parmesan, feta, ricotta, brie, swiss, provolone, alfredo, ranch, tzatziki, pizza, lasagna, quesadilla, custard, pesto,"
                             "caesar, mcmuffin, gelato, frozen yogurt, mac and cheese, cheeseburger, nachos"),
                      _split("peanut butter, almond butter, nut butter, cashew butter, cocoa butter, butternut, butter bean, coconut milk, almond milk,"
                             "oat milk, soy milk, rice milk, coconut cream, cream of tartar")),
    "egg": Allergen(_split("egg, eggs"), _split("egg, mayo, mayonnaise, omelet, omelette, frittata, quiche, aioli, custard, mcmuffin, pancake, waffle,"
                                                "french toast, caesar, carbonara, brioche, meringue, egg roll, tartar sauce")),
    "gluten": Allergen(_split("gluten, wheat, celiac, coeliac"),
                       _split("wheat, bread, toast, bagel, pasta, spaghetti, noodle, ramen, udon, flour, wrap, pita, bun, sandwich, sub, burger, pizza,"
                              "cracker, pretzel, cereal, granola, oat, oats, oatmeal, barley, rye, couscous, croissant, muffin, biscuit, pancake, waffle,"
                              "cookie, cake, brownie, doughnut, pastry, pie, breaded, tempura, soy sauce, teriyaki, beer, seitan, crouton, lo mein,"
                              "mcmuffin, nugget, tender, cheerios, corn flakes, graham, goldfish, sushi, gyro, burrito, quesadilla, pho, malt"),
                       _split("corn tortilla, rice noodle, gluten free, rice cake")),
    "soy": Allergen(_split("soy, soya, soybean"), _split("soy, soya, tofu, edamame, tempeh, miso, tamari, teriyaki, veggie burger, meatless")),
    "peanut": Allergen(_split("peanut, groundnut"), _split("peanut, groundnut, satay, pad thai, trail mix, mixed nut, kung pao, snickers")),
    "tree_nut": Allergen(_split("tree nut, almond, walnut, cashew, pecan, pistachio, hazelnut, macadamia, brazil nut, pine nut"),
                         _split("almond, walnut, cashew, pecan, pistachio, hazelnut, macadamia, brazil nut, pine nut, nutella, pesto, trail mix,"
                                "mixed nut, marzipan, praline, granola, coconut, hazelnut spread"),
                         _split("water chestnut, nutmeg")),
    "fish": Allergen(_split("fish"), _split("fish, salmon, tuna, cod, tilapia, sardine, anchovy, trout, mahi, halibut, catfish, pollock, haddock, sushi,"
                                            "caesar, worcestershire, fish sauce, pho")),
    "shellfish": Allergen(_split("shellfish, crustacean, mollusc, mollusk, shrimp, prawn, crab, lobster, scallop, clam, mussel, oyster"),
                          _split("shrimp, prawn, crab, lobster, scallop, clam, mussel, oyster, crawfish, crayfish, calamari, squid, octopus, chowder,"
                                 "seafood, shellfish, california roll"),
                          _split("oyster mushroom")),
    "sesame": Allergen(_split("sesame, tahini"), _split("sesame, tahini, hummus, halva, baba ganoush, za'atar, bagel, sushi")),
}
GROUPS = tuple(ALLERGENS)
PORK = _split("pork, bacon, ham, sausage, pepperoni, salami, prosciutto, pancetta, chorizo, hot dog, ribs, carnitas, al pastor, lard, bmt")
RED_MEAT = PORK + _split("beef, steak, sirloin, ribeye, burger, hamburger, cheeseburger, whopper, big mac, brisket, lamb, bison, veal, venison,"
                         "meatball, jerky, gyro, pho, sloppy joe, pot roast")
POULTRY = _split("chicken, turkey, duck, wing, nugget, mcchicken")
MEAT = RED_MEAT + POULTRY + _split("meat, pot pie, shepherd's pie, lasagna, chili")
NOT_MEAT = _split("veggie burger, meatless, plant based, beyond, impossible, vegan, vegetarian, black bean burger")
ALCOHOL = _split("beer, lager, ipa, wine, vodka, whiskey, bourbon, tequila, rum, gin, margarita, hard seltzer, seltzer, cocktail, sangria, mimosa,"
                 "michelob, ultra, bud light, coors, white claw, truly, monaco, spritz, cider, champagne, prosecco, sake, soju, liquor, shot")
SUPPLEMENTS = _split("supplement, vitamin, multivitamin, creatine, fish oil, omega 3, magnesium, zinc, electrolyte, ashwagandha, pill, capsule,"
                     "stack, collagen, melatonin, probiotic, pre workout")
LEGUMES = _split("bean, lentil, chickpea, hummus, tofu, edamame, peanut, soy, pea")
# Words a person may write that cover a family of foods.
FAMILIES = {
    "pork": PORK, "red meat": RED_MEAT, "meat": MEAT, "poultry": POULTRY, "chicken": POULTRY[:1] + ("mcchicken",),
    "beef": _split("beef, steak, sirloin, ribeye, burger, hamburger, cheeseburger, whopper, big mac, brisket, meatball, jerky, pot roast, pho"),
    "nightshade": _split("tomato, potato, pepper, eggplant, salsa, marinara, ketchup, sriracha, hot sauce, paprika, chili, pico de gallo"),
    "citrus": _split("orange, lemon, lime, grapefruit, clementine"),
    "stone fruit": _split("peach, cherry, plum, apricot, nectarine, mango"),
    "legume": LEGUMES, "alcohol": ALCOHOL, "mushroom": _split("mushroom"),
}

NONE = re.compile(r"(?:no|none|nope|nil|nothing|n/?a|nkda|nka|not|known|any|food|drug|real|allerg(?:y|ies)|intoleranc(?:e|es)|that i know of|"
                  r"i'?m|i am|i have|[\s.,!;:/\-])*")
EXCEPT = re.compile(r"\b(?:except(?: for)?|but|apart from|other than|besides|aside from)\b")
LEAD = re.compile(r"\b(?:i'?m|i am|i have|i get|i react to|my|allergic|allerg(?:y|ies)|intoleran(?:t|ce)|sensitiv(?:e|ity)|severe(?:ly)?|mild(?:ly)?|"
                  r"very|really|deathly|extremely|anaphyla(?:xis|ctic)|disease|reactions?|to|also|an?|the|all|any|kinds? of|types? of|of|"
                  r"(?:i )?(?:can'?t|cannot|don'?t|do not|won'?t|never) (?:eat|have|like|stand|tolerate)|eat|no|not|avoid(?:ing)?|hate|dislike|"
                  r"not a fan of|please|without|free|stuff|foods?|things?)\b")


def _phrases(text: str) -> list[str]:
    t = text.lower().replace("’", "'")
    out = []
    for p in re.split(r"[,;/\n.+&()!?]|\b(?:and|or|plus|with)\b", t):
        p = re.split(r"\b(?:gives?|makes?|causes?|triggers?)\b", p)[0]  # "strawberries give me hives"
        p = " ".join(LEAD.sub(" ", re.sub(r"[^a-z' ]", " ", p.replace("-", " "))).split()).strip(" '")
        if len(p) >= 3:
            out.append(p)
    return out


@dataclass
class Rules:
    """What to leave out, from the profile: diet, allergies, dislikes and the diet note."""
    diet: set[str] = field(default_factory=set)
    groups: set[str] = field(default_factory=set)  # allergen groups
    words: set[str] = field(default_factory=set)  # anything else, matched in names
    disliked: set[str] = field(default_factory=set)  # like words, but the food's oil is fine: olives, not olive oil
    allergic: set[str] = field(default_factory=set)  # groups the user is allergic to, not just avoiding
    unknown: bool = False  # an allergy we can't read: leave out anything whose ingredients aren't listed

    def read(self, text: str, allergy: bool) -> None:
        for p in _phrases(text):
            groups = {g for g, a in ALLERGENS.items() if re.search(_terms(a.said), _plain(p))}
            if re.search(_word("nut"), re.sub(_word("tree nut"), " ", _plain(p))):
                groups |= {"peanut", "tree_nut"}  # "nuts" means both to most people
            if re.search(_word("seafood"), _plain(p)):
                groups |= {"fish", "shellfish"}
            fam = [w for k, ws in FAMILIES.items() if re.search(_word(k), _plain(p)) for w in ws]
            self.groups |= groups
            self.words |= set(fam)
            if allergy:
                self.allergic |= groups
            if not groups and not fam:
                (self.words if allergy else self.disliked).add(_singular(p) if " " not in p else p)
                self.unknown |= allergy


def rules(diet_style: str, allergies: str, dislikes: str) -> Rules:
    r = Rules()
    a = " ".join(allergies.lower().replace("’", "'").split())
    if (m := EXCEPT.search(a)) and NONE.fullmatch(a[:m.start()]):
        a = a[m.end():]  # "no allergies except peanuts"
    if not NONE.fullmatch(a):
        r.read(a, allergy=True)
    r.read(dislikes, allergy=False)
    d = _plain(diet_style)
    for pat, tag in ((r"\bvegan\b|\bplant based\b", "vegan"), (r"\bvegetarian\b|\bveggie\b", "vegetarian"), (r"\bpesc[ae]tarian\b", "pescatarian"),
                     (r"\bketo\b|\blow carb\b", "low_carb"), (r"\bpaleo\b", "paleo"), (r"\bintermittent\b|\bfasting\b|\b16 8\b", "fasting"),
                     (r"\bhigh protein\b", "high_protein"), (r"\bmediterranean\b", "mediterranean")):
        if re.search(pat, d):
            r.diet.add(tag)
    if re.search(r"\bdairy free\b|\blactose\b", d):
        r.groups.add("dairy")
    if re.search(r"\bgluten free\b|\bco?eliac\b", d):
        r.groups.add("gluten")
    if re.search(r"\bhalal\b", d):
        r.words |= set(PORK + ALCOHOL)
    if re.search(r"\bkosher\b", d):
        r.words |= set(PORK)
        r.groups.add("shellfish")
    for s in re.split(r"[.,;\n]", diet_style.lower()):  # "no pork", "avoid red meat", "don't eat fish"
        if re.match(r"\s*(?:no|avoid|without|don'?t eat|do not eat|never|not)\b", s):
            r.read(s, allergy=False)
    return r


# --- the food table ------------------------------------------------------------------------------------------------
PACKAGED = ("bread-", "cereal-", "tortilla-", "tuna-canned", "pork-sausage", "yogurt-fruit", "yogurt-greek-fruit")
PACKAGED_IDS = {"bagel-plain", "english-muffin", "pita", "hamburger-bun", "croissant", "biscuit", "pancakes", "waffle", "cornbread", "granola",
                "oatmeal-instant", "hash-browns", "french-fries-oven", "chicken-tenders", "chicken-breast-fried", "fish-sticks", "catfish-fried",
                "shrimp-fried", "veggie-burger-patty", "meatless-meatballs", "falafel", "hummus", "refried-beans", "baked-beans", "turkey-deli",
                "pork-ham-deli", "hot-dog", "pepperoni", "salami", "pork-pulled-bbq", "pork-ribs", "whey-protein-powder", "soy-protein-powder",
                "protein-shake-rtd", "salmon-canned", "sardines-canned", "egg-scrambled", "egg-omelet", "milk-chocolate-2", "coffee-creamer",
                "turkey-bacon", "chicken-rotisserie-breast", "chicken-rotisserie-thigh"}
# What may hide in a packaged food or sauce. Most can hide anything but seafood; these few are simple.
HIDES = {**dict.fromkeys(("salsa", "pico-de-gallo", "hot-sauce", "ketchup", "mustard", "balsamic-vinegar", "honey", "maple-syrup", "sugar", "sriracha"),
                         frozenset()), "tortilla-corn": frozenset({"gluten"})}


def _risky(food: dict | None, r: Rules) -> bool:
    """Could one of the user's allergies hide in this food's unlisted ingredients?"""
    if not (r.allergic or r.unknown):
        return False
    if food is None or food["group"] in ("restaurant", "mixed"):
        return True  # anything can be in a restaurant dish, and shared fryers and kitchens add the rest
    if food["group"] in ("snack", "sauce") or food["id"] in PACKAGED_IDS or food["id"].startswith(PACKAGED):
        return r.unknown or bool(r.allergic & HIDES.get(food["id"], set(GROUPS) - {"fish", "shellfish"}))
    return False


def _food_text(food: dict | None) -> str:
    return " ".join([food["name"], *food.get("aliases", [])]) if food else ""


def _blocked(text: str, groups: set[str], r: Rules) -> bool:
    """Leaves out anything the rules name, by tag or by any word in its names."""
    if groups & r.groups or any(ALLERGENS[g].hit(text) for g in r.groups):
        return True
    t = _plain(text)
    if r.words and _terms(tuple(sorted(r.words))).search(t):
        return True
    return bool(r.disliked) and bool(_terms(tuple(sorted(r.disliked))).search(re.sub(r"\b[a-z]+ oils?\b", " ", t)))


def _meaty(text: str) -> bool:
    t = _plain(text)
    for s in NOT_MEAT:
        t = re.sub(_word(s), " ", t)
    return bool(_terms(MEAT).search(t))


def _low_carb(m: dict) -> bool:
    return (m["carbs_g"] - m["fiber_g"]) * 4 <= 0.15 * max(m["kcal"], 1) or m["carbs_g"] - m["fiber_g"] <= 8


# --- portions -----------------------------------------------------------------------------------------------------
MEASURES = {"cup", "tbsp", "tsp", "oz", "slice", "scoop", "container", "can", "packet", "pouch", "bottle", "footlong"}
KEEP = {"dry", "cooked", "chopped", "shredded", "sliced", "diced", "shelled"}
FRACTION = {0.25: "1/4", 0.5: "1/2", 0.75: "3/4"}


def _num(x: float) -> str:
    whole, frac = int(x), round(x - int(x), 2)
    if frac in FRACTION:
        return f"{whole} {FRACTION[frac]}" if whole else FRACTION[frac]
    return f"{round(x, 1):g}"


def _plural(word: str, n: float) -> str:
    if n <= 1 or word in ("tbsp", "tsp", "oz"):
        return word
    head, _, last = word.rpartition(" ")
    if last.endswith("y") and last[-2:-1] not in "aeiou":
        last = last[:-1] + "ies"
    elif last.endswith(("ch", "sh", "s", "x")) or last in ("potato", "tomato"):
        last += "es"
    elif last and last[-1].isalpha():
        last += "s"
    return f"{head} {last}".strip()


def _frac(s: str) -> float:
    a, _, b = s.partition("/")
    return float(a) / float(b) if b else float(a)


def _label(label: str) -> tuple[float, str | None, str]:
    """'1/2 cup dry' → (0.5, 'cup', 'dry'); '1 large egg' → (1, None, ''): a count."""
    m = re.match(r"(\d+/\d+|\d+(?:\.\d+)?)\s+(.*)", label)
    amount, rest = (_frac(m[1]), m[2]) if m else (1.0, label)
    words = re.sub(r"\s*\(.*?\)", "", rest).split()
    if words and words[0] in MEASURES:
        return amount, words[0], " ".join(w for w in words[1:] if w in KEEP)
    return amount, None, ""


def _say(amount: float, measure: str | None, tail: str, say: str, grams: float, units: str) -> str:
    if measure in ("cup", "oz") and units == "metric":
        return f"{grams:.0f} g {say}"
    if measure == "tbsp" and units == "us" and amount >= 4 and amount % 4 == 0:
        amount, measure = amount / 16, "cup"  # 8 tbsp reads as 1/2 cup
    if measure:
        return " ".join(filter(None, (_num(amount), _plural(measure, amount), tail, say)))
    return f"{_num(amount)} {_plural(say, amount)}"


def _weight(grams: float, say: str, units: str) -> str:
    return f"{_num(_round(grams / OZ, 0.5))} oz {say}" if units == "us" else f"{_round(grams, 5):.0f} g {say}"


def _round(x: float, step: float) -> float:
    return max(step, round(x / step) * step)


def _scaled(item: dict, food: dict, f: float, units: str) -> tuple[float, str]:
    """(grams, how it's said) for one curated item at scale f, in natural steps. A restaurant item comes as it's sold."""
    f = 1 if food["group"] == "restaurant" else f
    if item["unit"] == "g":
        g = _round(item["qty"] * f / OZ, 0.5) * OZ if units == "us" else _round(item["qty"] * f, 5)
        return g, _weight(g, item["say"], units)
    per, measure, tail = _label(item["unit"])
    grams_each = next(p["grams"] for p in food["portions"] if p["label"] == item["unit"]) / per
    step = {"cup": 0.25, "tbsp": 0.5, "tsp": 0.5, "oz": 0.5, "scoop": 0.5, "container": 0.5, "can": 0.5}.get(measure or "", 1)
    if not measure and item["qty"] * per < 1:
        step = 0.25  # half an avocado
    amount = _round(item["qty"] * per * f, step)
    if units == "us" and measure == "oz":
        return amount * grams_each, f"{_num(amount)} oz {item['say']}"
    return amount * grams_each, _say(amount, measure, tail, item["say"], amount * grams_each, units)


def _logged_say(i: FoodItem, food: dict | None, units: str) -> str:
    """A logged item as a person says it: a table portion when one fits, otherwise its weight."""
    name = i.name[:1].lower() + i.name[1:] if i.name[1:] == i.name[1:].lower() else i.name
    labels = [(p, *_label(p["label"])) for p in (food or {}).get("portions", [])]
    if any(m == "oz" for _, _, m, _ in labels):
        labels = []  # meat and fish read best by weight
    for p, per, measure, tail in labels:
        n = i.grams / p["grams"]
        steps = (0.5, 1, 1.5, 2, 3, 4) if measure else (1, 2, 3, 4, 5, 6)
        if not (measure == "cup" and units == "metric") and any(abs(n - k) <= 0.03 * k for k in steps):
            amount = round(n * 2) / 2 * per
            return _say(amount, measure, tail, name, i.grams, units)
    return _weight(i.grams, name, units)


# --- aim --------------------------------------------------------------------------------------------------------
def _real(m: Meal, kb: Knowledge) -> bool:
    """Food, not drinks or a supplement entry: "6 Michelob Ultras + Monaco watermelon", "Daily supplement stack"."""
    text = _plain(" ".join([m.title, *(i.name for i in m.items)]))
    drinks = all((f := kb.foods.get(i.food_id or "")) and f["group"] == "drink" for i in m.items)
    return m.kcal >= (80 if m.slot == "snack" else 150) and not drinks and not _terms(SUPPLEMENTS).search(text) and not _terms(ALCOHOL).search(text)


def _slot(hour: int, had: set[str], fasting: bool) -> str:
    """By the clock, then past any meal already logged. After midnight the day is only starting."""
    s = "breakfast" if hour < 11 else "lunch" if hour < 15 else "snack" if hour < 17 else "dinner" if hour < 21 else "late"
    if fasting and s == "breakfast":
        s = "lunch"
    after = {"breakfast": "lunch", "lunch": "dinner", "snack": "dinner", "dinner": "late"}
    while s != "late" and s in had:
        s = after[s]
    return s


def _ahead(slot: str, hour: int, had: set[str]) -> list[str]:
    """This meal and the ones still to come today, for splitting what's left."""
    later = {"breakfast": ["lunch", "snack", "dinner"], "lunch": ["snack", "dinner"], "snack": ["dinner"], "dinner": [], "late": []}[slot]
    if slot == "dinner" and 4 <= hour < 15:
        later = ["snack"]  # lunch logged early: an afternoon snack still comes first
    return [slot] + [s for s in later if s not in had and not (s == "snack" and hour >= 15)]


def _listing(slots: list[str]) -> str:
    words = ["a snack" if s == "snack" else TITLE[s].lower() for s in slots]
    return words[0] if len(words) == 1 else ", ".join(words[:-1]) + " and " + words[-1]


@dataclass
class Aim:
    slot: str
    kcal: float
    protein: float
    lean: bool  # calories are about used up, protein isn't
    fiber_low: bool
    note: str


def _aim(t, eaten: dict, slot: str, ahead: list[str], logged: bool) -> Aim | None:
    left_k, left_p = t.kcal - eaten["kcal"], t.protein_g - eaten["protein_g"]
    close = max(100, 0.05 * t.kcal)
    if left_k <= close and left_p <= 10:
        return None
    fiber_low = eaten["kcal"] >= 0.25 * t.kcal and t.fiber_g > 0 and eaten["fiber_g"] / t.fiber_g < 0.6 * eaten["kcal"] / t.kcal
    fiber = " Fiber is low so far, so one with beans, fruit or vegetables helps." if fiber_low else ""
    if left_k <= close:
        p = min(left_p, 40)
        said = "You're past today's calories" if left_k < 0 else "Calories are about used up"
        return Aim(slot, p * 6, p, True, False, f"{said}, with {left_p:.0f} g protein to go. Something small and lean covers it.")
    if slot == "late":
        k, p = min(left_k, max(150, 0.12 * t.kcal)), min(max(left_p, 0), 30)
        head = f"{left_k:,.0f} kcal and {max(left_p, 0):.0f} g protein left today." if left_p > 0 else f"Protein is covered, {left_k:,.0f} kcal left today."
        return Aim(slot, k, p, False, fiber_low, head + " Keep it light this late.")
    share = SHARE[slot] / sum(SHARE[s] for s in ahead)
    k = max(min(left_k, 150), left_k * share)
    p = max(left_p, 0) * share
    cap_k = (0.2 if slot == "snack" else 0.4) * t.kcal
    extra = ""
    if p > PROTEIN_CAP:
        p, extra = PROTEIN_CAP, f" That's more protein than one meal uses well, so aim for {PROTEIN_CAP} g here."
    if k > cap_k:
        k, extra = cap_k, extra or " That's a lot for one meal, so a snack later can cover the rest."
    if not logged:
        head = f"Nothing logged yet today. That's {t.kcal:,} kcal and {t.protein_g} g protein for {_listing(ahead)}."
    elif left_p <= 0:
        head = f"Protein is covered, with {left_k:,.0f} kcal left today for {_listing(ahead)}."
    else:
        head = f"{left_k:,.0f} kcal and {left_p:.0f} g protein left today for {_listing(ahead)}."
    return Aim(slot, k, p, False, fiber_low, head + (fiber or extra))  # two sentences at most; fiber is the one to act on


# --- ideas ------------------------------------------------------------------------------------------------------
def _score(m: dict, aim: Aim, bonus: float = 0) -> float:
    """Lower is better: protein first, then calories, then fiber when it's low."""
    k, p = max(aim.kcal, 100), aim.protein
    s = abs(m["kcal"] - k) / k * (1.0 if m["kcal"] > k else 0.7)
    if p >= 5:
        over = max(m["protein_g"] - p, 0)
        s += (p - m["protein_g"]) / p * 2 if m["protein_g"] < p else (min(over, 15) * 0.4 + max(over - 15, 0) * 1.5) / p
    if aim.fiber_low:
        s -= min(m["fiber_g"] / 10, 1) * 0.3
    return s - bonus


def _fits(m: dict, aim: Aim, strict: bool) -> bool:
    k = max(aim.kcal, 100)
    if aim.lean:
        return m["protein_g"] * 4 >= 0.4 * m["kcal"] and m["kcal"] <= k * 1.5 + 50
    if m["kcal"] > k * (1.25 if strict else 1.35) + 50 or m["kcal"] < k * (0.55 if strict else 0.45):
        return False
    return aim.protein < 10 or m["protein_g"] >= aim.protein * (0.6 if strict else 0.5)


def _family(food_id: str | None, name: str) -> str:
    head = (food_id or (_plain(name).split() or [""])[0]).split("-")[0]
    return "dairy" if head in ("yogurt", "cottage", "cheese", "milk", "whey", "kefir") else head


def _diet_ok(idea: dict, macros: dict, r: Rules) -> bool:
    tags = set(idea["diets"])
    if "vegan" in r.diet and "vegan" not in tags:
        return False
    if "vegetarian" in r.diet and not tags & {"vegan", "vegetarian"}:
        return False
    if "pescatarian" in r.diet and not tags & {"vegan", "vegetarian", "pescatarian"}:
        return False
    if "paleo" in r.diet and "paleo" not in tags:
        return False
    return "low_carb" not in r.diet or _low_carb(macros)


def _sum(items: list[FoodItem]) -> dict:
    return {k: round(sum(getattr(i, k) for i in items), 1) for k in store.MACROS}


def _curated(kb: Knowledge, slot: str, aim: Aim, r: Rules, units: str) -> list[tuple[float, str, FoodIdea]]:
    out = []
    for idea in kb.meal_ideas:
        foods = [kb.foods.get(i["food"]) for i in idea["items"]]
        if not {"snack" if slot == "late" else slot, "snack" if aim.lean else ""} & set(idea["slots"]) or None in foods:
            continue
        text = " ".join([idea["title"], *(i["say"] for i in idea["items"]), *map(_food_text, foods)])
        if _blocked(text, set(idea["contains"]), r) or any(_risky(f, r) for f in foods):
            continue
        best = None
        for f in FACTORS:
            items, said = [], []
            for i, food in zip(idea["items"], foods):
                g, s = _scaled(i, food, f, units)
                g = round(g, 1)
                items.append(FoodItem(name=food["name"], food_id=food["id"], grams=g, confidence="high",
                                      **{k: round(food[k] * g / 100, 1) for k in store.MACROS}))
                said.append(s)
            m = _sum(items)
            if _diet_ok(idea, m, r) and (best is None or _score(m, aim) < best[0]):
                best = (_score(m, aim), items, said, m)
        if not best or not _fits(best[3], aim, strict=False):
            continue
        _, items, said, m = best
        main = max(zip(idea["items"], items), key=lambda x: x[1].protein_g)[0]["food"]
        why = [f"{m['protein_g']:.0f} g protein"] + ([f"{m['fiber_g']:.0f} g fiber"] if aim.fiber_low and m["fiber_g"] >= 6 else []) \
            + [idea["why"][0].lower() + idea["why"][1:]]
        bonus = (0.15 if "mediterranean" in r.diet and "mediterranean" in idea["diets"] else 0) \
            + (0.2 * min(m["protein_g"] * 4 / max(m["kcal"], 1) / 0.4, 1) if "high_protein" in r.diet else 0)
        out.append((_score(m, aim, bonus), _family(main, ""), FoodIdea(title=idea["title"], portions=", ".join(said), why=", ".join(why), source="idea",
                                                                     items=items, kcal=m["kcal"], protein_g=m["protein_g"], carbs_g=m["carbs_g"],
                                                                     fat_g=m["fat_g"], fiber_g=m["fiber_g"])))
    return out


def _yours(conn: sqlite3.Connection, kb: Knowledge, day: str, today: list[Meal], slot: str, aim: Aim, r: Rules, units: str) -> list[tuple[float, str, FoodIdea]]:
    eaten = {m.title.strip().lower() for m in today}
    counts = dict(conn.execute("SELECT lower(trim(title)), COUNT(*) FROM meals WHERE date <= ? GROUP BY 1", (day,)).fetchall())
    fits_slot = {"breakfast": {"breakfast"}, "lunch": {"lunch", "dinner"}, "dinner": {"lunch", "dinner"}, "snack": {"snack"}, "late": {"snack"}}[slot]
    out = []
    for m in store.recent_meals(conn, 60):
        if m.title.strip().lower() in eaten or m.slot not in fits_slot or not _real(m, kb):
            continue
        foods = [kb.foods.get(i.food_id or "") for i in m.items]
        text = " ".join([m.title, *(i.name for i in m.items), *map(_food_text, foods)])
        diet_groups = ({"dairy", "egg", "fish", "shellfish"} if "vegan" in r.diet else {"fish", "shellfish"} if "vegetarian" in r.diet else set()) \
            | ({"dairy", "gluten"} if "paleo" in r.diet else set())
        if _blocked(text, set(), r) or any(ALLERGENS[g].hit(text) for g in diet_groups) or any(_risky(f, r) for f in foods):
            continue
        if (r.diet & {"vegan", "vegetarian", "pescatarian"} and _meaty(text)) or ("vegan" in r.diet and re.search(_word("honey"), _plain(text))) \
                or ("paleo" in r.diet and _terms(LEGUMES + ("rice", "oat", "corn", "sugar", "bread", "pasta")).search(_plain(text))):
            continue
        mac = {k: getattr(m, k) for k in store.MACROS}
        if ("low_carb" in r.diet and not _low_carb(mac)) or not _fits(mac, aim, strict=True):
            continue
        n = counts.get(m.title.strip().lower(), 1)
        main = max(m.items, key=lambda i: i.protein_g)
        why = f"{m.protein_g:.0f} g protein, " + (f"you've had it {n} times" if n > 1 else "one you've logged before")
        out.append((_score(mac, aim, 0.5 + min(n, 4) * 0.05), _family(main.food_id, main.name),
                    FoodIdea(title=m.title, portions=", ".join(_logged_say(i, f, units) for i, f in zip(m.items, foods)), why=why, source="yours",
                             items=m.items, kcal=m.kcal, protein_g=m.protein_g, carbs_g=m.carbs_g, fat_g=m.fat_g, fiber_g=m.fiber_g)))
    return out


def _pick(scored: list[tuple[float, str, FoodIdea]]) -> list[FoodIdea]:
    """Best first, but no more than one of a kind until every kind has had a turn, and at most two."""
    ranked = sorted(scored, key=lambda x: x[0])
    chosen: list[int] = []
    first = sorted(range(len(ranked)), key=lambda n: ranked[n][2].source != "yours")  # a familiar meal that fits gets its turn first
    for limit, order in ((1, first), (2, range(len(ranked)))):
        for n in order:
            _, fam, idea = ranked[n]
            if len(chosen) < MAX_IDEAS and n not in chosen and [ranked[c][1] for c in chosen].count(fam) < limit \
                    and (idea.source != "yours" or sum(ranked[c][2].source == "yours" for c in chosen) < MAX_YOURS):
                chosen.append(n)
    return [ranked[c][2] for c in sorted(chosen)]


def plan(conn: sqlite3.Connection, kb: Knowledge, day: str, hour: int) -> NextMeal | None:
    t = store.targets(conn, day)
    if not t:
        return None
    p = store.profile(conn)
    r = rules(p.diet_style, p.allergies, p.dislikes)
    today = store.meals(conn, day, day)
    eaten = store.intake_by_day(conn, day, day).get(day, dict.fromkeys(store.MACROS, 0))
    had = {m.slot for m in today if _real(m, kb)}
    slot = _slot(hour, had, "fasting" in r.diet)
    ahead = _ahead(slot, hour, had)
    aim = _aim(t, eaten, slot, ahead, bool(today))
    sent = "snack" if slot == "late" else slot
    if aim is None:
        note = "You're past today's calories, and protein is covered. Nothing more is needed today." if eaten["kcal"] > t.kcal + 100 \
            else "Calories and protein are covered for today."
        return NextMeal(slot=sent, title="You're set for today", note=note, kcal=0, protein_g=0, ideas=[])
    ideas = _pick(_curated(kb, slot, aim, r, p.units) + _yours(conn, kb, day, today, slot, aim, r, p.units))
    return NextMeal(slot=sent, title=TITLE[slot], note=aim.note, kcal=int(round(aim.kcal, -1)), protein_g=int(5 * round(aim.protein / 5)), ideas=ideas)
