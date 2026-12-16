---
title: Body composition and progress tracking
category: tracking
tags: [body-weight, trend-weight, ewma, adaptive-tdee, dexa, dxa, bia, smart-scale, skinfolds, navy-tape, progress-photos, waist, plateau, recomposition]
summary: Daily scale weight swings by about 0.5% from water, food and salt, so judge progress on a smoothed trend (EWMA, alpha 0.1) plus waist and performance, estimate real maintenance calories from 2-4 weeks of intake and trend slope, and treat every body-fat percentage (DXA included) as a device-specific estimate that is good for tracking change, not for an exact number.
last_reviewed: 2026-12-15
---

# Body composition and progress tracking

## Bottom line
- Weigh every morning after the toilet and before food or drink, and judge only the smoothed trend. Standardized morning weight varies by about 0.5% from day to day (about 0.4 kg or 0.9 lb at 80 kg) without any real change in fat. [Limited] [S1, S2, S3]
- Smooth weight with an EWMA: trend = yesterday's trend + 0.1 × (today's weight − yesterday's trend). Read a direction only after 7-14 days. [Expert opinion] [S6, S7]
- Estimate maintenance calories as average logged intake minus weight slope × about 6,500 kcal/kg (2,950 kcal/lb), over 14-28 days. In validation studies that inferred intake from weight change, the group average was within about 40 kcal/day, but about 200 kcal/day was a normal miss for one person; any logging error adds to that one-for-one. [Limited] [S10, S11, S14]
- Aim to lose 0.5-1% of body weight per week when cutting. [Moderate] [S7] Aim to gain 0.25-0.5% per week when building, and less if well trained. [Limited] [S40]
- Call it a plateau only after 4-8 weeks of a flat trend with good adherence. ISSN notes there is no agreed definition of a plateau, so this window is a Raven convention. Check logging accuracy first, then change intake by 100-200 kcal/day. [Expert opinion] [S7, S15]
- No home device gives an accurate body-fat percentage for one person. Use one device under the same conditions, read only change over months, and track waist and lifts alongside it. [Moderate] [S18, S26, S27]
- DXA is the best widely available scan, but it reads water and glycogen as lean mass. Under standardized conditions, a real change needs more than about 1.7 kg (3.7 lb) of fat mass or 2 kg (4.4 lb) of lean mass between scans, and more in large, trained men. [Limited] [S19, S20, S22]

## Why daily scale weight jumps around
From one day to the next, water, gut contents, glycogen and sodium change body weight far more than fat does. One healthy man weighed himself under strict morning conditions for almost 30 years. The day-to-day change had a standard deviation of 0.53% of body weight, rising to 0.69% between readings a week apart. That is roughly ±0.4 kg (±0.9 lb) for a 75 kg person. [Limited] [S1] This is a single person, so treat 0.5% as a typical figure rather than a rule.

Weight also follows a weekly rhythm. In 80 adults, it peaked on Sunday and Monday and fell through the week. [Limited] [S2] Among 1,421 people in a European weight-maintenance trial, the within-week swing was about 0.35%. Christmas added a mean 1.35% that was not fully lost in the following months. [Limited] [S3]

Other known sources of noise:
- **Menstrual cycle.** In 42 women, weight was about 0.45 kg (1 lb) higher during menstruation than in the first week of the cycle, almost all of it extracellular water. [Limited] [S4]
- **Glycogen.** The body stores glycogen with about 3-4 parts water. Cutting carbohydrate or calories sharply therefore causes a fast early drop that is not fat, and refeeding carbohydrate causes a fast regain. [Weak] [S5]
- **Travel, salt, new or hard training, and illness.** ISSN lists these as causes of apparent stalls. [Expert opinion] [S7]

What to do: weigh each morning after the toilet, before food or drink, on the same scale on a hard floor. Do not react to any single reading. Women who menstruate should use trend windows of at least 4 weeks so that a whole cycle is included. [Limited] [S1, S4]

