---
title: Estimating food from photos and descriptions
category: tracking
tags: [food-logging, photo-logging, portion-size, calorie-estimation, under-reporting, cooking-oil, hidden-ingredients, ai-vision, uncertainty, cooked-vs-raw, food-density]
summary: Calorie estimates from a photo alone are typically off by 30% or more per meal (14-24% when the person adds details or amounts), and both people and AI models miss most on large portions, cooking fat, sauces, drinks and hidden fillings; estimate item by item, ask one or two targeted questions about fat, drinks and amounts, and report a range rather than a single number.
last_reviewed: 2026-12-15
---

# Estimating food from photos and descriptions

## Bottom line
- Expect self-reported intake to run low. In doubly labelled water studies, 24-hour recalls under-report energy by about 12-20% on average. Most studies of most methods find under-reporting, and over-reporting is rare. [Strong] [S1, S2]
- Logging food photos does not fix this by itself. Photo-based methods under-reported energy by about 450 kcal/day against doubly labelled water in a meta-analysis. [Moderate] [S8]
- From a photo alone, general AI vision models miss meal calories by roughly 30% on a mixed set of recipe-site, research and home-weighed photos, and by about 40-95% (depending on meal type) on everyday phone photos. They underestimate large portions most. [Limited] [S18, S19, S17]
- The biggest single fix is to ask about what the camera cannot see: added fat, sugar in drinks, fillings and sauces, and the amount if it was weighed. In one study, adding cooking fat, sweetener, dairy fat and meat type cut ChatGPT-5's calorie error from about 30% to 24%. Full ingredient amounts cut it to 14%. [Limited] [S18, S19]
- Treat 1 tablespoon (15 ml) of oil as about 120 kcal [Strong] [S28, S29], and assume restaurant and pan-cooked food carries some oil unless told otherwise. [Limited] [S18, S19]
- Always state whether a weight is raw or cooked. Cooked meat usually weighs about 60-85% of its raw weight (bacon about 30%), and rice roughly triples in weight when cooked. [Moderate] [S27, S28, S30]
- Give a range and name the biggest unknown ("400-700 kcal; depends mainly on how much oil"), and correct calorie targets from the body-weight trend, not from logs alone. [Expert opinion] [S19, S25]

## How much people under-report calories
Under-reporting is the normal state of food logs. In the OPEN study (484 adults aged 40-69, measured with doubly labelled water and urinary nitrogen), men under-reported energy by 12-14% on 24-hour recalls and 31-36% on food frequency questionnaires. Women under-reported by 16-20% and 34-38%. Protein was under-reported by a similar 11-15% on recalls, so the share of calories from protein stayed about right even though totals were low. [Strong] [S1]

A systematic review of 59 doubly labelled water studies (6,298 adults) found significant under-reporting in most studies, including 16 that used technology-based methods. Over-reporting was rare. Women misreported more often on recall-based methods. The size of the error varied a lot between people using the same method. [Strong] [S2]

Training and motivation help but do not remove the gap. In a small trial, 10 registered dietitians keeping 7-day weighed records under-reported by about 223 kcal/day (not statistically significant), while 10 matched women who were not dietitians under-reported by about 429 kcal/day. [Limited] [S4] In athletes, 11 doubly labelled water studies showed reported intake about 19% below expenditure. [Moderate] [S3]

At the extreme, 10 people with obesity who described themselves as "diet resistant" under-reported intake by 47% and over-reported activity by 51%. Their metabolism was normal for their body composition. [Limited] [S5]

What this means for Raven: when logs and the weight trend disagree, the logs are the likely error. Correct the target from the trend.

## Which logging errors dominate: omissions, snacks, condiments and hidden items
Missing items cause as much error as wrong portion sizes. A systematic review of 29 studies (2,964 adults) that checked self-reports against observed or controlled intake found omissions and portion misestimation were the most common errors. Drinks were rarely forgotten (0-32% of the time). Vegetables (2-85%) and condiments (1-80%) were forgotten far more often. Portions of the same food were both over- and underestimated within a group. [Moderate] [S7]

