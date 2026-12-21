"""E2E 2026-12-06 (finding 5): Halal + Global basics + a milk allergy → only 5 meals fit; the plan gave 1,299 of 2,061 kcal and
a banana for dinner. Now: bigger portions, the main repeated before fruit, an add-on toward the target, and a message."""
from tests.conftest import make_user
from tests.test_phase6c import plan, setup




def test_restrictive_choices(client):
    _, h = make_user()
    setup(client, h, cuisines=("global_basics",), diet=("halal",), allergies=("Milk",), age=25, height_cm=175, weight_kg=70)
    p = plan(client, h)
    slots = {s["slot"]: s for s in p["slots"]}
    tgt = p["targets"]["kcal"]
    total = p["planned_total"]["kcal"]
    for main in ("lunch", "dinner"):
        assert not slots[main].get("lighter_option"), (main, slots[main]["name"])          # never fruit alone as a main meal
    assert total >= 0.85 * tgt or (p["message"] and "fit only" in p["message"]), (total, tgt, p["message"])
    if total < 0.85 * tgt:
        assert f"{round(100 * total / tgt)} %" in p["message"]
    print(f"\nPLAN {[(s['slot'], s['name'], round(s['nutrients']['kcal'])) for s in p['slots']]} total {round(total)} / {tgt} | {p['message']}")