## Exact EWMA formula for trend weight
Raven smooths daily weight with an exponentially weighted moving average (EWMA), as in John Walker's The Hacker's Diet. Walker's smoothing constant of 0.9 gives each new reading a weight of 0.1, which he likens to a 20-day simple moving average. [Expert opinion] [S6] Raven's formula, with W = morning weight and T = trend, in kg or lb:

- **Start:** T₀ = the mean of the first 3 readings (or the first reading if there is only one).
- **Each new reading:** Tₜ = Tₜ₋₁ + α × (Wₜ − Tₜ₋₁), with α = 0.1.
- **Missing days:** if g days have passed since the last reading, use α_g = 1 − 0.9^g. A 3-day gap gives α = 0.271. Do not invent readings for the missing days.
- **Variance shown to the user:** Wₜ − Tₜ. Positive means above trend.

The start and gap rules are Raven conventions. By arithmetic, a 1.5 kg (3.3 lb) water spike lifts the trend by only 0.15 kg. The trend also lags: when weight changes steadily by r per day, it runs about 9 days behind (9 × r). For rate of change, use the slope method in the adaptive TDEE algorithm, not the gap between today's trend and last week's.
Simpler smoothing also works. ISSN advises a 7-14-day rolling average plus a second measure such as waist, photos or performance. [Expert opinion] [S7] In a 2026 AI-coaching study, 18 people weighed in on 94% of days using Wi-Fi scales and reported little burden. [Limited] [S17]

What to do: make the trend the headline number. Show the raw reading smaller, with its variance.

## Adaptive TDEE: can weight trend reveal true maintenance calories?
Maintenance calories (TDEE) can be worked out from intake and weight change rather than from a formula: TDEE ≈ mean intake − (rate of weight change × energy per kg). In the CALERIE trial (140 people, 2 years), a model fed only starting details and repeated weights estimated changes in intake to within 40 kcal/day of doubly labelled water plus DXA on average. The individual error was 215 kcal/day (RMS). [Moderate] [S10] That model used weight data only. Raven's method uses logged intake instead, so any under-logging biases the TDEE estimate by the same amount. In supervised overfeeding, intake estimated from weight change was off by only −7 ± 193 kcal/day in inpatients, but it underestimated by 159 ± 270 kcal/day in free-living people. [Limited] [S11] In a dieting study, a model's intake estimate erred by −85 ± 227 kcal/day in people who only cut calories and by −156 ± 206 kcal/day in people who also exercised more. [Limited] [S12]

What this means: weight-based TDEE estimates are reliable for groups, but a miss of about 200 kcal/day is normal for one person. Raven therefore updates its estimate gradually.