Snacks are where calories disappear. In a metabolic ward study of 33 women whose intake was covertly measured for 24 hours, main meals were reported accurately but snacks eaten between meals were significantly under-reported. Carbohydrate and added sugar were under-reported. Reported fat and protein matched measured intake. [Limited] [S6] This cuts against the popular idea that people mainly hide fat. A photo-based meta-analysis also found no significant under-reporting of fat or protein grams. [Moderate] [S8]

For AI models, hidden and dissolved ingredients are a major source of error. In a 2026 benchmark (eight multimodal models screened on 80 real meal photos, the best three then run on all 1,680), food identification dropped from a Dice score of 0.74 when every item was visible to 0.45 when at least one was hidden, such as honey in tea or a burrito filling. Identification accuracy itself did not track calorie error, though: portion size mattered more. Drink-only photos had the largest relative calorie error (312%) because the model often could not tell whether a drink was sweetened, but the absolute error for drinks averaged only about 49 kcal. A single misread can still be large: coffee creamer in a jar was read as butter, giving 1,475 kcal instead of 25. [Limited] [S19] This benchmark is a preprint and has not been peer reviewed.

What to do: after a photo, check for the items people most often leave out. These are drinks other than water, a second helping, condiments and spreads, cooking fat, and anything eaten while cooking or between meals.

## Cooking oil, sauces and dissolved sugar: the invisible calories
Fat contains 9 kcal per gram, against 4 kcal per gram for protein and carbohydrate and 7 for alcohol (the general Atwater factors). [Strong] [S29] Olive oil has a density of about 0.92 g/ml. [Strong] [S28] So 1 US tablespoon (about 15 ml) of oil weighs about 13.6 g and carries about 120 kcal, and 1 teaspoon (5 ml) carries about 40 kcal. One unrecorded tablespoon in the pan adds about 120 kcal that no photo shows.

Cooking fat and sauces are rarely visible in a photo. The authors of the 2026 benchmark named concealed fillings, cooking fats and background foods as structural failures that better prompts are unlikely to fix. They recommended short follow-up questions about added sugar, alcohol, fats and fillings, asked only for high-risk items. [Limited] [S19] When dietitians and ChatGPT-4 judged the same meal photos, both said they needed the same missing facts: filling types, cooking method, type of spread or milk, and what exactly was in sandwiches and salads. ChatGPT itself flagged that its estimate "assumes the butter is spread thinly". [Limited] [S17]

Restaurant food adds uncertainty even when calories are printed. Bomb calorimetry of 269 restaurant foods found stated calories accurate on average. But 19% of items contained at least 100 kcal more per portion than stated, and items labelled as lower-calorie tended to contain more than stated. [Moderate] [S13]

What to do when the user does not say:
- Pan-fried, sautéed, roasted or stir-fried vegetables and meat at home: assume about 1 teaspoon to 1 tablespoon of oil per serving (40-120 kcal), and ask.
- Restaurant dishes: assume more fat than a home version, and widen the range.
- Salads: ask about dressing type and amount. A dressed salad can carry more calories than the vegetables.
- Coffee, tea and drinks: ask about sugar, syrup, milk type and alcohol.

## How accurate AI vision models are at estimating meals
General-purpose vision-language models identify foods well and estimate amounts poorly. ChatGPT-4 correctly identified 93% of foods in 114 meal photos. It underestimated meal weight in 76% of them, and its mean absolute error in weight was about 28%. [Limited] [S17]

Accuracy depends heavily on the dataset:
- **Mixed recipe-site, research and home-weighed photos.** ChatGPT-5 had a mean absolute calorie error of 123 kcal (30.5%) from the image alone on 195 dishes. Errors were smallest on the 25 home-prepared, weighed dishes. [Limited] [S18]
- **Everyday phone photos.** On 1,680 real-world photos, the best model (GPT-4o mini) had mean absolute percentage errors of 52-90% across calories and nutrients. Calorie error was about 43% for dinner, 59% for lunch and about 90% for breakfast and snacks. Its carbohydrate error averaged 13.3 g, and only 57% of meals were within ±10 g. The reference values were the participants' own 24-hour recalls, so part of this error belongs to the reference, not the model. [Limited] [S19]
- **Model choice.** A comparison of 40 models found that model choice explained almost all of the variation in performance. Taking photos from several angles did not help, and prompt wording made no significant difference after correction. Professional nutritionists were far more accurate than the best model. [Limited] [S20]
- **Prompts.** Others found that prompts matter when the model is capable enough. Telling Claude models to estimate visually, not read text in the image, improved accuracy. A "Japanese dietitian" persona shifted every model's estimates downward. [Limited] [S21, S22]

