"""Injury tracker (Part A) — pure; the same rules as motionforge-frontend/src/utils/injuryTracker.js, computed ONLY
from saved session details (active_seconds, reps in attempt order with errors[{key, duration_ms}], rejected_reason).
Both are checked against tests/fixtures/injury_tracker_cases.json. Numbers: app/injury/catalog.py.
"""
import math
import re
from datetime import date, datetime

from app.injury import catalog as C

LEVELS = ("Low", "Medium", "High")
_SIDE = re.compile(r"_(left|right|body)$")
_HISTORY_WORDS = {
    # English + Roman Urdu (ghutna knee, kamar back, gardan neck, kandha shoulder) with spelling variants;
    # never "qamar" (a common name)
    "knee": re.compile(r"\b(knees?|acl|mcl|meniscus|patella|kneecap|gh?utn(a|aa|ay|e|ey|on|o|ein)?)\b", re.I),
    "spine": re.compile(r"\b(back|spine|spinal|lumbar|disc|disk|sciatica|neck|kamm?a?r|g[ae]rd[ao]?n)\b", re.I),
    "shoulder": re.compile(r"\b(shoulders?|rotator|elbows?|kh?andh(a|aa|ay|e|ey|on|o)?)\b", re.I),
}
_UNKNOWN = object()


def _strip(k) -> str:
    return _SIDE.sub("", str(k or ""))


def region_of_key(key):
    """'knee' | 'spine' | 'shoulder' | None (form-only); an unknown key also reads as None."""
    k = str(key or "")
    if k in C.REGION_OF_KEY:
        return C.REGION_OF_KEY[k]
    b = _strip(k)
    if b in C.REGION_OF_KEY:
        return C.REGION_OF_KEY[b]
    return None


def history_regions(text) -> list[str]:
    t = str(text or "")
    return [r for r in C.REGIONS if _HISTORY_WORDS[r].search(t)]


def _is_high(exercise, key) -> bool:
    keys = C.SAFETY_KEYS.get(exercise or "", [])
    return key in keys or _strip(key) in keys


def level_of(score):
    if score is None:
        return None
    return "Low" if score <= C.LOW_THRESHOLD else "Medium" if score <= C.HIGH_THRESHOLD else "High"


def _max_level(a, b):
    if a is None:
        return b
    if b is None:
        return a
    return LEVELS[max(LEVELS.index(a), LEVELS.index(b))]


def _r1(x: float) -> float:
    # JS Math.round(x * 10) / 10 (half up), not Python's banker's rounding
    return math.floor(x * 10 + 0.5) / 10


def _num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def _judged_in(s: dict, key) -> bool:
    """A1: is this check judged in the session's camera view? (No saved view = judged.)"""
    views = C.CHECK_VIEWS.get(s.get("exercise_type") or "", {}).get(_strip(key))
    view = s.get("camera_view")
    return not views or not view or view in views


def rep_faults(s: dict, rep: dict) -> list[dict]:
    """A1 (2026-12-05): a rep's joint faults → [{key, region, d (ms | None = untimed), high, inferred}] — recorded errors
    from checks judged in the session's view, plus, for a rep REJECTED for a joint fault with no recorded fault in that
    region, that fault for REJECTED_FAULT_SHARE of the rep's time. Different-movement reps have none."""
    if rep.get("rejected_reason") == "different_movement":
        return []
    ex = s.get("exercise_type")
    ignored = C.IGNORED_CHECKS.get(ex or "", {})
    out = []
    for e in rep.get("errors") or []:
        key = e if isinstance(e, str) else (e or {}).get("key")
        region = region_of_key(key)
        if not region or not _judged_in(s, key) or _strip(key) in ignored.get("checks", []):
            continue
        d = e.get("duration_ms") if isinstance(e, dict) and _num(e.get("duration_ms")) else None
        out.append({"key": _strip(key), "region": region, "d": d, "high": _is_high(ex, key), "inferred": False})
    reason = rep.get("rejected_reason") if rep.get("valid") is False else None
    if reason in ignored.get("reasons", []):
        reason = None
    region = region_of_key(reason) if reason else None
    if region and not any(f["region"] == region for f in out):
        d = rep["duration_ms"] * C.REJECTED_FAULT_SHARE if _num(rep.get("duration_ms")) else None
        out.append({"key": _strip(reason), "region": region, "d": d,
                    "high": reason in C.SAFETY_REASONS.get(ex or "", []), "inferred": True})
    return out


