---
title: HRV, strain, recovery scores and wearables
category: tracking
tags: [hrv, rmssd, resting-heart-rate, respiratory-rate, skin-temperature, sleep-staging, whoop, oura, garmin, apple-watch, recovery-score, strain, readiness, calorie-burn, energy-expenditure, hrv-guided-training, wearables]
summary: Wearables measure overnight resting heart rate well and overnight HRV reasonably well, but they guess at sleep stages and calories burned, and recovery and strain scores are unvalidated proprietary estimates. Use a 7-day HRV and resting heart rate trend plus how you feel to shift hard sessions by a day or two; never let one morning's score or the calorie readout run the plan.
last_reviewed: 2026-12-15
---

# HRV, strain, recovery scores and wearables

## Bottom line
- Trust the overnight resting heart rate (RHR) most. Good rings and straps are within about 2-3% of an ECG. Trust overnight HRV less: typical error is about 6-16% depending on the device. Look at the trend, not single nights. [Moderate] [S14, S15, S17]
- Judge HRV and RHR against your own 7-day rolling average, not against other people or a single morning. A daily HRV number naturally moves by roughly 3-13% from one day to the next. [Moderate] [S8, S9, S18, S27]
- HRV-guided endurance training gives at most a small edge over a well-planned fixed program. It improves performance by about 0.1-0.2 standard deviations, and the difference is not statistically clear. It mainly helps by moving hard sessions off bad days, often with fewer hard sessions in total. [Moderate] [S1, S2, S4]
- Treat recovery, readiness and strain scores as rough summaries, not measurements. Their formulas are secret. In the one independent test found, in college swimmers, WHOOP Recovery and Strain did not track questionnaire stress or recovery, while plain HRV did. [Limited] [S29, S37, S7]
- Do not eat back the calories a watch says you burned. No wrist device in a 60-person lab study got calorie error below 20%. During weight training, watch calorie estimates barely match measured burn. [Strong] [S22, S23, S25]
- Wearables detect sleep vs wake reasonably, about 86-89% agreement with a sleep lab, though they miss many short wakings. They get light, deep and REM sleep right only about 50-65% of the time. Use total sleep time and timing; ignore nightly deep and REM numbers. [Moderate] [S15, S16, S19]
- How you feel beats the device when they disagree. Self-reported mood, stress, soreness and fatigue track training load better than objective markers. [Moderate] [S12]

## What a wearable actually measures
Wrist straps, watches and rings shine green or infrared light into the skin (photoplethysmography, PPG) and read the pulse wave. From the pulse they derive heart rate, heart rate variability, breathing rate and, with an accelerometer, movement and sleep. Some also have a skin thermometer. Everything else, including sleep stages, calories, "strain", "recovery", "readiness" and "body battery", is a model built on those few signals. [Strong] [S22, S37]

HRV is the beat-to-beat variation in heart timing. Wearables usually report RMSSD in milliseconds, which mainly reflects parasympathetic (vagal) activity. Higher HRV relative to your own normal usually means a more rested nervous system. Wearables compute it from pulse-to-pulse intervals rather than true ECG beats. A 2026 meta-analysis found PPG-derived RMSSD agreed reasonably with ECG at rest in controlled conditions. The authors warned the pooled data came from only 10 studies, and the results cannot be assumed to hold during sleep, exercise or daily life. [Moderate] [S28]

WHOOP's own developer documentation says Recovery is a 0-100% score built from the previous day and sleep. Its listed inputs are RHR, HRV, respiratory rate, sleep, skin temperature and blood oxygen. Green is 67-100%, yellow 34-66% and red 0-33%. Strain is a nonlinear 0-21 scale "based on the Borg scale" and is personalised to each user, but WHOOP does not publish the weights or formula. Other brands' readiness scores work the same way. [Expert opinion] [S37]

## How accurate overnight heart rate and HRV are
A 2025 study tested five devices on 13 healthy adults over 536 nights against a chest ECG. For RHR, Oura Gen 3 and Gen 4 had about 1.7-1.9% mean absolute error, WHOOP 4.0 3.0% and Polar 2.7%. For HRV, Oura Gen 4 had about 6% error, Oura Gen 3 7%, WHOOP 8%, Garmin Fenix 6 10.5% and Polar 16%. [Limited] [S14]