## Adaptive TDEE algorithm: steps, confidence and update rules
Raven estimates maintenance calories (TDEE) from logged intake and the weight slope. Every step below is a Raven convention built on the intake-balance studies, not a validated product.
1. **Window:** the last 21 days. Minimum 14 days. Use 28 days for women who menstruate.
2. **Data rules:** at least 70% of days weighed (10 of 14, or 15 of 21). Intake fully logged on at least 6 of every 7 days. A partly logged day counts as missing. Fill missing intake days with the mean of logged days and lower the confidence by one level. For comparison, the MacroFactor app pauses its updates when more than 3 of 7 days are unlogged. This is a vendor's own description, not validated. [Expert opinion] [S16]
3. **Exclusions:** skip the first 14 days after starting or ending a diet or a big carbohydrate change. Measured from the start of a diet, weight lost by week 4 held only about 4,860 kcal/kg, against about 6,000-6,800 kcal/kg from week 6 onward. The 14-day cut-off is a Raven convention. [Limited] [S14, S5]
4. **Slope:** b = least-squares slope of the raw daily weights against day number (kg/day).
5. **Energy density ρ:** 6,500 kcal/kg (2,950 kcal/lb) by default, the middle of the 6,000-6,800 measured after the first weeks of a diet. Fat holds 39.5 MJ/kg (about 9,440 kcal/kg) and lean tissue 7.6 MJ/kg (about 1,820 kcal/kg), so ρ = 9,440 × f + 1,820 × (1 − f) for fat fraction f. The tissue energy values are from Hall. [Moderate] [S13] Using about 5,600 kcal/kg (f = 0.5) for a lean lifter gaining is a Raven assumption.
6. **Raw estimate:** TDEE_raw = mean intake − b × ρ.
7. **Precision:** SE = ρ × SE(b), where SE(b) = (SD of residuals) ÷ √(Σ(t − t̄)²). For n consecutive daily readings, Σ(t − t̄)² = n(n² − 1)/12, which is 770 for 21 days.
8. **Confidence:** High if SE ≤ 100 kcal and the window is at least 21 days. Medium if SE is 100-200 kcal. Low if SE is above 200 kcal or the data rules fail.
9. **Update:** TDEE_new = TDEE_old + w × (TDEE_raw − TDEE_old), with w = 0.5 for High, 0.25 for Medium and 0 for Low. Recompute weekly.
10. **Plausibility guard:** if TDEE_raw is below 1.2 × the equation-based RMR or above 2.4 × RMR, flag a likely logging or weighing problem and do not update.

Worked example: over 21 days, intake averages 2,200 kcal and the slope is −0.06 kg/day (−0.42 kg or −0.93 lb per week). TDEE_raw = 2,200 + 0.06 × 6,500 = 2,590 kcal. With a residual SD of 0.35 kg, SE(b) = 0.35 ÷ 27.7 = 0.0126 kg/day, so SE ≈ 82 kcal, which is High confidence. Water swings are correlated across days, so the true uncertainty is somewhat larger.

## How accurate DXA really is
DXA (dual-energy X-ray absorptiometry, often called DEXA) splits the body into fat, lean soft tissue and bone. It is the most practical scan available, but it is not a true gold standard. An IOC working group concluded that no method is universally accurate. Multi-compartment models are the closest to a criterion. [Strong] [S18]

**Repeatability.** In 20 active adults scanned under standard conditions, the precision error between consecutive days was about 0.63 kg for fat mass and 0.73 kg for lean mass. [Limited] [S19] Least significant change at 95% confidence is 2.77 × precision error. [Moderate] [S26] That puts the smallest real change at about 1.7 kg (3.7 lb) of fat or 2 kg of lean mass. In 32 resistance-trained men, consecutive-day error figures were about 1.6 kg for fat mass and 2.0 kg for fat-free mass. [Limited] [S20]

**Hydration and food distort lean mass.** A meal raised DXA lean soft tissue by up to 1.7% on average, and by over 4.5% in some individuals. An overnight fast cancelled the effect. [Limited] [S21] In 12 active men, dehydrating exercise lowered DXA lean mass by 1.7 kg. Two days of carbohydrate loading then raised it by 2.4 kg, with no change in fat. [Limited] [S22] Testing athletes fasted versus after eating led to changes being misread, sometimes in the wrong direction, over 6 months. [Limited] [S23]

**Machines disagree.** When the same 101 adults were scanned on three DXA models, the readings correlated closely. Converting between machines still left average biases of about 1 to 4 percentage points of body fat. [Limited] [S24] Against a 4-compartment model, DXA misjudged the make-up of weight change, and the error grew with baseline fatness. [Limited] [S25]

What to do: scan on the same machine, in the morning, fasted, rested, after voiding and in minimal clothing, with a similar previous 24 hours. Scan no more often than every 8-12 weeks, so that real change can exceed the 1.7-2 kg smallest real change. That interval is Raven's inference. [Limited] [S19, S21, S23]

## How accurate BIA and smart scales are
Bioelectrical impedance (BIA) estimates body water, and from it fat-free mass, from resistance to a small current. Anything that changes body water changes the result.

