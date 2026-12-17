# Structured data

The app and server read these directly. `python3 tools/check_structured.py` must pass.

**Muscles:** chest, front_delts, side_delts, rear_delts, lats, upper_back, traps,
lower_back, biceps, triceps, forearms, abs, obliques, quads, hamstrings, glutes,
calves, adductors, abductors, hip_flexors, neck, cardio
**Equipment:** barbell, dumbbell, machine, cable, smith, kettlebell, band,
bodyweight, pullup_bar, dip_bars, bench, ez_bar, trap_bar, cardio_machine, none
**Goals:** lose_fat, build_muscle, recomp, strength, endurance, health

## supplements.json — array of
`id` slug · `name` · `category` (performance|muscle|health|sleep|stress|cognition|gut|hormone|recovery|longevity)
· `tier` 1 (worth it for most lifters/adults) | 2 (worth it if a condition applies) | 3 (weak or mixed) | 4 (skip)
· `evidence` (Strong|Moderate|Limited|Weak) · `summary` (≤240 chars, plain) · `effect` (size in plain units)
· `dose` (text) · `timing` (text) · `best_for` goals[] · `take_if` string[] (conditions, e.g. "You eat fish less than twice a week")
· `avoid_if` string[] · `interactions` string[] (drug classes/medicines) · `quality` (what form/cert to buy)
· `monthly_cost_usd` number|null (rough) · `doc` (path under knowledge/docs) · `pmids` string[] (1-5, all present in that doc)

## exercises.json — array of
`id` slug · `name` · `aliases` string[] · `primary` muscles[] · `secondary` muscles[] · `equipment` equipment[]
· `pattern` (squat|hinge|lunge|horizontal_push|vertical_push|horizontal_pull|vertical_pull|isolation|carry|core|cardio|mobility)
· `tracking` (weight_reps|reps|bodyweight_reps|time|distance_time) · `unilateral` bool · `compound` bool
· `level` (beginner|intermediate|advanced) · `cues` string[2-5] · `mistakes` string[1-3] · `alternatives` ids[1-4]

## programs.json — array of
`id` · `name` · `goals` goals[] · `level` (beginner|intermediate|advanced) · `days_per_week` int · `minutes` int
· `equipment` (gym|dumbbells|bodyweight) · `summary` · `progression` · `deload` · `schedule` string (e.g. "Mon/Wed/Fri")
· `days` [{`name`, `exercises` [{`exercise_id`, `sets`, `rep_min`, `rep_max`, `rir`, `rest_sec`, `note`}]}]
· `doc` · `pmids`. For time-tracked exercises rep_min/rep_max are seconds.

## foods.json — array of
`id` · `name` · `aliases` string[] · `fdc_id` number|null (USDA FoodData Central) · per 100 g as eaten: `kcal`, `protein_g`,
`carbs_g`, `fat_g`, `fiber_g`, `sodium_mg` · `portions` [{`label`, `grams`}] · `group`
(protein|grain|fruit|vegetable|dairy|fat|legume|nut_seed|snack|drink|restaurant|sauce|mixed) · `visual_cue` (e.g. "palm-sized = ~100 g")

## meal_ideas.json — array of
Simple meals and snacks for the Today screen's "Up next" card. Never type macros here: the server works them out from foods.json.
`id` slug · `title` · `slots` (breakfast|lunch|dinner|snack)[] · `diets` diets[] it suits (vegan ideas are tagged vegetarian too)
· `contains` allergens[] that are or may be in it, including what packaged or restaurant parts may hide (canned tuna: soy)
· `prep` (cook|no_cook|takeout) · `why` (short, concrete: "No cooking", "20 minutes")
· `items` [{`food` foods.json id, `qty` number, `unit` "g" or one of that food's portion labels, `say` the food as a person names it}].
Grams are `qty` for "g", else `qty` × the portion's grams. The server scales amounts in natural steps (half cups, whole eggs,
half ounces) to fit what's left of the day; restaurant items stay as sold.

**Diets:** vegan, vegetarian, pescatarian, paleo, mediterranean
**Allergens:** dairy, egg, gluten, soy, peanut, tree_nut, fish, shellfish, sesame
