"""SDS 5.3 Business Rules Testing: builds docs/testing/business-rules.md from the recorded rows
(results/business-rules/backend.json, frontend.json) and the existing DB tests cited as evidence
(results/business-rules/backend_refs.txt). Also returns the report section (lines()) for build_report."""
import json
import re
from pathlib import Path

T = Path(__file__).resolve().parents[1]
R = T / "results" / "business-rules"

GROUPS = [
    ("BR-1", "XP per session", "Session XP: base only for Set 1, rep XP at ≥ 90 % (max 50 reps), perfect set, perfect session, daily cap, eligibility."),
    ("BR-2", "Levels and titles", "Level thresholds 500(L−1) + 50(L−1)(L−2) and the title bands."),
    ("BR-3", "Session status (server, mirrored in the app)", "Completed only with outcome completed AND (≥ 20 s active and ≥ 1 valid rep, OR a reached set with ≥ max(5, target) valid reps)."),
    ("BR-4", "Sets and targets", "Custom limits, mode rest, setup choices per mode, set tracker, next set (server + outbox), summary text."),
    ("BR-5", "Session outcomes", "Every rule of sessionOutcome(), in the order the code applies them."),
    ("BR-6", "Modes and plan", "Week volumes and rest per mode and fitness level, Gym without the 60-s challenge, week unlock, Athlete metrics thresholds."),
    ("BR-7", "Badges and weekly challenges", "Each badge at target − 1 / at target / condition lost; 3 challenges per week, Monday weeks, 60 % targets for new users, no repeat, no hidden exercises."),
    ("BR-8", "Privacy and integrity", "Raw-pose keys rejected (422); idempotent save; hidden users off the leaderboard."),
]

# existing DB tests cited as evidence (rule id, conditions, expected, test node id)
REFS = [
    ("BR-1.R1", "5 sessions of 420 XP on one local day (save path, real DB)", "420, 420, 420, 240 (capped), 0 (capped)",
     "motionforge-backend/tests/test_gamification.py::test_daily_cap_through_the_save_path"),
    ("BR-1.R2", "needs_work / too_short / wrong_exercise sessions saved", "0 XP, no award event",
     "motionforge-backend/tests/test_gamification.py::test_non_completed_sessions_earn_nothing"),
    ("BR-7.R1", "first badge earned over 3 sessions", "one badge event (first_session, 100 XP)",
     "motionforge-backend/tests/test_gamification.py::test_badge_awarded_once_with_its_xp"),
    ("BR-7.R2", "qualifying session deleted", "XP revoked, badge and challenge revoked",
     "motionforge-backend/tests/test_gamification.py::test_delete_revokes_xp_badges_and_challenge"),
    ("BR-7.R3", "session at 00:30 Monday Karachi time", "counts in the new local week",
     "motionforge-backend/tests/test_gamification.py::test_week_boundary_is_local_karachi"),
    ("BR-7.R4", "challenge completed, week ends", "XP once; unfinished → expired",
     "motionforge-backend/tests/test_gamification.py::test_challenge_completion_awards_once_and_expires_after_the_week"),
    ("BR-8.R1", "same client_session_id posted twice", "200, still one session",
     "motionforge-backend/tests/test_sessions.py::test_complete_is_idempotent_on_client_session_id"),
    ("BR-8.R2", "same session twice + backfill twice", "XP awarded once",
     "motionforge-backend/tests/test_gamification.py::test_same_session_twice_and_backfill_twice_award_once"),
    ("BR-8.R3", "POST /sessions/complete with landmark-like fields", "422",
     "motionforge-backend/tests/test_sessions.py::test_landmark_like_fields_are_rejected"),
    ("BR-8.R4", "user hidden from the leaderboard", "not ranked, not shown to others",
     "motionforge-backend/tests/test_gamification.py::test_leaderboard_privacy_ties_and_opt_out"),
    ("BR-8.R5", "hidden user, every period", "no rank in week / month / all",
     "motionforge-backend/tests/test_e2e_oct14.py::test_hidden_user_has_no_rank_in_any_period_and_is_excluded_for_others"),
]
UNTESTED = [("BR-1.U1", "badge / challenge XP on a day already at the 1,500 session-XP cap", "badge / challenge XP still awarded (not capped)",
             "no existing test; needs the DB (service.sync) — not written, per the task's rule")]
DEFECT_OF = {"BR-6.11": "D-19"}