**For one person at one time, the number is unreliable.** A 2026 systematic review of 12 studies compared BIA with a 4-compartment model in healthy adults. Mean bias for body-fat percentage ranged from −3.5 to +4.4 points, and the limits of agreement typically spanned 15-20 points. For fat-free mass the limits often exceeded ±6 kg. [Moderate] [S27] In 44 women, BIA did not agree with DXA at the individual level. [Limited] [S29]

**Consumer devices vary widely.** One study tested 15 devices (14 consumer models) against a 4-compartment model in 73 adults. Standard errors ranged from 3.1 to 7.5 points of body fat, and the worst device read 11.7 points too high on average. Five foot-to-foot scales gave the same answer on repeat readings almost every time. The authors suspected these scales were built to stop readings from differing, so their apparent consistency may be built in rather than real. For change over 12-16 weeks (37 people), standard errors ranged from 1.7 to 2.6 points across devices. The 8-electrode hand-and-foot models and a few foot-to-foot scales tracked change best. About half the devices, mostly foot-to-foot scales, could not adequately detect change. [Limited] [S26]

**Food and fluid shift the reading.** After a meal, BIA fat-free mass rose about 2% on average and fat mass fell by up to 10% in some individuals. Unlike DXA, most BIA readings had not recovered after the next overnight fast. [Limited] [S21]

What to do: record a BIA scale's body-fat figure only under the same morning conditions as weight. Read it as a 4-8-week average, never compare it across devices, and weight it below waist and strength trends. [Limited] [S26, S27]

## Skinfolds and the Navy tape formula
**Skinfolds.** Calipers measure skin-and-fat thickness at standard sites, and an equation converts that to body fat. The Jackson-Pollock men's equations were built on 308 men and cross-validated on 95 more, with a standard error of about 0.0077 g/ml in body density. [Moderate] [S30] Converted with the Siri equation, that is roughly 3-3.5 percentage points of body fat (Raven's arithmetic). Taken by a trained measurer, skinfolds had the smallest consecutive-day error for fat mass in resistance-trained men, about 0.4-0.6 kg. [Limited] [S20] The IOC group notes that raw measures such as millimetres of skinfold remain useful for tracking change. [Strong] [S18]

What to do: when skinfolds are used, have the same trained person measure each time and track the sum of skinfolds in mm. Do not convert it to a percentage.

**Navy tape formula** (Hodgdon and Beckett, US Navy; all measurements in inches, so divide cm by 2.54): [Moderate] [S32]
- Men: %BF = 86.010 × log10(abdomen − neck) − 70.041 × log10(height) + 36.76. Measure the abdomen at its narrowest point above the hip bone (usually the navel in men) and the neck just below the larynx.
- Women: %BF = 163.205 × log10(waist + hip − neck) − 97.684 × log10(height) − 78.387. Measure the waist at its narrowest point and the hips at their widest.

Worked example: a man 70 in (178 cm) tall, with a 34 in (86 cm) abdomen and a 15 in (38 cm) neck, gets 86.010 × 1.279 − 70.041 × 1.845 + 36.76 ≈ 17.5%.

Accuracy is poor for individuals. In 31 college men, the Navy equation's total error against a 3-compartment model was 5.2 percentage points, which the authors called unacceptable. [Limited] [S33] The newer US Army one-site abdominal equation, using phone-scan circumferences in 96 young adults, was unbiased against DXA on average, but its limits of agreement were about ±10 points of body fat. [Limited] [S34] In 57 cadets in 2026, circumference-based equations had the largest errors of all field methods. [Limited] [S35]

What to do: use the tape, not the formula. A weekly waist measurement at the navel tracks central fat directly. After brief instruction, people's own measurements were within about 0.1 in of a technician's on average. [Limited] [S38]

## Progress photos and phone body-scan apps
Plain progress photos (same light, pose, distance and clothing, every 2-4 weeks) have not been validated as a measure of body fat. ISSN still lists photos, circumferences and clothing fit as acceptable progress measures. [Expert opinion] [S7]