In a one-night lab study of 53 adults, WHOOP 3.0 read heart rate within about 0.7 beats per minute of the ECG. It underestimated HRV by about 4.5 ms, with limits of agreement from -2.9 to +12.3 ms. WHOOP staff, blinded to the ECG, supplied the beat-interval data for this study. [Limited] [S15] A separate WHOOP validation in 6 young adults found heart-rate error far below normal day-to-day swings. HRV (ln RMSSD) error of about ±6% was close to or above the smallest change worth acting on. In other words, a small HRV dip may be measurement noise. [Limited] [S17]

Accuracy falls when you move. In a 2026 study, 70 men did bench press, rows, squats and deadlifts wearing four smartwatches. Right after each set, two of the watches underestimated heart rate by about 20-26 beats per minute. The Apple Watch stayed closest to the ECG. [Limited] [S25]

What to do: trust overnight RHR from a mainstream ring or strap (Garmin RHR was not assessable in the 2025 study). Treat single-night HRV changes smaller than about 10% as probable noise; this cut-off is a judgment based on the error figures above. Wear the device the same way every night, and don't compare numbers across brands; they use different algorithms. [Expert opinion] [S14, S17]

## How to read HRV and resting heart rate day to day
Single-day HRV is noisy. In elite water polo players wearing WHOOP, the weekly coefficient of variation of ln RMSSD was about 5.4%, and for heart rate about 7.6%. That is normal biological swing, not a warning. [Limited] [S18] A 2026 analysis of over 21,000 wearable users found that at least 5 of 7 nights are needed to estimate weekly HRV variability reliably. [Limited] [S27]

Trained-athlete research therefore averages daily ln RMSSD over a week, or uses a rolling average, and compares it with the person's longer baseline. In 21 male triathletes pushed into short-term overreaching, single weekly readings missed the change; the weekly average of daily readings caught it. Note the change was a rise in HRV, not a fall. [Limited] [S10, S8] Buchheit advises endurance athletes to record HRV on waking at least 3-4 times a week, averaged, and judging any change against the measurement error and the smallest worthwhile change. [Expert opinion] [S9]

Read HRV and RHR together. A falling 7-day HRV with a rising RHR, poor sleep and feeling flat suggests fatigue or illness. A falling HRV with a falling RHR can occur in very fit endurance athletes and may reflect "saturation" rather than fatigue. [Expert opinion] [S8, S9]

What to do: act on a trend, not a morning. A reasonable rule is a 7-day HRV average clearly below your normal range for 2-3 days, together with RHR up several beats or poor sleep and mood. Then swap the next hard session for an easy one. [Expert opinion] [S9, S4]

## HRV-guided training: what the trials found
HRV-guided training means doing hard sessions on days when morning HRV is at or above your normal range and easy sessions or rest when it is below. In the first trial (2007), 26 moderately fit men ran for 4 weeks. The HRV group improved maximal running speed more (0.9 vs 0.5 km/h; about 0.6 vs 0.3 mph). Only the HRV group gained peak VO2 significantly, but the between-group difference in VO2 gain was not significant; the trained groups had only 8-9 men each. [Limited] [S3] In an 8-week trial of 53 moderately active adults, VO2peak gains did not differ between groups. HRV-guided men gained more maximal cycling workload (30 vs 18 W). HRV-guided women gained as much workload with about 1.8 rather than about 2.8 vigorous sessions a week. [Limited] [S5]

In 40 recreational runners over 8 weeks, the HRV group did fewer moderate and hard sessions (13 vs 18). Its 3000 m time improved 2.1%, versus a non-significant 1.1% in the fixed-plan group; the between-group difference was small (effect size 0.42). VO2max improved in both groups. [Limited] [S4] In 20 well-trained cyclists, HRV guidance and block periodisation ended with similar fitness and performance. [Limited] [S6] In a 2025 trial of 28 recreational runners, a race-pace plan improved 7 km time-trial performance most. The HRV group improved threshold markers more but also gained fat mass. No group-by-time differences were significant. [Limited] [S30]

