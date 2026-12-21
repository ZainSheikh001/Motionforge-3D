# CLIP cleaning threshold: calibration (Phase 0, 2026-11-22)

**Setup.** CLIP ViT-B/32, zero-shot. The competitors are this dish's 3 prompts, the junk
prompts and one prompt per dish of the other groups. An image is kept if the top prompt is
this dish and P(dish) ≥ 0.6. Run as `clean_with_clip.py --dry-run` on the DuckDuckGo crawl
of the 9 Pakistani-only dishes.
- Logs: web_clean_log_dryrun.csv
- Summaries: web_clean_summary_dryrun_v1.csv (before) and web_clean_summary_dryrun.csv (after)

## 1. First crawl (Bing): source failure, not a threshold problem

At threshold 0.6, CLIP rejected 97% of the Bing images. A look at the rejected images showed
they really were junk: people, website screenshots, buildings, posters. Bing's async
endpoint returned images unrelated to the query (e.g. "halwa puri" → religious posters).
The Bing output was discarded (logs in bing_attempt/; the images are archived outside git).

## 2. DuckDuckGo crawl at 0.6: visual review of 48 images

The review was done by eye from contact sheets (not committed: some web images show people).

**The 24 lowest-scoring KEPT images (P 0.60–0.68): 16 right dish, 8 junk.**
- 5 kahwa product packets or tins
- 1 old handwritten page (kept as kahwa)
- 1 burger (kept as chapli kabab)
- 1 street-crowd photo

**24 random images REJECTED as "other dish": 20 correct rejections, about 4 good photos lost.**
- Correct rejections: burgers, pizza, people, raw trotters, a tray of food.
- Lost: sajji served on rice, a haleem bowl at P 0.50, a chapli kabab plate, a halwa puri thali.

## 3. Change

Two junk prompts added: "a product package, jar or box" and "a document or page of text".
The threshold stays at 0.6.

**Effect:** Peshawari kahwa kept 112 → 103 (9 more packaging images rejected). No change for
the other 8 dishes.

## Conclusion

0.6 is a reasonable precision / recall balance for **automatic pre-cleaning**. The junk left
in the low-score band (≈ 1 in 3 of the lowest 24) is what the team's 10-minute check per dish
must remove; COLLECTION_GUIDE.md section 6 covers it.