def eligible(s: dict) -> bool:
    """A session the body check uses: not posture analysis, and ≥ TRACKER_MIN_ACTIVE_S active (without wrong-exercise
    time) OR a set that reached its target with ≥ TRACKER_SET_MIN_REPS valid reps (E2E 2026-12-06)."""
    if s.get("exercise_type") == "posture_analysis":
        return False
    if effective_active_ms(s) >= C.TRACKER_MIN_ACTIVE_S * 1000:
        return True
    valid = s.get("reps_valid")
    if valid is None:
        valid = sum(1 for r in s.get("reps") or [] if r.get("valid"))
    return bool(s.get("target_reached")) and valid >= C.TRACKER_SET_MIN_REPS and effective_active_ms(s) > 0


def effective_active_ms(s: dict) -> float:
    """A4 (2026-12-05): active time without the wrong-exercise episodes (ms) — not judged with this exercise's rules."""
    mm = sum(max(0, e["duration_ms"]) for e in s.get("mismatch_episodes") or []
             if isinstance(e, dict) and _num(e.get("duration_ms")))
    return max(0, (s.get("active_seconds") or 0) * 1000 - mm)


def session_scores(s: dict, history=()) -> dict:
    ta = effective_active_ms(s)
    regions = {r: {"t_error_ms": 0, "t_high_ms": 0, "flags": 0} for r in C.REGIONS}
    flags, run, untimed = [], {}, 0
    for i, rep in enumerate(s.get("reps") or []):
        if rep.get("rejected_reason") == "different_movement":
            continue
        te, th, keys = {}, {}, []
        for f in rep_faults(s, rep):
            if f["key"] not in keys:
                keys.append(f["key"])
            if f["d"] is None:
                untimed += 1
                continue
            te[f["region"]] = te.get(f["region"], 0) + f["d"]
            if f["high"]:
                th[f["region"]] = th.get(f["region"], 0) + f["d"]
        cap = rep["duration_ms"] if _num(rep.get("duration_ms")) else math.inf
        for r in C.REGIONS:
            regions[r]["t_error_ms"] += min(cap, te.get(r, 0))
            regions[r]["t_high_ms"] += min(cap, th.get(r, 0))
        for k in list(run):
            if k not in keys:
                run[k] = 0
        for k in keys:
            run[k] = run.get(k, 0) + 1
            region = region_of_key(k)
            need = C.HISTORY_CONSECUTIVE_THRESHOLD if region in history else C.CONSECUTIVE_REPS_THRESHOLD
            if run[k] == need:                                    # once per streak
                regions[region]["flags"] += 1
                flags.append({"region": region, "key": k, "rep_index": i})
    for r in C.REGIONS:
        g = regions[r]
        g["score"] = (_r1(min(100, C.ERROR_TIME_WEIGHT * g["t_error_ms"] / ta + C.HIGH_TIME_WEIGHT * g["t_high_ms"] / ta
                              + C.RISK_PER_FLAG * g["flags"])) if ta > 0 else None)
    return {"session_id": s.get("id"), "started_at": s.get("started_at"), "regions": regions, "flags": flags,
            "untimed_errors": untimed}


def top_errors(sessions, now_t) -> dict:
    """Most frequent error per region over the last 7 days ('week'), else the whole window ('window')."""
    def count(lst):
        hits, totals = {}, {}
        for s in lst:
            ex = s.get("exercise_type")
            for rep in s.get("reps") or []:
                if rep.get("rejected_reason") == "different_movement":
                    continue
                totals[ex] = totals.get(ex, 0) + 1
                keys = []
                for f in rep_faults(s, rep):
                    if f["key"] not in keys:
                        keys.append(f["key"])
                for k in keys:
                    i = f"{region_of_key(k)}|{k}|{ex}"
                    hits[i] = hits.get(i, 0) + 1
        out = {}
        for i, n in hits.items():
            region, key, ex = i.split("|")
            cur = out.get(region)
            if cur is None or n > cur["reps"] or (n == cur["reps"] and i < f"{region}|{cur['key']}|{cur['exercise']}"):
                out[region] = {"key": key, "exercise": ex, "reps": n, "of": totals[ex]}
        return out

    week = count([s for s in sessions if (now_t - _parse(s["started_at"])).total_seconds() < 7 * 24 * 3600])
    allw = count(sessions)
    return {r: ({**week[r], "period": "week"} if r in week else {**allw[r], "period": "window"} if r in allw else None)
            for r in C.REGIONS}