Phone-photo body-fat apps are improving but not yet reliable for one person. In the first validation of a 2-photo algorithm trained on its developers' internal data (134 adults), the mean absolute error against DXA was 2.2 points (limits −5.5 to +4.7). [Limited] [S36] An independent 2026 test of three free apps in 57 adults found excellent repeatability, but all three underestimated body fat by 1.2-2.1 points against DXA, and none was equivalent within ±2 points. The apps also disagreed with each other. [Limited] [S37] Over 12 weeks in cadets, a 3D phone scan was among the best field methods for tracking change in body fat. [Limited] [S35]

What to do: photos and phone apps can track a trend if the same app and setup are used each time. Do not treat the percentage they show as the true value.

## How often to measure each thing
These frequencies are Raven's defaults, chosen to match each method's noise.

| Measure | How often | Read it as |
|---|---|---|
| Morning weight | Daily (at least 4 days a week) | EWMA trend and 2-4-week slope |
| Waist at navel | Weekly, same morning | 4-week change; aim to detect about 1 cm (0.4 in) or more |
| Training log (loads, reps) | Every session | Rising performance during a cut means lean mass is likely being kept |
| Photos | Every 2-4 weeks | Side-by-side comparisons months apart |
| BIA scale body fat | With weigh-ins | 4-8-week average only |
| DXA | No more than every 8-12 weeks | Change bigger than about 2 kg |

Self-weighing helps as part of a programme. In a meta-analysis of RCTs, programmes that included it beat minimal-contact control by 3.4 kg. Daily and weekly weighing did not differ significantly. Self-weighing alone was not shown to work (−0.5 kg, not significant, in one trial). [Moderate] [S8] In a 6-month RCT of 91 overweight adults, daily weighing did not raise depression, binge eating or anorexic thinking. [Limited] [S9]

## Realistic timelines
**The first 1-2 weeks.** A new diet often brings a large early drop, much of it glycogen and water, so do not project it forward. [Weak] [S5, S14]

**Fat loss.** ISSN recommends 0.5-1.0% of body weight per week for lean, athletic people, to keep lean mass. [Moderate] [S7] At 80 kg (176 lb), that is about 0.4-0.8 kg (0.9-1.8 lb) per week, or about 3-6 kg (7-13 lb) over 8 weeks. Under a fixed calorie cut, loss slows as the body shrinks. On Hall's model, half of the eventual change takes about a year, and each lasting 24 kcal/day (100 kJ) change in intake eventually moves weight by about 1 kg. [Limited] [S13]

**Muscle gain.** In a meta-analysis of 111 studies (1,927 healthy men aged 18-40), resistance training lasting 2 weeks to 1 year added about 1.5 kg (3.3 lb) of muscle mass on average, with wide spread between studies (0 to 7.2 kg). [Moderate] [S39] Trained people gain more slowly. Reviews suggest a weight-gain rate of about 0.25-0.5% of body weight per week for novice and intermediate lifters, and less for advanced lifters. [Limited] [S40] In trained lifters, faster weight gain mostly added skinfold thickness (fat) rather than muscle. [Limited] [S41]

**Recomposition.** Losing fat and gaining muscle at the same time is common in beginners and in people with more body fat. It is smaller in lean, trained people. [Limited] [S43] During recomposition, scale weight can stay flat while waist falls and lifts rise. [Expert opinion] [S7]

## When to change the plan
Raven applies these rules to the trend and slope, never to single readings. The thresholds are Raven conventions based on ISSN advice. [Expert opinion] [S7]