Newer and larger models were not reliably better, and step-by-step (chain-of-thought) prompting brought little benefit. [Limited] [S19] Repeating the same request on the same image gives different answers. Two photos of the same meal from different angles, or with the dishes rearranged, also give different answers, and the newer GPT-5.1 varied more than GPT-4o. [Limited] [S25]

Grounding the model in a nutrient database helps. Linking recognised foods to the USDA dietary-studies database cut weight and nutrient error by about 63% compared with earlier methods. [Limited] [S26] In 78 phone-photographed meals, supplying the true food weight cut Gemini 2.5 Flash's carbohydrate error from 57% to 20%, and GPT-4.1 reached 27% with the true weight. [Limited] [S23]

## Why AI models underestimate large portions and ignore reference objects
AI estimates shrink large meals toward a "standard" serving. ChatGPT-4 matched the real weight of small meals (about 430 g estimated against 408 g actual). It estimated 426 g for medium meals that weighed 581 g, and 530 g for large meals that weighed 798 g. [Limited] [S17] In the 2026 benchmark, when portions were 4-5 times a reference serving, the model's estimates plateaued at about 2-3 times. That is roughly half the true amount. [Limited] [S19]

Reference objects did not fix this. Every SNAPMe photo includes a 1.5-inch (3.8 cm) square marker. Telling the model the true size of the marker, or a deliberately false size, did not change its estimates. The authors concluded that models estimate from the typical size of a recognised food rather than from scale cues. [Limited] [S19] For adolescents' composite meals, adding a size reference did not improve ChatGPT-4o's carbohydrate estimates either. Within ±10 g, accuracy was 47% without the reference and 43% with it. Single fruits and vegetables were within ±10 g 93-95% of the time. [Limited] [S24]

People show the same bias. In 1,877 adult fast-food customers (plus adolescents and children in the same study), adults underestimated their meal by about 175 kcal on average, and the underestimate grew as the meal got larger. [Moderate] [S12] It does not run one way for everything, though. Women recalling a controlled day of eating with picture aids overestimated small pieces and shaped foods and underestimated single-unit foods. [Moderate] [S14]

What to do: when a plate looks large, piled high, or served in a deep bowl, push the estimate up and widen the range. ChatGPT-5's largest errors were in dishes served in bowls, where depth is hard to see. [Limited] [S18] Ask for a weight or a count for big portions rather than relying on the photo.

## How accurate photo-based and human estimates are
Trained human analysts reading photos can be accurate under controlled conditions. In 60 university cafeteria test meals, portion estimates from digital photos and from direct visual estimation both correlated highly with weighed portions, and the two methods agreed with each other within 1.5 g on average. [Moderate] [S11] With the Remote Food Photography Method, photos sent to trained analysts did not differ significantly from doubly labelled water over 6 days in 50 free-living adults (-152 kcal/day). But individual error was wide (SD 694 kcal/day). With less frequent reminders, under-reporting reached -895 kcal/day. [Moderate] [S9] In adolescents the method was accurate for single meals but under-reported free-living intake by about 780-890 kcal/day. [Moderate] [S10]

Across 13 studies, image-based methods were no better than traditional recalls and records. They under-reported energy by about 180 kcal overall and about 450 kcal/day against doubly labelled water, with very high heterogeneity. [Moderate] [S8]

The lesson for a coaching app: a meal estimate can be close while the daily total is still well short, because missed meals, snacks and drinks never get photographed. Prompting the person to log at their usual meal times reduced the shortfall. [Limited] [S9]

