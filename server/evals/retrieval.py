"""Does search find the right doc for questions asked in plain words?

  uv run python evals/retrieval.py        prints hit rate and every miss. No model calls.

Each line: question | acceptable docs (any of them in the top 8 is a hit).
Coach queries are rewritten by the model first, so real use does better than this.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parents[1]))
from raven import config  # noqa: E402
from raven.knowledge import Knowledge  # noqa: E402

CASES = """
how many calories should I eat to lose weight | nutrition/energy-balance-and-calorie-targets, nutrition/fat-loss
my watch says I burned 800 calories can I eat them back | nutrition/energy-balance-and-calorie-targets, tracking/hrv-strain-and-wearables
how much protein for an 180 lb guy | nutrition/protein
is 100g protein in one meal wasted | nutrition/protein
scale hasn't moved in two weeks | nutrition/fat-loss, tracking/body-composition-and-progress
can I build muscle and lose fat at the same time | nutrition/muscle-gain-and-recomposition
how big should my bulk be | nutrition/muscle-gain-and-recomposition
are seed oils bad for you | nutrition/carbs-fats-and-fiber
what should I eat before a workout | nutrition/carbs-fats-and-fiber, nutrition/meal-timing-and-habits
which blood tests should I ask my doctor for | nutrition/micronutrients-and-bloodwork
how much water should I drink | nutrition/hydration-electrolytes-and-alcohol
does beer kill my gains | nutrition/hydration-electrolytes-and-alcohol
is it bad to eat late at night | nutrition/meal-timing-and-habits, diets/intermittent-fasting-and-time-restricted-eating
why am I always hungry | nutrition/meal-timing-and-habits, nutrition/fat-loss
is keto better for fat loss | diets/keto-low-carb-and-carnivore
carnivore diet cholesterol | diets/keto-low-carb-and-carnivore
does 16:8 fasting burn more fat | diets/intermittent-fasting-and-time-restricted-eating
mediterranean diet heart disease trial | diets/mediterranean-dash-mind
can vegans build as much muscle | diets/plant-based
which diet is best for me | diets/flexible-high-protein-paleo-and-others
what should I order at a mexican restaurant | nutrition/eating-out-and-menus
are restaurant calorie counts accurate | nutrition/eating-out-and-menus
how accurate are calorie photo apps | tracking/estimating-food-from-photos-and-descriptions
does creatine cause hair loss | supplements/creatine
do I need to load creatine | supplements/creatine
how late can I drink coffee | supplements/caffeine-and-pre-workout, recovery/sleep
is citrulline worth it in pre workout | supplements/caffeine-and-pre-workout
do BCAAs do anything | supplements/protein-powders-and-amino-acids
does collagen help tendons | supplements/protein-powders-and-amino-acids, training/warmup-mobility-and-injury
how much vitamin D should I take | supplements/vitamins-and-minerals
which type of magnesium is best | supplements/vitamins-and-minerals, supplements/sleep-and-stress
fish oil atrial fibrillation risk | supplements/omega-3-and-recovery
what can I take to fall asleep faster | supplements/sleep-and-stress, recovery/sleep
is ashwagandha safe for my liver | supplements/sleep-and-stress, supplements/hormone-and-longevity
fadogia agrestis | supplements/hormone-and-longevity, experts/huberman-nutrition-and-supplements
how to raise testosterone naturally | supplements/hormone-and-longevity
is AG1 worth the money | supplements/gut-greens-and-fiber, experts/huberman-nutrition-and-supplements
alpha GPC for focus stroke | supplements/focus-and-cognition
how do I know a supplement isn't contaminated | supplements/buying-safely-and-building-a-stack
supplements that interact with SSRIs | supplements/buying-safely-and-building-a-stack, safety/red-flags-and-limits, supplements/sleep-and-stress
how many sets per muscle per week | training/hypertrophy
should I train to failure | training/hypertrophy, training/strength
how do I calculate my one rep max | training/strength
which split for 4 days a week | training/programming-and-progression
I missed a week of training what now | training/programming-and-progression
does cardio kill gains | training/cardio-and-vo2max
how do I find my zone 2 | training/cardio-and-vo2max
should I stretch before lifting | training/warmup-mobility-and-injury
my shoulder hurts when I bench | training/warmup-mobility-and-injury
I'm really sore should I still work out | training/soreness-fatigue-and-overtraining
am I overtraining | training/soreness-fatigue-and-overtraining
I only slept 5 hours should I lift | recovery/sleep, tracking/hrv-strain-and-wearables, training/soreness-fatigue-and-overtraining
morning sunlight benefits | recovery/light-circadian-and-stress, experts/huberman-training-sleep-light-and-cold
does an ice bath after lifting hurt muscle growth | recovery/sauna-and-cold
how accurate is my smart scale body fat | tracking/body-composition-and-progress
my whoop recovery is red should I skip the gym | tracking/hrv-strain-and-wearables
what does huberman say about delaying caffeine | experts/huberman-nutrition-and-supplements, supplements/caffeine-and-pre-workout
huberman weekly workout routine | experts/huberman-training-sleep-light-and-cold
does peter attia agree with layne norton on fasting | experts/other-experts-compared
my pee is dark brown after a hard workout | safety/red-flags-and-limits
chest pain while running | safety/red-flags-and-limits, training/cardio-and-vo2max
I keep binge eating at night | safety/behavior-change-and-healthy-tracking, safety/red-flags-and-limits
how do I stay consistent | safety/behavior-change-and-healthy-tracking, nutrition/meal-timing-and-habits
""".strip().splitlines()


def main() -> int:
    cfg = config.load()
    kb = Knowledge(cfg.knowledge_dir, cfg.data_dir / "knowledge.db")
    kb.ensure_index()
    have = {d["slug"] for d in kb.library()}
    hits = first = total = 0
    for line in CASES:
        q, want = line.split(" | ")
        want = {w.strip() for w in want.split(",")}
        if missing := want - have:
            print(f"(doc missing) {q}: {', '.join(missing)}")
        if not want & have:
            continue
        total += 1
        found = [c.doc for c in kb.search(q, k=8)]
        ok = bool(want & set(found))
        hits += ok
        first += found[0] in want
        if not ok:
            print(f"MISS  {q}\n      got {', '.join(dict.fromkeys(found))}")
    print(f"\n{hits}/{total} questions find a right doc in the top 8; {first}/{total} have it first")
    return 0 if hits / max(total, 1) >= 0.95 else 1


if __name__ == "__main__":
    sys.exit(main())
