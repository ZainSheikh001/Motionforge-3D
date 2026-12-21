"""The deep weekly report's rules (app/coach/report.py) — pure: verdicts, the ONE suggestion in rule order, limits."""
from app.coach import report as R


def wn(**kw):
    """Workout + Nutrition, targets on, a judged lose week FAR behind (−0.04 %): 3 weigh-ins, all workouts, food on target."""
    base = dict(nutrition=True, targets_on=True, n_goal="lose", w_goal="muscle", adherence=95, adherence_prev=95,
                weigh_ins=3, avg_kg=80.0, prev_avg_kg=80.03, delta_kg=-0.03, rate_pct=-0.04, meal_days=6,
                on_days=["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], target_kcal=2200, bmr=1700, tdee=2500, sets_now=3,
                planned_reps=360, done_reps=342, picked_days=4, trained_picked_days=4)
    base.update(kw)
    return R.Inputs(**base)


def wo(**kw):
    base = dict(nutrition=False, w_goal="strength", adherence=95, adherence_prev=95, sets_reached=100, sets_now=3,
                planned_reps=360, done_reps=342, picked_days=4, trained_picked_days=4, burn=100)
    base.update(kw)
    return R.Inputs(**base)


# ── verdict ──────────────────────────────────────────────────────────────────────────────────────────────────
def test_lose_verdict_bands():
    assert R.verdict(wn(rate_pct=-0.04))["status"] == "behind"
    assert R.verdict(wn(rate_pct=-0.09))["status"] == "behind"
    assert R.verdict(wn(rate_pct=-0.12))["status"] == "close"
    assert R.verdict(wn(rate_pct=-0.5, delta_kg=-0.4))["status"] == "on_track"
    assert R.verdict(wn(rate_pct=-1.0, delta_kg=-0.8))["status"] == "on_track"
    assert R.verdict(wn(rate_pct=-1.1, delta_kg=-0.9))["status"] == "close"
    assert R.verdict(wn(rate_pct=-1.5, delta_kg=-1.2))["status"] == "ahead"


def test_gain_and_maintain_verdicts():
    assert R.verdict(wn(n_goal="gain", rate_pct=0.05, delta_kg=0.04))["status"] == "behind"
    assert R.verdict(wn(n_goal="gain", rate_pct=0.1, delta_kg=0.07))["status"] == "close"
    assert R.verdict(wn(n_goal="gain", rate_pct=0.6, delta_kg=0.4))["status"] == "close"
    assert R.verdict(wn(n_goal="gain", rate_pct=0.4, delta_kg=0.3))["status"] == "on_track"
    assert R.verdict(wn(n_goal="gain", rate_pct=0.8, delta_kg=0.6))["status"] == "ahead"
    assert R.verdict(wn(n_goal="maintain", delta_kg=0.4, rate_pct=0.5))["status"] == "on_track"
    assert R.verdict(wn(n_goal="maintain", delta_kg=-0.7, rate_pct=-0.9))["status"] == "close"
    assert R.verdict(wn(n_goal="maintain", delta_kg=-1.2, rate_pct=-1.5))["status"] == "behind"


def test_fewer_than_3_weigh_ins_is_not_judged():
    v = R.verdict(wn(weigh_ins=2))
    assert v["status"] == "not_enough" and v["reason"] == "Not enough weigh-ins to judge."
    assert R.verdict(wn(prev_avg_kg=None))["status"] == "not_enough"


def test_targets_off_judges_adherence_only():
    assert R.verdict(wn(targets_on=False, adherence=85))["status"] == "on_track"
    assert R.verdict(wn(targets_on=False, adherence=70))["status"] == "close"
    assert R.verdict(wn(targets_on=False, adherence=65))["status"] == "behind"


def test_workout_only_verdict_by_workout_goal():
    assert R.verdict(wo(w_goal="strength"))["status"] == "on_track"
    assert R.verdict(wo(w_goal="strength", sets_reached=70))["status"] == "behind"
    assert R.verdict(wo(w_goal="weight", burn=60))["status"] == "behind"
    assert R.verdict(wo(w_goal="calories", burn=90))["status"] == "on_track"
    assert R.verdict(wo(w_goal="weight", burn=90, weigh_ins=3, avg_kg=79, prev_avg_kg=80.5, rate_pct=-1.9, delta_kg=-1.5))["status"] == "ahead"
    flat = dict(metric="challenge", label="60-s challenge", this=35, prev=34, pct=3)
    assert R.verdict(wo(w_goal="stamina", stats=flat))["status"] == "close"                 # +3 %: close, no change
    assert R.verdict(wo(w_goal="stamina", stats=flat | dict(this=32, pct=-6)))["status"] == "behind"
    assert R.verdict(wo(w_goal="stamina", stats=flat | dict(this=40, pct=18)))["status"] == "on_track"
    assert R.verdict(wo(w_goal="agility", stats=None))["status"] == "on_track"            # no stats: adherence only
    assert R.verdict(wo(w_goal="active", picked_days=2, trained_picked_days=2))["status"] == "on_track"
    assert R.verdict(wo(w_goal="active", picked_days=4, trained_picked_days=2))["status"] == "behind"
    assert R.verdict(wo(w_goal="strength", adherence=75))["status"] == "close"
    assert R.verdict(wo(w_goal="strength", sets_reached=85))["status"] == "close"


def test_food_status_is_within_10_percent():
    assert R.food_status(2000, 2000) == "on" and R.food_status(2200, 2000) == "on"
    assert R.food_status(2201, 2000) == "over" and R.food_status(1700, 2000) == "under"
    assert R.food_status(None, 2000) == "not_logged" and R.food_status(1800, None) is None


# ── the ONE suggestion, in rule order ────────────────────────────────────────────────────────────────────────
def test_rule1_health_check_blocks_increases_and_adds_the_doctor_line():
    v, s = R.decide(wn(health_check=True))                 # would be rule 4 +1 set
    assert s["rule"] == 1 and s["kind"] == "tip" and s["change"] is None and R.DOCTOR in s["tips"]
    v, s = R.decide(wn(health_check=True, w_goal="weight"))  # would be −100 kcal (a deeper deficit)
    assert s["kind"] == "tip" and R.DOCTOR in s["tips"]


def test_rule1_joint_medium_or_high_blocks_extra_sets_but_not_calories():
    _, s = R.decide(wn(joints={"knee": "High"}))                       # lose + muscle: the set is blocked, −100 kcal stays
    assert s["kind"] == "change" and s["changes"] == [dict(field="kcal", exercise="_kcal", delta=-100, from_value=2200, to_value=2100)]
    _, s = R.decide(wn(joints={"knee": "High"}, w_goal="stamina", n_goal="maintain", delta_kg=1.2, rate_pct=1.5))
    assert s["kind"] == "tip"                                           # maintain: no change anyway
    _, s = R.decide(wn(joints={"knee": "High"}, n_goal="gain", rate_pct=0.05, delta_kg=0.04))
    assert s["kind"] == "change" and s["change"]["field"] == "kcal" and s["change"]["delta"] in (100, 150)


def test_rule2_low_adherence_never_adds():
    _, s = R.decide(wn(adherence=50, adherence_prev=75, missed_days=["Tue", "Fri"]))
    assert s["rule"] == 2 and s["kind"] == "tip" and "Tue and Fri" in s["cause"]
    _, s = R.decide(wn(adherence=50, adherence_prev=40))
    assert s["rule"] == 2 and s["change"]["delta"] == -1 and s["change"]["field"] == "sets"
    assert any("Settings" in t for t in s["tips"])          # days are never changed, only pointed to


def test_rule3_food_tip_names_the_over_days():
    _, s = R.decide(wn(on_days=["Mon", "Wed", "Fri"], over_days=["Tue", "Thu", "Sat"]))
    assert s["rule"] == 3 and s["kind"] == "tip" and "Tue, Thu and Sat" in s["text"] and "Tue, Thu and Sat" in s["cause"]
    _, s = R.decide(wn(meal_days=3, on_days=["Mon"], over_days=["Tue", "Thu"]))       # < 4 meal days: no food judgment
    assert s["rule"] != 3


def test_rule4_behind_on_plan():
    _, s = R.decide(wn())                                               # lose + muscle, far behind → +1 set AND −100 kcal
    assert s["rule"] == 4 and s["change"] == dict(field="sets", exercise="_all", delta=1, from_value=3, to_value=4)
    assert [c["field"] for c in s["changes"]] == ["sets", "kcal"] and "3 → 4 sets" in s["text"] and "2,200 → 2,100 kcal" in s["text"]
    _, s = R.decide(wn(w_goal="weight"))                                # lose + weight → −100 kcal
    assert s["change"]["field"] == "kcal" and s["change"]["delta"] == -100 and s["change"]["to_value"] == 2100
    _, s = R.decide(wn(n_goal="gain", rate_pct=0.08, delta_kg=0.06))    # gain far behind → +100 kcal
    assert s["change"]["delta"] == 100
    _, s = R.decide(wn(n_goal="gain", rate_pct=-0.1, delta_kg=-0.07))   # gain, weight went down → +150 kcal
    assert s["change"]["delta"] == 150
    _, s = R.decide(wo(sets_reached=60))                                # Workout only → +1 set
    assert s["rule"] == 4 and s["change"]["field"] == "sets" and s["change"]["delta"] == 1
    _, s = R.decide(wn(adherence=70))                                   # behind but adherence < 80 → no change
    assert s["kind"] == "tip"


def test_rule4_calorie_floor_keeps_the_plan_with_two_checks():
    _, s = R.decide(wn(w_goal="weight", target_kcal=2250, bmr=1700, tdee=2700))     # floor = max(1700, 2200) = 2200
    assert s["kind"] == "tip" and s["tips"] == ["activity_level", "log_everything"]


def test_rule5_ahead():
    _, s = R.decide(wn(rate_pct=-1.4, delta_kg=-1.1))                   # lose too fast → +100 kcal
    assert s["rule"] == 5 and s["change"]["delta"] == 100
    _, s = R.decide(wn(rate_pct=-1.8, delta_kg=-1.4))                   # much too fast → +150
    assert s["change"]["delta"] == 150
    _, s = R.decide(wn(n_goal="gain", rate_pct=0.8, delta_kg=0.6))      # gain too fast → −100 kcal
    assert s["change"]["delta"] == -100
    _, s = R.decide(wo(w_goal="weight", burn=90, weigh_ins=3, avg_kg=79, prev_avg_kg=80.5, rate_pct=-1.9, delta_kg=-1.5))
    assert s["change"]["field"] == "sets" and s["change"]["delta"] == -1


def test_rule6_on_track_and_not_enough_keep_the_plan():
    _, s = R.decide(wn(rate_pct=-0.5, delta_kg=-0.4))
    assert s["rule"] == 6 and s["kind"] == "tip" and s["change"] is None
    _, s = R.decide(wn(weigh_ins=2))
    assert s["kind"] == "tip" and s["change"] is None


def test_limits_sets_2_to_5_calories_150_one_change_a_week():
    _, s = R.decide(wn(sets_now=5))                                     # already at 5 sets: only the calories
    assert s["kind"] == "change" and [c["field"] for c in s["changes"]] == ["kcal"] and s["title"] == "Eat a little less"
    _, s = R.decide(wn(sets_now=5, target_kcal=1750))                   # … and the calories at the floor too → tip
    assert s["kind"] == "tip"
    _, s = R.decide(wn(adherence=50, adherence_prev=40, sets_now=2))
    assert s["kind"] == "tip"                                           # already at 2 sets
    _, s = R.decide(wn(change_this_week=True))
    assert s["kind"] == "tip" and "one change a week" in s["text"]
    for kw in (dict(rate_pct=-3.0, delta_kg=-2.4), dict(n_goal="gain", rate_pct=-1.0, delta_kg=-0.8)):
        _, s = R.decide(wn(**kw))
        assert abs(s["change"]["delta"]) <= 150


def test_transition_lines():
    i = wn(adherence=90, delta_kg=-0.3)
    assert R.transition(None, i) == "This is your first weekly report."
    prev = dict(change=dict(field="sets", exercise="_all", delta=1, from_value=3, to_value=4), decision="accepted", adherence=90)
    assert R.transition(prev, i) == "Last week you accepted +1 set. Your adherence stayed at 90% and your average weight moved −0.3 kg."
    assert R.transition(dict(change=None, decision="got_it", adherence=70), i).startswith("You kept your plan last week. Your adherence went from 70% to 90%")


def test_rule2_also_fires_on_training_days():
    """Reps adherence 60 % is not < 60 %, but 2 of 4 training days done (50 %) is: rule 2, never more."""
    v, s = R.decide(wo(adherence=60, adherence_prev=80, days_done=2, days_planned=4, missed_days=["Tue", "Fri"]))
    assert s["rule"] == 2 and s["kind"] == "tip" and "2 of 4 training days" in s["cause"]
    assert "2 of 4 training days done (a day counts from 50% of its planned reps)." in v["how"]
    _, s = R.decide(wo(adherence=60, days_done=2, days_planned=4, prev_low=True))
    assert s["rule"] == 2 and s["change"]["delta"] == -1
    _, s = R.decide(wo(adherence=75, days_done=3, days_planned=4, sets_reached=60))    # 75 % of days: not rule 2
    assert s["rule"] != 2
    assert R.low_week(59, 4, 4) and R.low_week(90, 2, 4) and not R.low_week(60, 3, 5) and not R.low_week(None, 0, 0)


def test_close_to_goal_never_changes_the_plan_or_calories():
    """User's rule (2026-12-09): only a far gap changes anything; just outside the on-track band = Close to goal."""
    cases = [wn(rate_pct=-0.12, delta_kg=-0.1),                          # lose, a bit slow (would be +1 set)
             wn(rate_pct=-0.2, delta_kg=-0.16, w_goal="weight"),         # lose, a bit slow (would be −100 kcal)
             wn(rate_pct=-1.2, delta_kg=-0.95),                          # lose, a bit fast (would be +100 kcal)
             wn(n_goal="gain", rate_pct=0.15, delta_kg=0.1),             # gain, a bit slow (would be +100 kcal)
             wn(n_goal="gain", rate_pct=0.7, delta_kg=0.5),              # gain, a bit fast (would be −100 kcal)
             wn(n_goal="maintain", delta_kg=0.8, rate_pct=1.0),
             wo(w_goal="stamina", stats=dict(metric="challenge", label="60-s challenge", this=35, prev=34, pct=3)),
             wo(w_goal="strength", adherence=75)]
    for i in cases:
        v, s = R.decide(i)
        assert v["status"] == "close" and s["kind"] == "tip" and s["change"] is None and s["outcome"] == "keep", (i, v, s)
    # far: the same goals one step further do change
    for i in (wn(), wn(rate_pct=-1.4, delta_kg=-1.1), wn(n_goal="gain", rate_pct=0.05, delta_kg=0.04)):
        assert R.decide(i)[1]["kind"] == "change"
    # the food tip still shows when close (a tip, no change)
    _, s = R.decide(wn(rate_pct=-0.16, delta_kg=-0.13, on_days=["Mon", "Wed", "Fri"], over_days=["Tue", "Thu", "Sat"]))
    assert s["rule"] == 3 and s["change"] is None


def test_far_behind_changes_the_plan_and_the_calories_together():
    """User's rule (2026-12-09): far behind on a weight goal → sets AND calories, one Accept; close → nothing."""
    _, s = R.decide(wn(n_goal="gain", w_goal="muscle", rate_pct=0.05, delta_kg=0.04))
    assert [(c["field"], c["delta"]) for c in s["changes"]] == [("kcal", 100), ("sets", 1)]
    _, s = R.decide(wn(n_goal="gain", w_goal="stamina", rate_pct=0.05, delta_kg=0.04))      # gain + stamina: calories only
    assert [(c["field"], c["delta"]) for c in s["changes"]] == [("kcal", 100)]
    _, s = R.decide(wn(w_goal="weight"))                                                  # lose + weight: calories only
    assert [(c["field"], c["delta"]) for c in s["changes"]] == [("kcal", -100)]
    _, s = R.decide(wn(health_check=True))                     # health check: more sets AND a deeper deficit are blocked
    assert s["kind"] == "tip" and s["rule"] == 1
    _, s = R.decide(wn(rate_pct=-0.12, delta_kg=-0.1))         # close: nothing
    assert s["kind"] == "tip" and s.get("changes") is None
    prev = dict(changes=[dict(field="sets", exercise="_all", delta=1, from_value=3, to_value=4),
                         dict(field="kcal", exercise="_kcal", delta=-100, from_value=2200, to_value=2100)], decision="accepted")
    assert R.transition(prev, wn()).startswith("Last week you accepted +1 set and −100 kcal.")