def _parse(t) -> datetime:
    if isinstance(t, datetime):
        return t
    return datetime.fromisoformat(str(t).replace("Z", "+00:00"))


def _d(v) -> date:
    return v if isinstance(v, date) else date.fromisoformat(str(v))


def _mean(xs):
    return sum(xs) / len(xs) if xs else None


def _trend(newer, older):
    if newer is None or older is None:
        return None
    d = _r1(newer - older)
    return {"dir": "steady" if abs(d) < C.TREND_STEADY_POINTS else "worse" if d > 0 else "better", "change": d}


def overall_source(regions: dict, level) -> dict | None:
    """#5 (2026-12-07): where the overall level comes from — {region, kind 'form', score}. Simple Joint Health
    (2026-12-09): levels come from the form score (a Start check-in can reset it); the highest score at that
    level wins (ties → region order). None at Low / no data."""
    if level not in ("Medium", "High"):
        return None
    form = [r for r in C.REGIONS if regions[r]["level"] == level and regions[r]["level_source"] == "tracker"]
    if form:
        r = max(form, key=lambda x: (regions[x]["score"] or 0, -C.REGIONS.index(x)))
        return {"region": r, "kind": "form", "score": regions[r]["score"]}
    return None


def session_level(session) -> str | None:
    """#11 (2026-12-07): ONE saved session's joint level under TODAY's joint-scope rules, recomputed from its saved reps
    (the Coach used the level saved with the session, computed by the rules of its day). Low | Medium | High | None (no
    joint covered — e.g. no attempt)."""
    if session.get("exercise_type") == "posture_analysis" or effective_active_ms(session) <= 0:
        return None
    sc = session_scores(session)
    vals = [sc["regions"][r]["score"] for r in C.REGIONS if covers(session, sc, r) and sc["regions"][r]["score"] is not None]
    return level_of(max(vals)) if vals else None


def checked(session, region) -> bool:
    """Is this region checked in this session's camera view? (B3: knee valgus is judged only front-on.) A session without
    a saved view counts as checked."""
    views = C.REGION_VIEWS.get(session.get("exercise_type") or "", {}).get(region)
    view = session.get("camera_view")
    return not views or not view or view in views


def loads(session, region) -> bool:
    """The exercise LOADS this region (catalog.EXERCISE_REGIONS)."""
    return region in C.EXERCISE_REGIONS.get(session.get("exercise_type") or "", [])


def attempts(session) -> int:
    """Rep attempts of the selected exercise (valid or rejected), without the reps rejected as a different movement."""
    return sum(1 for r in session.get("reps") or [] if r.get("rejected_reason") != "different_movement")


def covers(session, scores, region) -> bool:
    """Bug fix (2026-12-02): a session only says something about a region it is checked in AND that its exercise loads,
    or where it actually recorded a form error (e.g. a curl's body swing → back). Never a region by default / list order."""
    # joint scope (2026-12-06): ONLY the joints the session's exercise loads (EXERCISE_REGIONS) — a fault mapped to
    # another joint never counts there
    if not loads(session, region):
        return False
    # Joint Health #8 (2026-12-07): no attempt of the exercise (e.g. a wrong-exercise session) = no evidence of good form
    if attempts(session) == 0:
        return False
    if not checked(session, region):
        return fault_in_view(session, region)
    return True


def fault_in_view(session, region) -> bool:
    """A1 (2026-12-05): a region not checked in this view (side-on squat: knee valgus is front-only) still counts when the
    session recorded a fault of that region from a check that IS judged in its view (heel lift, uneven knees)."""
    return any(f["region"] == region for rep in session.get("reps") or [] for f in rep_faults(session, rep))


