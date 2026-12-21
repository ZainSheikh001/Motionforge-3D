# Sources for daily targets, workout calories and the Coach's nutrition guard

Every constant in `motionforge-backend/app/nutrition/targets.py` and `journey.py` comes from this
list. The quotes below are word for word from the source, checked 2026-11-26: abstracts through
Europe PMC, the other pages read directly.

| # | Constant in code | Value | Source | Quote |
|---|---|---|---|---|
| S1 | `bmr()` | 10 × kg + 6.25 × cm − 5 × age, then **+5** (male) or **−161** (female) | Mifflin MD, St Jeor ST et al. *A new predictive equation for resting energy expenditure in healthy individuals.* Am J Clin Nutr 1990;51(2):241–247. [doi:10.1093/ajcn/51.2.241](https://doi.org/10.1093/ajcn/51.2.241), PMID [2305711](https://pubmed.ncbi.nlm.nih.gov/2305711/) | "REE (males) = 10 x weight (kg) + 6.25 x height (cm) - 5 x age (y) + 5"; "REE (females) = 10 x weight (kg) + 6.25 x height (cm) - 5 x age (y) - 161" |
| S1a | `SEX_UNKNOWN_S` | **−78** | The average of the two S1 equations: (5 + (−161)) / 2. Used only when the user chooses "prefer not to say"; the screen says so | (derived from S1, no new number) |
| S2 | `ACTIVITY_PAL` | light **1.53** · active **1.76** · vigorous **2.25** (TDEE = BMR × PAL) | FAO/WHO/UNU. *Human energy requirements*, Report of a Joint Expert Consultation, Rome 2001 (FAO Food and Nutrition Technical Report Series 1, 2004), ch. 5, [Tables 5.1 and 5.3](https://www.fao.org/4/y5686e/y5686e07.htm) | Table 5.3: "Sedentary or light activity lifestyle 1.40-1.69", "Active or moderately active lifestyle 1.70-1.99", "Vigorous or vigorously active lifestyle 2.00-2.40". Table 5.1 worked examples: "36.7/24 = 1.53", "42.2/24 = 1.76", "53.9/24 = 2.25" |
| S2b | `ACTIVITY_PAL["sedentary"]` | **1.40** (added at Checkpoint 5b; the default stays **light 1.53** for everyone) | FAO/WHO/UNU 2004, ch. 5, [Table 5.3 and §5.3](https://www.fao.org/4/y5686e/y5686e07.htm) | "The PAL values that can be sustained for a long period of time by free-living adult populations range from about 1.40 to 2.40"; Table 5.3 row "Sedentary or light activity lifestyle 1.40-1.69". 1.40 is the lower limit of that range (FAO also mentions a PAL of 1.21 only for "short-term survival of totally inactive dependent people", which is not used) |
| S3 | `LOSE_DEFICIT_KCAL` | **500** kcal / day (the low end of the range; the user's cap) | NHLBI *Clinical Guidelines on the Identification, Evaluation, and Treatment of Overweight and Obesity in Adults* (1998), as summarised in Poston & Foreyt, *Successful management of the obese patient*, Am Fam Physician 2000;61(12):3615 ([aafp.org](https://www.aafp.org/afp/2000/0615/p3615.html)) | "Reduce caloric intake by 500 to 1,000 kcal per day to produce a weight loss of 1 to 2 lb per week." |
| S4 | floor | target ≥ **BMR** | The user's rule (Checkpoint 4b review). BMR from S1 | n/a |
| S5 | `LOSS_RATE_MAX_PCT` | **1 %** of body weight per week (the safe-rate note; the Coach's "losing too fast" guard) | Helms ER, Aragon AA, Fitschen PJ. *Evidence-based recommendations for natural bodybuilding contest preparation: nutrition and supplementation.* J Int Soc Sports Nutr 2014;11:20. [doi:10.1186/1550-2783-11-20](https://doi.org/10.1186/1550-2783-11-20), PMID [24864135](https://pubmed.ncbi.nlm.nih.gov/24864135/) | "Caloric intake should be set at a level that results in bodyweight losses of approximately 0.5 to 1%/wk to maximize muscle retention." |
| S6 | `GAIN_SURPLUS_PCT` | **+10 %** of TDEE (the low end of the range) | Iraki J, Fitschen P, Espinar S, Helms E. *Nutrition recommendations for bodybuilders in the off-season: a narrative review.* Sports 2019;7(7):154. [doi:10.3390/sports7070154](https://doi.org/10.3390/sports7070154), PMID [31247944](https://pubmed.ncbi.nlm.nih.gov/31247944/) | "A hyper-energetic diet (~10-20%) should be consumed"; "a target weight gain of ~0.25-0.5% of bodyweight/week for novice/intermediate bodybuilders." |
| S7 | `PROTEIN_G_PER_KG` | maintain **1.4** · lose **2.0** · gain **2.0** g / kg | Jäger R et al. *International Society of Sports Nutrition position stand: protein and exercise.* J Int Soc Sports Nutr 2017;14:20. [doi:10.1186/s12970-017-0177-8](https://doi.org/10.1186/s12970-017-0177-8), PMID [28642676](https://pubmed.ncbi.nlm.nih.gov/28642676/) | "an overall daily protein intake in the range of 1.4-2.0 g protein/kg body weight/day" (is sufficient for most exercising individuals). Both ends of this range are used. The higher 2.3–3.1 g/kg for lean mass while dieting is meant for resistance-trained lifters, so it isn't used |
| S8 | `FAT_PCT` | **25 %** of kcal (carbs = the rest) | Institute of Medicine. *Dietary Reference Intakes for Energy, Carbohydrate, Fiber, Fat, Fatty Acids, Cholesterol, Protein, and Amino Acids* (2002/2005), the AMDR as listed in the [2015–2020 Dietary Guidelines, Appendix 7](https://webharvest.gov/congress115th/20190108210326/https://health.gov/dietaryguidelines/2015/guidelines/appendix-7) | "Total fat, % kcal, AMDR, 20-35" (adults); carbohydrate AMDR 45–65 % |
| S9 | `FIBRE_G_PER_1000_KCAL` | **14** g per 1000 kcal | Same IOM report, the basis of the fibre Adequate Intake, listed in the [2015–2020 Dietary Guidelines, Appendix 7](https://webharvest.gov/congress115th/20190108210326/https://health.gov/dietaryguidelines/2015/guidelines/appendix-7) | "Dietary fiber, g, 14g/ 1,000 kcal" |
| S10 | `MET` | bodyweight squat, push-up: **3.0** (code 02056) · dumbbell curl, row, side bend (and hidden deadlift / hip thrust): **3.5** (code 02054) | Herrmann SD et al. *2024 Adult Compendium of Physical Activities.* J Sport Health Sci 2024;13(1):6–12. [pacompendium.com → Conditioning exercise](https://pacompendium.com/conditioning-exercise/) | "02056 3.0 Body weight resistance exercises (e.g., squat, lunge, push-up, crunch), general"; "02054 3.5 Resistance (weight) training, multiple exercises, 8-15 reps at varied resistance" |
| S11 | `workout_kcal()` | kcal = MET × kg × hours of **active** time (the session's `active_seconds`) | Compendium, [definition of terms](https://pacompendium.com/) | "One MET is defined as 1 kcal/kg/hour and is roughly equivalent to the energy cost of sitting quietly." |

| S12 | `OLDER_PROTEIN_MIN_G_PER_KG` | ages **65+**: protein **≥ 1.2 g / kg** | Bauer J et al. *Evidence-based recommendations for optimal dietary protein intake in older people: a position paper from the PROT-AGE Study Group.* J Am Med Dir Assoc 2013;14(8):542–559. [doi:10.1016/j.jamda.2013.05.021](https://doi.org/10.1016/j.jamda.2013.05.021), PMID [23867520](https://pubmed.ncbi.nlm.nih.gov/23867520/) | "the PROT-AGE study group recommends average daily intake at least in the range of 1.0 to 1.2 g protein per kilogram of body weight per day"; "higher protein intake (ie, ≥ 1.2 g/kg body weight/d) is advised for those who are exercising and otherwise active" |
| S13 | `BMI_UNDERWEIGHT`, `BMI_OBESITY` | **< 18.5** underweight (no "lose" goal) · **≥ 30** obesity | WHO/Europe fact sheet *Nutrition for a healthy life – WHO recommendations* (2025), [who.int](https://www.who.int/europe/news-room/fact-sheets/item/nutrition---maintaining-a-healthy-lifestyle) | "WHO recommends a body mass index (BMI) between 18.5 and 25."; table rows "Below 18.5 \| Underweight", "30.0–34.9 \| Obesity class I" |
| S14 | health check | three yes / no questions: current activity, signs / symptoms, known cardiovascular / metabolic / renal disease | Riebe D et al. *Updating ACSM's recommendations for exercise preparticipation health screening.* Med Sci Sports Exerc 2015;47(11):2473–2479. [doi:10.1249/MSS.0000000000000664](https://doi.org/10.1249/MSS.0000000000000664), PMID [26473759](https://pubmed.ncbi.nlm.nih.gov/26473759/) | "on the basis of three factors: 1) the individual's current level of physical activity", "2) presence of signs or symptoms and/or known cardiovascular, metabolic, or renal disease, and 3) desired exercise intensity". **Not verified:** the medical-clearance wording comes from the full paper, which I could not read (only the abstract); the app's sentence "Please get clearance from a doctor before moderate or hard exercise" is the team's wording |
| S15 | (deferred: balance activities for older adults; **not used by any code yet**) | older adults: multicomponent balance + strength **on 3 or more days a week** | WHO. *WHO guidelines on physical activity and sedentary behaviour* (2020), [apps.who.int/iris/handle/10665/349728](https://apps.who.int/iris/handle/10665/349728); recommendation as listed in the BIGG-REC database: [bigg-rec.bvsalud.org](https://bigg-rec.bvsalud.org/en/recommendations/727d27309a954c1ffbc10cf59b13699c00d06de1) (read 2026-11-29) | "As part of their weekly physical activity, older adults should do varied multicomponent physical activity that emphasizes functional balance and strength training at moderate or greater intensity, on 3 or more days a week, to enhance functional capacity and to prevent falls." Strength: "Strong" (recommended in favour); certainty of evidence: "Moderate" |

## Choices made within the sources (and why)

- **Activity levels:** the FAO values (S2, S2b), not the 1.2 / 1.375 / 1.55 / 1.725 factors common in online
  calculators. Those have no primary publication I could find, so they were dropped (the plan's rule: no source,
  no number).
  - Default: **light (1.53) for everyone** (Checkpoint 5b; before, 5 plan days suggested "active"). Sedentary,
    active and vigorous only when the user picks them.
- **Gain:** +10 % with no extra kcal cap. The plan's "+300 kcal cap" had no source, so it was
  dropped. +10 % is the published range's low end.
- **Lose:** 500 kcal / day, never below BMR. If the floor binds, the deficit is smaller and the screen
  says so. The plan's "20 % of TDEE" had no source, so it was dropped.
- **Protein:** within the ISSN range. Maintain = its low end; lose and gain = its high end (more
  protein while dieting or building).
- **Workout calories use gross METs (resting included),** as the Compendium defines them. They are
  shown **separately** and never added to the food budget, so nothing is counted twice.
- **Weight for the maths:** the latest Journey weight log; otherwise the profile weight.

## Design choices (Checkpoint 5b) — not from a published source

Each is labelled in code (`DESIGN CHOICE`) and in the report:
- **BMI ≥ 30: protein on the weight at BMI 30** for the user's height, with a note on screen. I found no published
  recommendation for a reference / adjusted weight outside critical care (the adjusted-weight papers I found,
  e.g. Bingham & Erstad 2026, PMID 42985864, are for critically ill patients), so this is a cap, not a sourced rule.
  It is also in the limitations.
- **Under 18: maintain only** (no deficit or surplus).
- **Pregnant or breastfeeding: targets off** (logging still works; the Coach adds no volume).
- **Age 65+:** goal defaults to maintain; the Coach adds at most +2 reps, at most once every 2 weeks per exercise,
  never +1 set.
- **Health check with symptoms or known disease:** the Coach adds no volume; the app shows the clearance advice
  and blocks nothing.
- **Coach without meal logs ("based on workouts only"):** −1 set when struggling; +2 reps only with weight logs
  and weight not falling > 1 %/week (S5); never +1 set.
- **No red when over a target:** neutral wording ("N above target"), a grey bar.

## What these numbers are not

They are estimates from equations fitted to groups of people: one person's real needs can differ.
They are not medical advice. The app shows this note on the targets sheet and the Journey page.