1. **Too early to judge:** fewer than 14 days of data, or within 14 days of a big diet change. Make no change.
2. **Cutting, rate on target (0.5-1%/week):** make no change.
3. **Cutting, rate below half the target for 3 or more weeks:** first audit the logging. Under-reporting of 25-50% is common in people with overweight, and even dietitians under-report by about 10%. [Moderate] [S7] Then lower intake by 100-200 kcal/day, or add daily steps. Recheck after 2-3 weeks.
4. **Cutting, losing faster than about 1%/week for 2 or more weeks after the first 2 weeks:** raise intake by 100-200 kcal/day to protect lean mass. [Limited] [S7]
5. **True plateau:** 4-8 weeks with a flat trend despite good adherence. Either make a small cut or plan a maintenance phase. Modelling suggests most stalls around 6 months come from lapses in adherence, not from metabolism. [Limited] [S15]
6. **Gaining, above 0.5%/week with waist rising steadily:** lower intake by 100-200 kcal/day. [Limited] [S40, S41]
7. **Weight flat, waist falling and lifts rising:** this is recomposition. Make no change. [Expert opinion] [S7, S43]

Change calories no more often than every 2 weeks. Change by no more than 200 kcal/day at a time.

## What people get wrong
- **Reacting to one weigh-in.** A 0.5 kg (1 lb) overnight change is within normal noise. [Limited] [S1]
- **Trusting a body-fat percentage as a true number.** Home BIA, tape formulas and apps can be off by 5-10 points for one person. Even DXA machines disagree with each other by 1-4 points. [Moderate] [S24, S26, S27, S34]
- **Reading a post-carb-load or post-meal DXA "lean gain" as muscle.** Lean mass on DXA can rise by 2.4 kg from glycogen and water alone. [Limited] [S22]
- **Taking a consistent scale reading as proof of accuracy.** Some consumer scales appear to lock their repeat readings. [Limited] [S26]

## Who should be careful
- **Anyone with a current or past eating disorder, or who feels distress at weighing.** The RCT showing no harm from daily weighing studied overweight adults without such history. [Limited] [S9] In these people, prefer infrequent or blinded weighing, performance goals and clinical support.
- **Women who menstruate.** Expect about 0.5 kg (1 lb) of water around menstruation. Use 4-week windows. [Limited] [S4]
- **Lean athletes judging small changes.** Real change can be smaller than the error of every method. Use standardized DXA or skinfolds by the same tester. [Limited] [S20, S23]
- **Anyone with heart, kidney or liver disease, swelling, or on diuretics.** Weight changes there mainly reflect fluid. These people need medical monitoring. [Limited] [S1]
- **Anyone losing weight very fast** (for example on very-low-energy diets). About 25% of the weight lost on such diets is commonly lean mass. Track strength and, where possible, DXA. [Moderate] [S7]