def latest_session(scored_all) -> dict | None:
    """B6: the most recent eligible session's own body check (shown before a 14-day level exists) — only the regions
    that session covers; none covered → region None ("Not enough data yet"), never a fallback region."""
    if not scored_all:
        return None
    x = scored_all[-1]
    regs = {}
    for r in C.REGIONS:
        cov = covers(x["s"], x["sc"], r)
        regs[r] = {"score": x["sc"]["regions"][r]["score"] if cov else None, "checked": checked(x["s"], r),
                   "loads": loads(x["s"], r), "covered": cov}
    for r in C.REGIONS:
        regs[r]["level"] = level_of(regs[r]["score"])
    cand = [r for r in C.REGIONS if regs[r]["score"] is not None]
    worst = None
    for r in cand:
        if worst is None or regs[r]["score"] > regs[worst]["score"]:
            worst = r
    top = top_errors([x["s"]], _parse(x["s"]["started_at"]))
    return {"session_id": x["sc"]["session_id"], "started_at": x["s"]["started_at"], "exercise": x["s"].get("exercise_type"),
            "regions": regs, "region": worst, "covered": cand, "level": regs[worst]["level"] if worst else None,
            "top_error": ({**top[worst], "period": None} if worst and top.get(worst) else None)}


def _wmean(items, ref_t):
    """Recency-weighted mean of [(time, score)] as of ref_t (7-day half-life); None when empty."""
    if not items:
        return None
    ws = [0.5 ** (((ref_t - t).total_seconds() / 86400) / C.RECENCY_HALF_LIFE_DAYS) for t, _ in items]
    return sum(w * v for w, (_, v) in zip(ws, items)) / sum(ws)


def reset_of(region_items, anchors, window_s, now_t):
    """The Start check-in reset in force for one joint (catalog BAND_START): anchors [{at, feel}] in time order; each
    one whose level differs from the joint's score at that moment becomes the new starting point. → {at, feel, score,
    from_score} | None. `region_items` = [(time, score)] of the sessions counted for the joint."""
    reset = None
    for a in sorted(anchors, key=lambda a: _parse(a["at"])):
        at = _parse(a["at"])
        if not (0 <= (now_t - at).total_seconds() < window_s) or a.get("feel") not in C.BAND_START:
            continue
        lo = _parse(reset["at"]) if reset else None
        items = ([(lo, reset["score"])] if reset else []) + [(t, v) for t, v in region_items if t <= at and (lo is None or t > lo)]
        before = _wmean(items, at)
        if before is None:
            continue
        if level_of(before) != a["feel"]:
            reset = {"at": a["at"], "feel": a["feel"], "score": C.BAND_START[a["feel"]], "from_score": _r1(before)}
    return reset