def rows():
    out = []
    for name in ("backend.json", "frontend.json"):
        f = R / name
        if f.exists():
            out += json.loads(f.read_text(encoding="utf-8"))
    ref_txt = (R / "backend_refs.txt").read_text(encoding="utf-8") if (R / "backend_refs.txt").exists() else ""
    for rid, cond, exp, node in REFS:
        short = node.split("motionforge-backend/", 1)[1]
        ok = f"PASSED {short}" in ref_txt
        out.append({"rule": rid, "conditions": cond, "expected": exp, "actual": "existing test passed (run 2026-10-17)" if ok else "existing test did not pass",
                    "result": "Pass" if ok else "Fail", "test": node})
    for rid, cond, exp, why in UNTESTED:
        out.append({"rule": rid, "conditions": cond, "expected": exp, "actual": why, "result": "Not tested", "test": "—"})
    return out


def _key(rid):
    g, rest = rid.split(".", 1)
    m = re.match(r"([A-Z]?)(\d+)([a-z]?)", rest)
    return (int(g.split("-")[1]), m.group(1) if m else "", int(m.group(2)) if m else 0, m.group(3) if m else "")


def esc(s):
    return str(s).replace("|", "\\|")


def build():
    rs = sorted(rows(), key=lambda r: _key(r["rule"]))
    L = ["# MotionForge 3D — 5.3 Business Rules Testing", "",
         "Decision tables over the app's business rules, tested on the pure rule functions directly (no server, no browser, no video). "
         "Boundary values just below / at / just above every limit. Expected results = the documented rules (SDS / CLAUDE.md); "
         "where a rule needs the database (idempotent save, leaderboard privacy, revocation), an existing passing pytest test is cited instead of a new one. "
         "No application file was changed.", "",
         "Run: `cd motionforge-backend && pytest tests/test_business_rules.py` · `cd motionforge-frontend && node --import ./scripts/esm-loader.mjs --test tests/business-rules.test.mjs` "
         "· report: `python docs/testing/tools/business_rules.py`.", ""]
    summary = []
    for gid, title, desc in GROUPS:
        g = [r for r in rs if r["rule"].split(".")[0] == gid]
        L += [f"## {gid} {title}", "", desc, "",
              "| Rule ID | Conditions (inputs) | Expected result | Actual result | Pass/Fail | Test (file::name) |", "|---|---|---|---|---|---|"]
        for r in g:
            res = r["result"] + (f" ({DEFECT_OF[r['rule']]})" if r["rule"] in DEFECT_OF else "")
            L.append(f"| {r['rule']} | {esc(r['conditions'])} | {esc(r['expected'])} | {esc(r['actual'])} | {res} | {esc(r['test'])} |")
        L.append("")
        summary.append((gid, title, len(g), sum(r["result"] == "Pass" for r in g), sum(r["result"] == "Fail" for r in g),
                        sum(r["result"] == "Not tested" for r in g)))
    L += ["## Summary", "", "| Group | Rules | Pass | Fail | Not tested |", "|---|---|---|---|---|"]
    for gid, title, n, p, f, u in summary:
        L.append(f"| {gid} {title} | {n} | {p} | {f} | {u} |")
    tot = [sum(x[i] for x in summary) for i in (2, 3, 4, 5)]
    L += [f"| **All** | {tot[0]} | {tot[1]} | {tot[2]} | {tot[3]} |", "",
          "## Defects", "",
          "- **D-19 (Low, Open)** — BR-6.11: Athlete plan rest for beginners is 60 s (`REST_SECONDS.athlete.beginner`), outside the documented Athlete rest of 20–45 s (CLAUDE.md \"Training Modes\"). Code and documentation disagree; not fixed (testing only).",
          ""]
    (T / "business-rules.md").write_text("\n".join(L), encoding="utf-8")
    return summary, tot


def lines():
    """The Chapter 5 section (5.3) for build_report."""
    summary, tot = build()
    L = ["## 5.3 Business Rules Testing", "",
         "Decision-table tests of the business rules on the pure rule functions (backend gamification catalog / engine and session status; "
         "frontend set tracker, session record, outcomes, plan generator, Athlete metrics), with boundary values just below / at / just above every limit. "
         "Rules that need the database are evidenced by existing passing pytest tests. Full decision tables: `business-rules.md`.", "",
         f"{tot[0]} rules — {tot[1]} passed, {tot[2]} failed, {tot[3]} not tested.", "",
         "| Group | Rules | Pass | Fail | Not tested |", "|---|---|---|---|---|"]
    for gid, title, n, p, f, u in summary:
        L.append(f"| {gid} {title} | {n} | {p} | {f} | {u} |")
    L += [f"| **All** | {tot[0]} | {tot[1]} | {tot[2]} | {tot[3]} |", "",
          "Failed: BR-6.11 → D-19 (Athlete beginner plan rest 60 s vs documented 20–45 s). Not tested: BR-1.U1 (badge / challenge XP above the daily cap — needs the DB and no existing test covers it).", ""]
    return L


if __name__ == "__main__":
    s, t = build()
    print(t)
    for x in s:
        print(x)
