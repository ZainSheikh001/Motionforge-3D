# Review of 30 kept auto-accepted web images (2026-11-24)

**Sample:**
- 30 images drawn at random (seed 20261124) from the **2,615 web images that are kept**, across 28
  dishes, i.e. after both automatic filters:
  - CLIP zero-shot cleaning;
  - the SigLIP centroid outlier filter.
- The list is in web_kept_sample30.csv.
- Reviewed by eye: one reviewer, the assistant, not a person on the team.

**Verdict per image:**
- **ok:** the labelled dish, ready to eat, clearly visible.
- **junk:** not the dish as eaten.
- **borderline:** the right dish, but with a large text banner or watermark.

| # | Label | Verdict | Note |
|---|---|---|---|
| 1 | tea | ok | cup of milk tea |
| 2 | chapli_kabab | ok | |
| 3 | daal_mash | borderline | right dish, big "Maash Daal Recipe" title |
| 4 | nihari | ok | stock-photo watermark |
| 5 | pulao | ok | |
| 6 | paya | ok | |
| 7 | plain_rice | ok | |
| 8 | pulao | borderline | right dish, thumbnail banner |
| 9 | paya | borderline | right dish, half the image is a text banner |
| 10 | chicken_karahi | ok | |
| 11 | chapli_kabab | ok | |
| 12 | aloo_gobi | ok | |
| 13 | daal_mash | ok | in the cooking pot |
| 14 | banana | ok | peeled |
| 15 | plain_rice | ok | |
| 16 | daal_mash | **junk** | raw dry urad beans, not cooked daal |
| 17 | fried_egg | ok | |
| 18 | saag | ok | |
| 19 | daal_chana | ok | |
| 20 | banana | ok | |
| 21 | haleem | ok | |
| 22 | peshawari_kahwa | ok | |
| 23 | banana | **junk** | unripe bunch on the tree |
| 24 | chicken_biryani | ok | |
| 25 | paya | ok | restaurant poster, food fills the frame |
| 26 | chicken_karahi | ok | white karahi |
| 27 | paya | **junk** | YouTube thumbnail collage with people and big text |
| 28 | chana_chaat | ok | |
| 29 | plain_rice | ok | red / brown rice |
| 30 | peshawari_kahwa | **junk** | product tin (packaging) |

## Result

| Rate | Count | Share | 95% CI (Wilson) |
|---|---|---|---|
| Junk | 4 / 30 | **13 %** | [5 %, 30 %] |
| Junk + borderline | 7 / 30 | 23 % | [12 %, 41 %] |

**Junk types:**
- raw ingredients (dry beans, fruit on the tree);
- video thumbnails with people;
- product packaging.

None of the 30 is a clearly **different dish**. With 30 images, a wrong-dish rate below about 10 %
can't be ruled out.
