"""Shoulder press (2026-12-05): the backend accepts it, prices it, coaches it, rewards it and maps it to body regions —
like the other exercises. The hidden row's All-Rounder slot is filled by the press OR an earlier row session."""
from datetime import date, timedelta

from app.analytics import calories as K
from app.analytics import metrics as M
from app.chatbot import retrieval as R
from app.coach import router as coach_router
from app.coach import rules as coach_rules
from app.gamification import catalog as C
from app.gamification import engine as E
from app.injury import catalog as IC
from app.injury import service as IS
from app.sessions import schemas as S

PRESS = "dumbbell_shoulder_press"
D0 = date(2026, 12, 1)


def fact(i, ex):
    from datetime import datetime
    t = datetime.combine(D0, datetime.min.time()) + timedelta(hours=10, minutes=i)
    return E.Fact(id=f"s{i}", exercise=ex, started_at=t, ended_at=t + timedelta(minutes=5), local_date=D0, score=90.0,
                  reps=[E.Rep(True, 95.0, ()) for _ in range(8)])


def test_saved_and_counted_like_the_other_exercises():
    assert PRESS in S.EXERCISE_TYPES and PRESS in M.EXERCISE_TYPES
    assert M.KEY_METRICS[PRESS] == {"label": "Elbow angle at lockout", "unit": "°", "better": "higher"}
    assert PRESS in coach_router.EXERCISES and coach_rules.NAMES[PRESS] == "shoulder presses"
    assert coach_rules.SAFETY_FAULTS["back_arch"] == "arching the back"


def test_calories_use_the_2024_compendium_free_weight_range():
    assert K.MET_RANGE[PRESS] is K.DUMBBELL and K.DUMBBELL["codes"] == ("02054", "02050")
    assert K.met_for(PRESS, 0, 60) == 3.5                     # no valid reps → the general MET
    assert K.met_for(PRESS, 20, 60) == 6.0                    # 20 valid reps / active minute → the vigorous MET
    assert K.session_kcal(PRESS, 10, 600, 70) is not None


def test_all_rounder_needs_the_press_or_an_earlier_row():
    four = ["squat", "dumbbell_bicep_curl", "pushup", "dumbbell_side_bend"]
    assert C.ALL_ROUNDER_EXERCISES == (*four, PRESS)
    met = lambda exs: E.badge_states([fact(i, e) for i, e in enumerate(exs)], D0)["all_rounder"]
    assert not met(four)["met"] and met(four)["progress"] == 4
    assert met([*four, PRESS])["met"]
    assert met([*four, "dumbbell_bent_over_row"])["met"]           # row holders keep the badge
    assert not met([*four, "deadlift"])["met"]
    assert met([*four[:3], "dumbbell_bent_over_row", PRESS])["progress"] == 4   # row and press fill ONE slot


def test_press_challenge_is_assignable_and_the_row_one_is_not():
    ch = C.CHALLENGE_BY_KEY["strict_presses_25"]
    assert ch["exercise"] == PRESS and ch["metric"] == "valid_reps" and ch["target"] == 25
    assert [c["key"] for c in E.EX_CHALLENGES[PRESS]] == ["strict_presses_25"]
    assert "dumbbell_bent_over_row" not in E.EX_CHALLENGES
    keys = {c["key"] for w in range(8) for c in E.assign_week("u1", date(2026, 11, 2) + timedelta(weeks=w), {PRESS}, 5)}
    assert "strict_presses_25" in keys
    assert E.plan_exercises({"days": [{"exercises": [PRESS]}]}) == {PRESS}


def test_injury_regions_shoulder_and_back():
    assert IC.EXERCISE_REGIONS[PRESS] == ["shoulder", "spine"]
    assert IC.REGION_OF_KEY["elbow_flare"] == "shoulder" and IC.REGION_OF_KEY["shrug"] == "shoulder"
    assert IC.REGION_OF_KEY["back_arch"] == "spine" and IC.REGION_OF_KEY["arm_down"] is None
    assert IC.SAFETY_REASONS[PRESS] == ["back_arch"] and PRESS in IS.SELECTABLE


def test_chatbot_knows_the_press():
    know = R.knowledge_chunks()
    picked = R.select_context(know, "How does the app judge my shoulder press?")
    assert picked and picked[0].title == "Dumbbell shoulder press: how the app judges it"
    assert "45°" in picked[0].text and R.NAME[PRESS] == "shoulder press"