def build_injury_summary(sessions, *, now, today, history=(), resets=()) -> dict:
    """The 14-day body check from saved sessions. Simple Joint Health (2026-12-09): a joint's level is its form score's
    level (Low ≤ 30 < Medium ≤ 60 < High). `resets` = the Start check-ins [{region, at, feel}]: an answer at another
    level resets that joint's score to the band start and later sessions count from there (reset_of)."""
    now_t = _parse(now)
    day = 24 * 3600

    def age_s(s):
        return (now_t - _parse(s["started_at"])).total_seconds()

    recent_all = [s for s in sessions if 0 <= age_s(s) < C.TRACKER_WINDOW_DAYS * day]
    used = sorted([s for s in recent_all if eligible(s)], key=lambda s: _parse(s["started_at"]))
    scored = [{"s": s, "sc": session_scores(s, history),
               "w": 0.5 ** ((age_s(s) / day) / C.RECENCY_HALF_LIFE_DAYS)} for s in used]
    enough = len(scored) >= C.TRACKER_MIN_SESSIONS

    def counts(x, r):        # A2 (2026-12-05): only sessions that COVER the region (no dilution by other exercises)
        return covers(x["s"], x["sc"], r)

    def in_view(x, r):       # A1: checked in its view, or a fault recorded there — only for the "not checked" note
        return checked(x["s"], r) or fault_in_view(x["s"], r)
    half = len(scored) // 2
    older, newer = scored[:half], scored[half:]

    regions = {}
    for r in C.REGIONS:
        score = trend = None
        counted = [x for x in scored if counts(x, r)]
        reset = (reset_of([(_parse(x["s"]["started_at"]), x["sc"]["regions"][r]["score"]) for x in counted],
                          [a for a in resets if a.get("region") == r], C.TRACKER_WINDOW_DAYS * day, now_t) if enough else None)
        if reset:                # the reset is the starting point: only later sessions count for this joint
            counted = [x for x in counted if _parse(x["s"]["started_at"]) > _parse(reset["at"])]
        not_checked = None
        if enough and (counted or reset):
            items = ([(_parse(reset["at"]), reset["score"])] if reset else []) + \
                [(_parse(x["s"]["started_at"]), x["sc"]["regions"][r]["score"]) for x in counted]
            score = _r1(_wmean(items, now_t))
            trend = _trend(_mean([x["sc"]["regions"][r]["score"] for x in newer if x in counted]),
                           _mean([x["sc"]["regions"][r]["score"] for x in older if x in counted]))
        seen = [x for x in scored if in_view(x, r)]
        if enough and len(seen) < len(scored):
            views = sorted({v for x in scored if not in_view(x, r)
                            for v in C.REGION_VIEWS.get(x["s"].get("exercise_type") or "", {}).get(r, [])})
            not_checked = {"sessions": len(scored) - len(seen), "views": views, "all": not seen}
        tl = level_of(score)
        regions[r] = {"score": score, "tracker_level": tl, "level": tl, "level_source": "tracker" if tl else None,
                      "covered": bool(reset) or any(covers(x["s"], x["sc"], r) for x in counted),   # (bug fix 2026-12-02)
                      "trend": trend, "flags": sum(x["sc"]["regions"][r]["flags"] for x in counted),
                      "top_error": top_errors([x["s"] for x in counted], now_t)[r] if enough and counted else None,
                      "not_checked": not_checked,
                      # simple Joint Health: the newest session behind the score — the level (and a High pause) ends by
                      # itself when it leaves the 14-day window, if no new session changes the score first
                      "last_counted": (counted[-1]["s"]["started_at"] if counted else reset["at"] if reset else None) if enough else None,
                      # the Start check-in that reset the score ({at, feel, score, from_score}) or None
                      "reset": reset}
    # the overall region comes only from regions the sessions covered (never list order among unused regions)
    scoredr = [r for r in C.REGIONS if regions[r]["score"] is not None and regions[r]["covered"]]
    worst = None
    if enough and scoredr:
        worst = scoredr[0]
        for r in scoredr:
            if regions[r]["score"] > regions[worst]["score"]:
                worst = r

    def worst_of(x):
        vals = [x["sc"]["regions"][r]["score"] for r in C.REGIONS if counts(x, r)]
        return max(vals) if vals else None
    overall_trend = (_trend(_mean([v for v in map(worst_of, newer) if v is not None]),
                            _mean([v for v in map(worst_of, older) if v is not None])) if enough else None)
    level = level_of(regions[worst]["score"]) if worst else None
    for r in C.REGIONS:
        level = _max_level(level, regions[r]["level"])
    return {
        "status": "ok" if enough else "not_enough_data",
        "window_days": C.TRACKER_WINDOW_DAYS,
        # round 2 #7 (2026-12-08): "Based on N sessions" counts only sessions that cover at least one joint (a session
        # with no attempt of its exercise covers none — #8); those are counted apart, like the short ones
        "sessions_used": sum(1 for x in scored if any(counts(x, r) for r in C.REGIONS)),
        "sessions_no_joint": sum(1 for x in scored if not any(counts(x, r) for r in C.REGIONS)),
        "sessions_skipped": len(recent_all) - len(used),
        "overall": {"score": regions[worst]["score"] if worst else None, "level": level, "region": worst,
                    "trend": overall_trend, "source": overall_source(regions, level)},
        "regions": regions,
        "latest_session": latest_session(scored),
        "flags": [{"region": f["region"], "key": f["key"], "session_id": x["sc"]["session_id"],
                   "started_at": x["s"]["started_at"]} for x in scored for f in x["sc"]["flags"] if counts(x, f["region"])],
        "untimed_errors": sum(x["sc"]["untimed_errors"] for x in scored),
    }