## Portion cues: hands, plates, cutlery and household measures
Hands can make a better ruler than guessing in cups. In 67 adults estimating 42 pre-weighed foods, the "finger width" method put 80% of geometrically shaped foods and liquids within ±25% of the true weight. Household measures got only 29% within ±25%. Few estimates by either method came within ±10% (13% and 8%). [Limited] [S16] The finger-width method works for foods with a regular shape and is less useful for piles of rice, salads or stews.

Practice helps, but the benefit fades. A systematic review of 13 studies found that portion-size training improved accuracy in the short term (about 4 weeks). Repeated training was needed to keep the skill. Computer-based training sometimes flipped people from underestimating to overestimating. [Moderate] [S15]

How an AI model should use cues in a photo:
- Use objects of known size (a credit card, a standard can, a fork, the person's hand) as rough checks, not measurements. Models given the true size of a marker did not use it, so reason about scale explicitly. [Limited] [S19]
- Judge depth as well as area. A thin layer of rice and a mounded bowl can look the same from above.
- When the user offers a hand comparison, convert it using the food's shape (length × width × thickness), then a density. This is the method that beat household measures. [Limited] [S16, S28]
- Ask for a count when items are countable (eggs, slices, pieces of sushi, tortillas). Counts beat volume estimates.

## Cooked versus raw weights, and food density
Nutrition database entries are specific to raw or cooked food, so the same 150 g can mean very different calories. USDA cooking-yield data, defined as cooked weight divided by raw weight, show:
- Lean ground beef (under 12% fat), pan-broiled patty: 77% yield.
- Higher-fat ground beef (over 22% fat), pan-fried crumbles: 62% yield.
- Chicken breast with skin, roasted: 72% yield (range 61-82%).
- Bacon: 29-32% yield.
- Pork loin chops: mostly 73-85% yield. [Moderate] [S27]

So 113 g (4 oz) of raw high-fat ground beef ends up as about 70 g of cooked crumbles, with fat lost in the drippings. A weight logged as cooked must be matched to a cooked database entry. Mixing these up overstates protein when raw meat is logged against cooked values. ChatGPT-5 made that error when it had no image showing whether meat was raw or cooked. [Limited] [S18]

Grains do the opposite and absorb water. USDA lists 1 cup of dry long-grain brown parboiled rice as about 3⅝ cups cooked. [Moderate] [S30] FAO density data give about 0.82-0.85 g/ml for raw rice and 0.73 g/ml for boiled rice. [Moderate] [S28] Combined, that means cooked rice weighs roughly three times its dry weight. That figure is a calculation from these two sources, not a direct measurement. Pasta also gains water (raw macaroni 0.39 g/ml, boiled 0.55 g/ml). [Moderate] [S28]

Density matters when a person gives a volume. In the FAO database, cornflakes weigh about 0.1 g/ml, rolled oats 0.30-0.38 g/ml, granulated sugar about 0.7-0.9 g/ml and raw spinach leaves 0.08 g/ml. A "cup" of cereal and a "cup" of sugar differ in weight several-fold. [Moderate] [S28]

## Procedure: estimating a meal from a photo or description
Raven's vision model should work through these steps for each meal. The steps follow the error sources above. [Expert opinion] [S18, S19, S26]

1. **List every item separately**, including drinks, sauces, spreads, dressings and garnishes. Note anything likely hidden: fillings, food under other food, a second plate in the background.
2. **Check for printed values first.** If the photo shows a packaged product or a nutrition label, ask the user to confirm the label rather than estimating visually. Packaged foods are estimated more accurately than mixed meals. [Limited] [S21]
3. **Estimate the amount of each item** in grams, or as a count. State whether it is raw or cooked. Use depth, the dish size and any known objects. Push large or deep portions upward.
4. **Add assumed cooking fat** for fried, sautéed, roasted or restaurant food, and say so.
5. **Match each item to a database entry** (for example USDA FoodData Central) instead of recalling a total from memory. [Limited] [S26]
6. **Sum the items**, then give a range. Use a wide range for photo-only estimates and a narrower one when the person gave weights or ingredient amounts.
7. **Ask at most one or two follow-up questions**, choosing those that would move the estimate most (see the next section).
8. **Store the person's habits** (milk in coffee, usual oil, usual breakfast) so the same question is not asked every day. [Limited] [S19]

## Follow-up questions that cut estimation error most
The evidence points to a short list of questions. Ask the one that matters most for the meal in front of you.

1. **"Was it cooked in oil or butter, and roughly how much?"** Ask this for anything pan-cooked, roasted or from a restaurant. Information on fat type and amount, sweeteners, dairy fat and meat type cut ChatGPT-5's calorie error from 30.5% to 24.4%. [Limited] [S18]
2. **"What's in the drink?"** Ask about sugar, syrup, milk type and alcohol. Drink-only photos had the largest relative errors. [Limited] [S19]
3. **"Did you weigh any of it, or can you count it?"** A true weight is the single most useful number. In one study of 78 meals, supplying it cut carbohydrate error by half or more. [Limited] [S23]
4. **"What's inside or underneath?"** Ask about fillings, dressing and sauce amounts. [Limited] [S17, S19]
5. **"Did you eat all of it, and anything else since your last log?"** This catches leftovers, second helpings and snacks, the items most often left out. [Moderate] [S6, S7]

When the person gives a full ingredient list with amounts, the error drops furthest. ChatGPT-5's error fell to 53 kcal, or 13.9%. Keep the photo even then: removing the image raised error to 18%, because the photo shows cooking state. [Limited] [S18]

Keep it brief: the benchmark authors advised asking only about high-risk items, to avoid a return to burdensome logging. [Limited] [S19]

## How to express uncertainty in a calorie estimate
A single number from a photo implies more precision than exists. Raven's default ranges are set slightly wider than the average errors measured above (about 30% photo only, 24% with answers about fat and sweeteners, 14% with full ingredient amounts). An average error used as a range would still leave roughly half of meals outside it. [Limited] [S18, S19, S17]
- **Photo only, mixed meal:** give a range of about ±40% around the best estimate. Use ±50% or more for large, deep or restaurant portions, breakfasts, snacks and drinks, where real-world errors were largest.
- **Photo plus answers about fat, drinks and fillings:** about ±30%.
- **Weights or a full ingredient list given:** about ±20%.
- **Packaged food with a readable label:** use the label. The error then comes mostly from portion and label accuracy.

State the biggest unknown in plain words, such as "620 kcal (450-800). Most of the uncertainty is the oil." Protein is usually the most decision-relevant macro for Raven's users. One benchmark found protein and fiber more accurate than fat and carbohydrate. [Limited] [S19] Another found AI protein estimates far worse than nutritionists'. [Limited] [S20] So give protein a range too.

AI output varies from run to run and from photo to photo of the same meal. The authors suggested averaging several requests or photos to reduce this scatter. Their study measured consistency only, not accuracy, so averaging cannot be assumed to fix systematic underestimation. [Limited] [S25] Do not present a re-estimate of the same meal as a correction unless new information arrived.

Over days, individual meal errors partly cancel, but under-reporting does not. Compare logged intake with the body-weight trend every 2-3 weeks before changing a calorie target. [Moderate] [S2, S8]

## What people get wrong
- **"A photo log is objective."** Photo-based methods under-report about as much as written records, mainly because some eating occasions never get photographed. [Moderate] [S8, S9]
- **"Newer AI is accurate."** Newer and larger models were not consistently better. Real-world errors are 50-90% per meal for the best models. [Limited] [S19]
- **"Put a coin or card in the photo and the AI will measure it."** Models largely ignored reference markers. [Limited] [S19, S24]
- **"People hide fat."** Covert measurement found snacks and sugar under-reported, not fat. Fat that people do not know about, such as cooking oil, is a separate problem. [Limited] [S6, S19]
- **"Restaurant labels are exact."** They are right on average but can be 100+ kcal off for individual items. [Moderate] [S13]
- **Mixing raw and cooked weights.** This gives errors of about 25-60% for most meats, about three-fold for bacon, and up to three-fold for rice. [Moderate] [S27, S28, S30]

## Who should be careful
- **People with type 1 diabetes, or anyone dosing insulin from carbohydrate counts.** AI carbohydrate estimates missed ±10 g in 43% of real meals and about half of composite meals. Raven's estimates are not for insulin dosing. [Limited] [S19, S24]
- **People with a history of disordered eating.** Close tracking and repeated questions about amounts can be harmful. Offer looser logging and let them turn questions off. [Expert opinion]
- **People who eat out often or eat mixed dishes from other cuisines.** Restaurant items can carry 100+ kcal more than stated. A prompt tuned to one cuisine's portion sizes helped on that cuisine's photos but not on another dataset, so accuracy on one cuisine does not transfer. [Limited] [S13, S22]
- **People in a large deficit or bulking hard.** Large portions and high-fat meals are where estimates fall furthest short. Rely on the weight trend. [Moderate] [S12, S17]

## Sources
- [S1] Subar AF et al. 2003. Using intake biomarkers to evaluate the extent of dietary misreporting in a large sample of adults: the OPEN study. Am J Epidemiol. PMID: 12835280. — Biomarker study, n=484.
- [S2] Burrows TL et al. 2019. Validity of Dietary Assessment Methods When Compared to the Method of Doubly Labeled Water: A Systematic Review in Adults. Front Endocrinol (Lausanne). PMID: 31920966. — Systematic review, 59 studies, n=6298.
- [S3] Capling L et al. 2017. Validity of Dietary Assessment in Athletes: A Systematic Review. Nutrients. PMID: 29207495. — Systematic review/meta-analysis, 18 studies.
- [S4] Champagne CM et al. 2002. Energy intake and energy expenditure: a controlled study comparing dietitians and non-dietitians. J Am Diet Assoc. PMID: 12396160. — Controlled study, n=20.
- [S5] Lichtman SW et al. 1992. Discrepancy between self-reported and actual caloric intake and exercise in obese subjects. N Engl J Med. PMID: 1454084. — Clinical study, n=10 diet-resistant + 80 controls.
- [S6] Poppitt SD et al. 1998. Assessment of selective under-reporting of food intake by both obese and non-obese women in a metabolic facility. Int J Obes Relat Metab Disord. PMID: 9578234. — Covert-measurement study, n=33.
- [S7] Whitton C et al. 2022. A Systematic Review Examining Contributors to Misestimation of Food and Beverage Intake Based on Short-Term Self-Report Dietary Assessment Instruments Administered to Adults. Adv Nutr. PMID: 36041186. — Systematic review, 29 studies, n=2964.
- [S8] Ho DKN et al. 2020. Validity of image-based dietary assessment methods: A systematic review and meta-analysis. Clin Nutr. PMID: 32839035. — Meta-analysis, 13 studies, n=606.
- [S9] Martin CK et al. 2012. Validity of the Remote Food Photography Method (RFPM) for estimating energy and nutrient intake in near real-time. Obesity (Silver Spring). PMID: 22134199. — Validation vs doubly labelled water, n=40 + 50.
- [S10] Höchsmann C et al. 2026. The validity of measuring energy and nutrient intake with the Remote Food Photography Method (RFPM) in adolescents. Am J Clin Nutr. PMID: 42501948. — Validation study, n=45 + 22.
- [S11] Williamson DA et al. 2003. Comparison of digital photography to weighed and visual estimation of portion sizes. J Am Diet Assoc. PMID: 12963941. — Validation study, 60 test meals.
- [S12] Block JP et al. 2013. Consumers' estimation of calorie content at fast food restaurants: cross sectional observational study. BMJ. PMID: 23704170. — Cross-sectional, n=1877 adults + 1178 adolescents + 330 children.
- [S13] Urban LE et al. 2011. Accuracy of stated energy contents of restaurant foods. JAMA. PMID: 21771989. — Bomb calorimetry, 269 foods, 42 restaurants.
- [S14] Kirkpatrick SI et al. 2022. The Accuracy of Portion Size Reporting on Self-Administered Online 24-Hour Dietary Recalls Among Women With Low Incomes. J Acad Nutr Diet. PMID: 35390532. — Controlled feeding study, n=302.
- [S15] Hooper A et al. 2019. The Role of Various Forms of Training on Improved Accuracy of Food-Portion Estimation Skills: A Systematic Review of the Literature. Adv Nutr. PMID: 30629097. — Systematic review, 13 studies.
- [S16] Gibson AA et al. 2016. Accuracy of hands v. household measures as portion size estimation aids. J Nutr Sci. PMID: 27547392. — Lab study, n=67, 42 foods.
- [S17] O'Hara C et al. 2025. An Evaluation of ChatGPT for Nutrient Content Estimation from Meal Photographs. Nutrients. PMID: 40004936. — Evaluation, 114 meal photos, 7 dietitians.
- [S18] Rodríguez-Jiménez et al. 2025. Image-Based Dietary Energy and Macronutrients Estimation with ChatGPT-5: Cross-Source Evaluation Across Escalating Context Scenarios. Nutrients. PMID: 41305663. — Evaluation, 195 dishes.
- [S19] Gravellier et al. 2026. Image-Based Dietary Assessment Using Multimodal Large Language Models: Performance, Limitations, and Clinical Applicability in Diabetes. medRxiv (preprint, not peer reviewed). PMID: 42996283. — Benchmark, 8 models, 1680 photos.
- [S20] Vedovelli et al. 2026. Model architecture dominates nutritional estimation accuracy in vision-language systems. Sci Rep. PMID: 42350490. — Benchmark, 40 models vs nutritionists.
- [S21] Nakagawa et al. 2026. Prompt Engineering and Model Selection for LLM-Based Nutritional Estimation from Food Images: A Multi-Dataset Investigation. Nutrients. PMID: 42356404. — Benchmark, 3 models, 3 datasets.
- [S22] Nakagawa et al. 2026. A Japanese-Dietitian Prompt Systematically Shifts Portion Estimates in LLM-Based Nutrient Estimation from Food Images: A Multi-Dataset, Multi-Model Study. Nutrients. PMID: 42739063. — Benchmark, 6 models, n=2159 images.
- [S23] Mu et al. 2025. Benchmarking and Improving Foundation Model Dietary Estimates from Meal Images. ACM BCB. PMID: 42502812. — Benchmark, 7 models, 78 test meals.
- [S24] Johansen et al. 2026. Evaluating Accuracy of ChatGPT-4o in Automated Carbohydrate Estimation From Images as a Self-Management Tool for Adolescents With Type 1 Diabetes. J Diabetes Sci Technol. PMID: 41764031. — Evaluation, 240 images.
- [S25] Wang et al. 2026. Toward Robust AI-Assisted Dietary Assessment for Diabetes Self-Management: Quantifying and Decomposing Large Language Model Prediction Variability From Meal Images. JMIR Diabetes. PMID: 42696510. — Variability study, 20 image pairs, 60 repeats each.
- [S26] Yan et al. 2025. DietAI24 as a framework for comprehensive nutrition estimation using multimodal large language models. Commun Med (Lond). PMID: 41193610. — Method development and evaluation.
- [S27] USDA Agricultural Research Service. USDA Table of Cooking Yields for Meat and Poultry, Release 2 (PDF and CSV). https://agdatacommons.nal.usda.gov/articles/dataset/USDA_Table_of_Cooking_Yields_for_Meat_and_Poultry/24660864/1 (accessed 2026-12-15).
- [S28] FAO/INFOODS. Density Database Version 2.0 (2012). https://www.fao.org/4/ap815e/ap815e.pdf (accessed 2026-12-15).
- [S29] FAO. Food energy: methods of analysis and conversion factors, chapter 3. https://www.fao.org/4/y5022e/y5022e04.htm (accessed 2026-12-15).
- [S30] USDA Food and Nutrition Service. Food Buying Guide, Appendix B example: brown long-grain parboiled rice. https://foodbuyingguide.fns.usda.gov/AltText/AppendixB_Example9_Cereal_Rice (accessed 2026-12-15).