The meta-analyses agree. A 2021 meta-analysis found HRV guidance clearly improved HRV itself (SMD 0.50). It gave only small, non-significant edges for VO2max (SMD 0.20) and endurance performance (SMD 0.20). [Moderate] [S1] Another 2021 meta-analysis of 8 studies and 198 people found a benefit on submaximal markers that the authors called medium (g = 0.30). It found no significant effect on performance or VO2peak, but fewer non-responders. [Moderate] [S2] No meta-analysis newer than 2021 was found; a 2026 critical review still calls the decision rules non-standardised. [Expert opinion] [S7]

## Does HRV tell a lifter when to train?
Almost all HRV-guided trials used endurance training, mostly running and cycling. There is little evidence that morning HRV predicts strength readiness, and no HRV-guided strength trial in healthy lifters turned up in this review. Eight trained men did an exhausting squat session (8×10 at 70% 1RM). Over 72 h, HRV recovery and bar-speed recovery followed different time courses, with no within-person link between them. [Limited] [S13]

What to do: for lifting, judge readiness by warm-up bar speed, how the first working sets feel, and reps in reserve, not by the recovery score. A lifter with a red recovery score who warms up normally can usually train as planned. [Expert opinion] [S13, S12]

## Recovery and strain scores: evidence for and against
Evidence for: in 389 professional golfers over 35,140 nights, a 10-point higher wearable composite recovery score was linked to a slightly lower (better) golf score (about 0.24 within a golfer, 0.48 between golfers, in the study's score units). Within-season improvements in HRV and sleep consistency were also linked to better scores. These are associations in observational data. [Limited] [S26] In one elite junior swimmer, WHOOP Activity Strain tracked session RPE and distance swum. [Weak] [S31]

Evidence against: 23 NCAA swimmers were tested during heavy training. Lower HRV went with metabolic suppression from under-eating (81 vs 110 ms) and with higher stress. WHOOP Recovery and Strain did not correlate with stress or recovery questionnaires overall, and none of the WHOOP measures did in women. In men, higher strain oddly went with less stress. [Limited] [S29] A 2026 review warns that proprietary metrics "lack transparency and may oversimplify training decisions". [Expert opinion] [S7] Interviews with 17 WHOOP and Oura owners found experienced users treat scores as one input and rely on their own judgment. [Weak] [S32]

The plain conclusion: the raw inputs (RHR, HRV, sleep duration) have evidence; the composite scores add a black-box layer that has not been independently validated against performance. Overreached athletes can even show higher HRV, so a "green" day doesn't rule out accumulated fatigue. [Moderate] [S10, S11]

## Sleep staging: what to believe
Wearables are good at whether you were asleep and poor at which stage. In a 53-person lab night, six devices agreed with polysomnography 86-89% on sleep vs wake. On stages they agreed only 50-65%, with Oura and WHOOP near 60%. [Moderate] [S15] In a 12-person, 86-night lab validation where WHOOP scored the sleep with its own algorithm, WHOOP overestimated total sleep time by about 8 min on average. Four-stage agreement was 64%, and the strap caught only 51% of wake periods. [Limited] [S16] Researchers entered the bedtimes manually, so everyday accuracy may be lower. A 2024 review found WHOOP close on deep sleep but off on REM by about 21 min a night. [Limited] [S20]

A 2025 meta-analysis of 24 studies (798 people) found wrist devices underestimated total sleep time by about 17 minutes on average. They overestimated wake after sleep onset by about 13 minutes and underestimated sleep efficiency by about 5 percentage points. [Moderate] [S19] In 19 adults aged 56-80, Fitbit and Oura underestimated total sleep by about 75 min, and three of four devices overestimated deep sleep by 70-97 min. [Limited] [S21]

What to do: use the device for bedtime, wake time, regularity and rough total sleep. Do not change behaviour because of one night's "low deep sleep" or "low REM". Chasing perfect sleep scores can itself cause insomnia; clinicians call this orthosomnia. [Limited] [S33, S34]

## Respiratory rate and skin temperature
Overnight respiratory rate is usually very stable, so a rise is informative. A Samsung watch tested on 195 sleep-clinic patients was within about 1.1 breaths per minute of a nasal sensor on overnight average. Accuracy was lower in severe sleep apnoea. [Limited] [S35] In 14 female college athletes wearing WHOOP, respiratory rate rose 3 days before a positive COVID test. RHR rose and HRV fell the day before. [Limited] [S36]

Skin temperature is measured at the wrist or finger, not the core. Its value is in deviations from your baseline. In 63,153 Oura users, an algorithm trained on 73 confirmed cases flagged COVID-19 about 2.75 days before people sought testing, with 82% sensitivity and 63% specificity. Adding temperature improved accuracy. [Limited] [S38] In naturally cycling women, finger temperature rises after ovulation and RHR changes across the cycle. A meta-analysis found vagal HRV falls from the follicular to the luteal phase (d = -0.39), and falls most before menstruation. [Moderate] [S39, S40]

What to do: a combined rise in respiratory rate, skin temperature and RHR with an HRV drop is a useful early illness flag. Train easy that day and check symptoms. A woman's luteal-phase HRV dip is expected; compare it with the same phase of earlier cycles rather than reading it as fatigue. [Limited] [S36, S38, S40]

## Calorie burn: the least accurate number on the watch
A meta-analysis of 60 studies found wrist and arm calorie estimates varied widely by activity, with very high heterogeneity. [Strong] [S24] An umbrella review of 24 systematic reviews found that, for calorie burn, the average bias was of about -3%, with errors across reviews ranging from about -21% to +15%. [Strong] [S22] In 60 diverse adults, no wrist device got calorie error below 20%, while most got heart rate within 5%. [Limited] [S23] A 2025 meta-analysis of 56 Apple Watch studies found heart rate accurate, but every calorie subgroup exceeded the 10% error threshold. [Moderate] [S41] In 70 men lifting weights, watch calorie estimates showed essentially no agreement with measured burn (ICC 0.02-0.03). [Limited] [S25]

What to do: set calorie targets from bodyweight trend and food logs, not watch burn. If someone eats back a 600 kcal "workout burn" that was really 400 kcal, they eat 200 kcal more than planned that day; repeated daily, that erases much of a typical deficit. Use the watch's calorie number only to compare similar sessions with each other. [Expert opinion] [S22, S23]

## Alcohol, hard sessions and heat: what else moves HRV
Alcohol is the most reliable mover. In over 20,000 WHOOP users across 5 million days, drinking one more than a person's usual, compared with one fewer (a two-drink difference), was linked to about 2.4-2.8 bpm higher nocturnal RHR and 3.3-3.8 ms lower HRV. The effect was larger in women and younger adults. Drinking earlier and sleeping longer reduced it. The study was WHOOP-funded with WHOOP-employed authors. [Limited] [S42] Training itself moves HRV. Buchheit's review notes that easy aerobic work tends to raise vagal HRV within 24 h, while intense sessions lower it for 1-2 days. Several days of hot-weather racing raised HRV in runners who felt more fatigued, probably through plasma-volume changes. Illness and the menstrual cycle also shift HRV. A dip after a hard interval day is expected, and an HRV rise in the heat is not proof of being fresh. [Expert opinion] [S9, S40]

## How a coach should use recovery data
1. Build a baseline first: wear the device nightly for 2-4 weeks before acting on it. [Expert opinion] [S9, S27]
2. Plan the week in advance. Use HRV and RHR trends only to move a hard session by a day or two, or make it easier. Do not use them to rewrite the plan. [Moderate] [S1, S4]
3. Ask how the person feels. Mood, stress, soreness and fatigue track training load more sensitively than objective markers. [Moderate] [S12] In a small cyclist study (28 finishers of 116 enrolled, about 4 weeks, no fixed-plan group), adding well-being scores, or well-being plus RHR, to HRV gave larger 1-min or 5-min power gains than HRV alone; 20-min and FTP differences were not significant. [Limited] [S43]
4. Look for agreement. A low 7-day HRV, raised RHR, poor sleep and poor mood together justify an easy day. One red score with a person who feels good and lifts well does not. [Expert opinion] [S9, S10]
5. If the numbers stay down for more than a week, look at sleep, alcohol, illness, life stress and under-eating before blaming training. [Limited] [S29, S42]

## When to ignore the device
- Ignore a single low score when warm-ups feel normal; performance on the day is the better test. [Expert opinion] [S13, S12]
- Ignore nightly deep and REM sleep numbers, and any calorie-burn figure, for decisions. [Moderate] [S15, S16, S23, S24]
- Ignore scores from the first nights on a new device, after changing wrist or fit, or after a firmware update that changes the algorithm. [Expert opinion] [S14, S7]
- Ignore the device if tracking is causing anxiety about sleep or training. Stopping tracking is a reasonable choice for people prone to health anxiety. [Expert opinion] [S34]

## What people get wrong
- Comparing their HRV with other people's. HRV differs widely between healthy people (in professional golfers it averaged 64 ms with a standard deviation of 28 ms) and is lower in midlife; only your own trend matters. [Limited] [S26, S39]
- Thinking a green score means go all-out. Overreached endurance athletes can show rising HRV, so the score can miss fatigue. [Moderate] [S10, S11]
- Treating the recovery score as validated science. The inputs have evidence; the composite score has little independent support. [Limited] [S29, S7]
- Eating back watch calories during a fat-loss phase. [Strong] [S22, S23]
- Believing the device is the expert. A review of 56 studies found self-reported well-being tracked training load better than objective markers, and in swimmers the WHOOP composite scores did not track questionnaire stress. [Moderate] [S12, S29]

## Who should be careful
- People with arrhythmias such as atrial fibrillation or frequent ectopic beats get distorted HRV readings. They should not use HRV for training decisions and should see a doctor about irregular-rhythm alerts. [Expert opinion]
- People with insomnia, health anxiety or perfectionism are at risk of orthosomnia from nightly sleep scores. [Expert opinion] [S34, S33]
- Women: expect a luteal-phase HRV dip and temperature rise; interpret against the cycle. [Moderate] [S40, S39]
- People eating little: falling HRV during a diet may reflect low energy availability; check intake. [Limited] [S29]
- Anyone with chest pain, fainting or a resting heart rate that stays unusually high should see a doctor, whatever the app says. [Expert opinion]

## Sources
- [S1] Manresa-Rocamora A et al. 2021. Heart Rate Variability-Guided Training for Enhancing Cardiac-Vagal Modulation, Aerobic Fitness, and Endurance Performance: A Methodological Systematic Review with Meta-Analysis. Int J Environ Res Public Health. PMID: 34639599. — Meta-analysis of controlled trials.
- [S2] Düking P et al. 2021. Monitoring and adapting endurance training on the basis of heart rate variability monitored by wearable technologies: A systematic review with meta-analysis. J Sci Med Sport. PMID: 34489178. — Meta-analysis, 8 studies, n=198.
- [S3] Kiviniemi AM et al. 2007. Endurance training guided individually by daily heart rate variability measurements. Eur J Appl Physiol. PMID: 17849143. — RCT, n=26 moderately fit men, 4 weeks.
- [S4] Vesterinen V et al. 2016. Individual Endurance Training Prescription with Heart Rate Variability. Med Sci Sports Exerc. PMID: 26909534. — RCT, n=40 recreational runners, 8 weeks.
- [S5] Kiviniemi AM et al. 2010. Daily exercise prescription on the basis of HR variability among men and women. Med Sci Sports Exerc. PMID: 20575165. — RCT, n=53 moderately active adults, 8 weeks.
- [S6] Javaloyes A et al. 2020. Training Prescription Guided by Heart Rate Variability Vs. Block Periodization in Well-Trained Cyclists. J Strength Cond Res. PMID: 31490431. — Controlled trial, n=20 well-trained cyclists, 8 weeks.
- [S7] Schaffarczyk M et al. 2026. Heart rate variability-guided endurance training: evaluating strengths, weaknesses, opportunities, and threats for load prescription and adjustment. Front Sports Act Living. PMID: 42724227. — Critical review (SWOT).
- [S8] Plews DJ et al. 2013. Training adaptation and heart rate variability in elite endurance athletes: opening the door to effective monitoring. Sports Med. PMID: 23852425. — Narrative review.
- [S9] Buchheit M. 2014. Monitoring training status with HR measures: do all roads lead to Rome? Front Physiol. PMID: 24578692. — Narrative review.
- [S10] Le Meur Y et al. 2013. Evidence of parasympathetic hyperactivity in functionally overreached athletes. Med Sci Sports Exerc. PMID: 24136138. — RCT, n=21 trained male triathletes.
- [S11] Bellenger CR et al. 2016. Monitoring Athletic Training Status Through Autonomic Heart Rate Regulation: A Systematic Review and Meta-Analysis. Sports Med. PMID: 26888648. — Meta-analysis, 24 studies.
- [S12] Saw AE et al. 2016. Monitoring the athlete training response: subjective self-reported measures trump commonly used objective measures: a systematic review. Br J Sports Med. PMID: 26423706. — Systematic review, 56 studies.
- [S13] Dobbs WC et al. 2020. Profiles of Heart Rate Variability and Bar Velocity after Resistance Exercise. Med Sci Sports Exerc. PMID: 32079921. — Repeated-measures study, n=8 resistance-trained men.
- [S14] Dial MB et al. 2025. Validation of nocturnal resting heart rate and heart rate variability in consumer wearables. Physiol Rep. PMID: 40834291. — Validation study, n=13, 536 nights, vs ECG.
- [S15] Miller DJ et al. 2022. A Validation of Six Wearable Devices for Estimating Sleep, Heart Rate and Heart Rate Variability in Healthy Adults. Sensors (Basel). PMID: 36016077. — Validation study, n=53, vs PSG and ECG.
- [S16] Miller DJ et al. 2020. A validation study of the WHOOP strap against polysomnography to assess sleep. J Sports Sci. PMID: 32713257. — Validation study, n=12, 86 nights.
- [S17] Bellenger CR et al. 2021. Wrist-Based Photoplethysmography Assessment of Heart Rate and Heart Rate Variability: Validation of WHOOP. Sensors (Basel). PMID: 34065516. — Validation study vs ECG, n=6, WHOOP 2.0.
- [S18] Bellenger CR et al. 2022. Evaluating the Typical Day-to-Day Variability of WHOOP-Derived Heart Rate Variability in Olympic Water Polo Athletes. Sensors (Basel). PMID: 36146073. — Observational, n=11 elite athletes, 16 weeks.
- [S19] Lee YJ et al. 2025. Performance of consumer wrist-worn sleep tracking devices compared to polysomnography: a meta-analysis. J Clin Sleep Med. PMID: 39484805. — Meta-analysis, 24 studies, n=798.
- [S20] Schyvens AM et al. 2024. Accuracy of Fitbit Charge 4, Garmin Vivosmart 4, and WHOOP Versus Polysomnography: Systematic Review. JMIR Mhealth Uhealth. PMID: 38557808. — Systematic review, 8 studies.
- [S21] Searles et al. 2026. Performance evaluation of consumer sleep-tracking wearables and nearables in healthy young and older adults. Sleep Adv. PMID: 41768372. — Validation study, n=32 (19 aged 56-80), one night vs PSG.
- [S22] Doherty C et al. 2024. Keeping Pace with Wearables: A Living Umbrella Review of Systematic Reviews Evaluating the Accuracy of Consumer Wearable Technologies in Health Measurement. Sports Med. PMID: 39080098. — Umbrella review, 24 systematic reviews.
- [S23] Shcherbina A et al. 2017. Accuracy in Wrist-Worn, Sensor-Based Measurements of Heart Rate and Energy Expenditure in a Diverse Cohort. J Pers Med. PMID: 28538708. — Validation study, n=60, 7 devices, vs indirect calorimetry.
- [S24] O'Driscoll R et al. 2020. How well do activity monitors estimate energy expenditure? A systematic review and meta-analysis of the validity of current technologies. Br J Sports Med. PMID: 30194221. — Meta-analysis, 60 studies.
- [S25] Yun et al. 2026. Criterion Validity of Smartwatches for Measuring Heart Rate and Energy Expenditure During Resistance Exercise. Bioengineering (Basel). PMID: 42938956. — Validation study, n=70 men, 4 watches.
- [S26] Grosicki GJ et al. 2026. Wearable-Derived Sleep and Physiological Metrics Are Associated With Performance in Professional Golfers. Int J Sports Physiol Perform. PMID: 41265431. — Observational, n=389 golfers, 35,140 nights.
- [S27] Grosicki GJ et al. 2026. Heart rate variability coefficient of variation during sleep as a digital biomarker that reflects behavior and varies by age and sex. Am J Physiol Heart Circ Physiol. PMID: 41309064. — Observational, >21,000 wearable users.
- [S28] Xu et al. 2026. Accuracy of Photoplethysmography-Derived Pulse Rate Variability Compared with Electrocardiography-Derived Heart Rate Variability: A Systematic Review and Meta-Analysis. Sensors (Basel). PMID: 42655500. — Meta-analysis, 10 studies quantitative.
- [S29] Lundstrom EA et al. 2023. Wearable technology metrics are associated with energy deficiency and psychological stress in elite swimmers. Int J Sports Sci Coach. DOI: 10.1177/17479541231206424. — Observational, n=23 NCAA swimmers (WHOOP).
- [S30] Ranieri et al. 2025. Performance and Physiological Effects of Race Pace-Based Versus Heart Rate Variability-Guided Training Prescription in Runners. Med Sci Sports Exerc. PMID: 39935030. — RCT, n=28 recreational runners, 6 weeks.
- [S31] Petrov et al. 2026. Within-Athlete Associations Between WHOOP Activity Strain, Coach-Prescribed Training Objectives, and Session-RPE in an Elite Junior Swimmer: A Longitudinal Single-Case Study. J Funct Morphol Kinesiol. PMID: 42783663. — Single-case study, 128 sessions.
- [S32] Ibrahim et al. 2024. Exploring Regular Exercisers' Experiences with Readiness/Recovery Scores Produced by Wearable Devices: A Descriptive Qualitative Study. Appl Psychophysiol Biofeedback. PMID: 38668986. — Qualitative interviews, n=17.
- [S33] Baron KG et al. 2017. Orthosomnia: Are Some Patients Taking the Quantified Self Too Far? J Clin Sleep Med. PMID: 27855740. — Case reports.
- [S34] Gottlieb et al. 2026. Orthosomnia and consumer sleep technologies: A narrative review and industry-academia perspective of risk factors, safeguards, and technology design recommendations. Sleep Med Rev. PMID: 43103113. — Narrative review with industry co-authors.
- [S35] Jung et al. 2023. Validating a Consumer Smartwatch for Nocturnal Respiratory Rate Measurements in Sleep Monitoring. Sensors (Basel). PMID: 37766031. — Validation study, n=195 sleep-clinic patients.
- [S36] Rentería et al. 2024. Early Detection of COVID-19 in Female Athletes Using Wearable Technology. Sports Health. PMID: 37401442. — Cohort, n=14 analysed.
- [S37] WHOOP. WHOOP 101 (developer documentation). https://developer.whoop.com/docs/whoop-101 (accessed 2026-12-15).
- [S38] Mason AE et al. 2022. Detection of COVID-19 using multimodal data from a wearable device: results from the first TemPredict Study. Sci Rep. PMID: 35236896. — Cohort, n=63,153 (73 for training).
- [S39] Alzueta E et al. 2024. Menstrual Cycle Variations in Wearable-Detected Finger Temperature and Heart Rate, But Not in Sleep Metrics, in Young and Midlife Individuals. J Biol Rhythms. PMID: 39108015. — Observational, n=116 females.
- [S40] Schmalenberger KM et al. 2019. A Systematic Review and Meta-Analysis of Within-Person Changes in Cardiac Vagal Activity across the Menstrual Cycle: Implications for Female Health and Future Studies. J Clin Med. PMID: 31726666. — Meta-analysis, 37 studies, n=1004.
- [S41] Choe et al. 2025. Apple watch accuracy in monitoring health metrics: a systematic review and meta-analysis. Physiol Meas. PMID: 40199339. — Meta-analysis, 56 studies.
- [S42] Grosicki GJ et al. 2026. Real-world effects of alcohol on heart rate, sleep, and physical activity by age and sex. PLOS Digit Health. PMID: 41801993. — Retrospective cohort, n=20,968, WHOOP-funded.
- [S43] Alfonso et al. 2025. Individual training prescribed by heart rate variability, heart rate and well-being scores in experienced cyclists. Sci Rep. PMID: 41028151. — Randomised three-arm study, n=28 male cyclists completed (116 enrolled), 31-day intervention, no fixed-plan control.