## Sources
- [S1] Schneditz D et al. 2023. Day-to-day variability in euvolemic body mass. Ren Fail. PMID: 37955103. — Single-subject longitudinal record, 9,521 days.
- [S2] Orsama AL et al. 2014. Weight rhythms: weight increases during weekends and decreases during weekdays. Obes Facts. PMID: 24504358. — Retrospective cohort, n=80.
- [S3] Turicchi J et al. 2020. Weekly, seasonal and holiday body weight fluctuation patterns among individuals engaged in a European multi-centre behavioural weight loss maintenance intervention. PLoS One. PMID: 32353079. — Analysis of RCT cohort, n=1,062-1,421.
- [S4] Kanellakis S et al. 2023. Changes in body weight and body composition during the menstrual cycle. Am J Hum Biol. PMID: 37395124. — Observational, n=42.
- [S5] Kreitzman SN et al. 1992. Glycogen storage: illusions of easy weight loss, excessive weight regain, and distortions in estimates of body composition. Am J Clin Nutr. PMID: 1615908. — Mechanistic study and review, n=11.
- [S6] Walker J. The Hacker's Diet: Signal and Noise. https://www.fourmilab.ch/hackdiet/e4/signalnoise.html (accessed 2026-12-15).
- [S7] Aragon AA et al. 2026. International Society of Sports Nutrition position stand: diets for body weight reduction. J Int Soc Sports Nutr. PMID: 42867412. — Position stand.
- [S8] Madigan CD et al. 2015. Is self-weighing an effective tool for weight loss: a systematic literature review and meta-analysis. Int J Behav Nutr Phys Act. PMID: 26293454. — Meta-analysis of RCTs.
- [S9] Steinberg DM et al. 2014. Daily self-weighing and adverse psychological outcomes: a randomized controlled trial. Am J Prev Med. PMID: 24355668. — RCT, n=91.
- [S10] Sanghvi A et al. 2015. Validation of an inexpensive and accurate mathematical method to measure long-term changes in free-living energy intake. Am J Clin Nutr. PMID: 26040640. — Validation against DLW/DXA, n=140.
- [S11] Gilmore LA et al. 2014. An objective estimate of energy intake during weight gain using the intake-balance method. Am J Clin Nutr. PMID: 25057153. — Validation in controlled overfeeding.
- [S12] Gerving C et al. 2022. Predicting energy intake in adults who are dieting and exercising. Int J Obes (Lond). PMID: 35987955. — Model validation.
- [S13] Hall KD et al. 2011. Quantification of the effect of energy imbalance on bodyweight. Lancet. PMID: 21872751. — Modelling study.
- [S14] Heymsfield SB et al. 2012. Energy content of weight loss: kinetic features during voluntary caloric restriction. Metabolism. PMID: 22257646. — Cohort analysis, n=23 + 75.
- [S15] Thomas DM et al. 2014. Effect of dietary adherence on the body weight plateau: a mathematical model incorporating intermittent compliance with energy intake prescription. Am J Clin Nutr. PMID: 25080458. — Modelling with trial data.
- [S16] MacroFactor. An In-Depth Look at MacroFactor's New V3 Expenditure Algorithm. https://macrofactor.com/expenditure-v3/ (accessed 2026-12-15).
- [S17] Daw J et al. 2026. Novel energy balance tracking to support personalised AI health coaching: a real-world evaluation of the ENHANCE framework. Int J Obes (Lond). PMID: 42120596. — Observational, n=18 analysed.
- [S18] Ackland TR et al. 2012. Current status of body composition assessment in sport: review and position statement on behalf of the ad hoc research working group on body composition health and performance, under the auspices of the I.O.C. Medical Commission. Sports Med. PMID: 22303996. — IOC position statement.
- [S19] Slater G et al. 2023. Impact of 24-Hr Diet and Physical Activity Control on Short-Term Precision Error of Dual-Energy X-Ray Absorptiometry Physique Assessment. Int J Sport Nutr Exerc Metab. PMID: 36270627. — Precision study, n=20.
- [S20] Farley A et al. 2021. Short-Term Precision Error of Body Composition Assessment Methods in Resistance-Trained Male Athletes. Int J Sport Nutr Exerc Metab. PMID: 33186896. — Precision study, n=32.
- [S21] Tinsley GM et al. 2017. Impact of Acute Dietary Manipulations on DXA and BIA Body Composition Estimates. Med Sci Sports Exerc. PMID: 27875499. — Crossover, n=48.
- [S22] Toomey CM et al. 2017. The effect of hydration status on the measurement of lean tissue mass by dual-energy X-ray absorptiometry. Eur J Appl Physiol. PMID: 28204901. — Experimental, n=12.
- [S23] Kerr A et al. 2018. Influence of subject presentation on interpretation of body composition change after 6 months of self-selected training and diet in athletic males. Eur J Appl Physiol. PMID: 29633017. — Longitudinal, n=30.
- [S24] Siekman A et al. 2026. Conversion of DXA body composition measurements across different devices: A standardized approach. Eur J Clin Nutr. PMID: 41986464. — Cross-device validation, n=101.
- [S25] Pourhassan M et al. 2013. Impact of body-composition methodology on the composition of weight loss and weight gain. Eur J Clin Nutr. PMID: 23422922. — Method comparison, n=83.
- [S26] Siedler MR et al. 2023. Assessing the reliability and cross-sectional and longitudinal validity of fifteen bioelectrical impedance analysis devices. Br J Nutr. PMID: 36404739. — Validation vs 4C, n=73 (37 longitudinal).
- [S27] Oliver T et al. 2026. The Validity of Bioelectrical Impedance Analysis Compared to a Four-Compartment Model in Healthy Adults: A Systematic Review. J Funct Morphol Kinesiol. PMID: 41718193. — Systematic review, 12 studies.
- [S29] Oliver T et al. 2026. Precision, least significant change and validity of body composition estimates from bioelectrical impedance analysis, 3D-optical scanning, and dual X-ray absorptiometry. Clin Nutr ESPEN. PMID: 41662990. — Validation, n=44 women.
- [S30] Jackson AS, Pollock ML. 1978. Generalized equations for predicting body density of men. Br J Nutr. PMID: 718832. — Derivation n=308, validation n=95.
- [S32] LibreTexts (Irvine Valley College). Part B4: The U.S. Navy body fat estimation formula. https://med.libretexts.org/Courses/Irvine_Valley_College/Physiology_Labs_at_Home/03:_Anthropometrics/3.02:_Part_B-_Circumference_Measures/3.2.04:_Part_B4-_The_U.S._Navy_body_fat_estimation_formula (accessed 2026-12-15).
- [S33] Moon JR et al. 2008. Percent body fat estimations in college men using field and laboratory methods: a three-compartment model approach. Dyn Med. PMID: 18426582. — Validation, n=31.
- [S34] Florez CM et al. 2024. Body composition estimation from mobile phone three-dimensional imaging: evaluation of the USA army one-site method. Br J Nutr. PMID: 39411840. — Validation vs 4C and DXA, n=96.
- [S35] Graybeal AJ et al. 2026. Cross-Sectional and Longitudinal Validity of Automated Body Composition Methods in U.S. Air Force Reserve Officers' Training Corps Cadets Throughout a 12-Week Physical Training Program: The Supporting Tactical Athlete Readiness Program. Mil Med. PMID: 41934316. — Validation, n=57 (50 longitudinal).
- [S36] Majmudar MD et al. 2022. Smartphone camera based assessment of adiposity: a validation study. NPJ Digit Med. PMID: 35768575. — Validation vs DXA, n=134.
- [S37] Encarnação S et al. 2026. Accuracy, repeatability, and interchangeability of smartphone-based digital anthropometry using multi- and dual-image approaches for body fat estimation. Clin Nutr ESPEN. PMID: 42303133. — Validation vs DXA, n=57.
- [S38] Barrios P et al. 2016. Reliability and criterion validity of self-measured waist, hip, and neck circumferences. BMC Med Res Methodol. PMID: 27145829. — Validation, n=41.
- [S39] Benito PJ et al. 2020. A Systematic Review with Meta-Analysis of the Effect of Resistance Training on Whole-Body Muscle Growth in Healthy Adult Males. Int J Environ Res Public Health. PMID: 32079265. — Meta-analysis, 111 studies, n=1,927.
- [S40] Iraki J et al. 2019. Nutrition Recommendations for Bodybuilders in the Off-Season: A Narrative Review. Sports (Basel). PMID: 31247944. — Narrative review.
- [S41] Helms ER et al. 2023. Effect of Small and Large Energy Surpluses on Strength, Muscle, and Skinfold Thickness in Resistance-Trained Individuals: A Parallel Groups Design. Sports Med Open. PMID: 37914977. — Randomised trial, n=21 (17 completers).
- [S43] Naddafha S et al. 2026. Body recomposition in adults: mechanisms, modulators, and practical algorithms for simultaneous skeletal muscle mass gain and fat mass loss. J Int Soc Sports Nutr. PMID: 43007655. — Narrative review.
