"""Suggested workout window — pure, minutes of the day. Every rule here is a DESIGN CHOICE (no published source
gives a "best time to train" for a routine), written down and unit-tested:

  busy     = before waking · work / study hours (a night shift wraps past midnight) · each meal + MEAL_BLOCK_MIN
             after it (the same 60 min the fuel check calls "just ate") · after LATEST_END
  window   = the preferred time, if [preferred, preferred + session] is free
           → else the first free slot of the session length after work ends (evening first)
           → else the first free slot from waking
           → else the preferred time anyway, with reason 'no_free_slot' (the user decides)
"""
from __future__ import annotations

DAY = 24 * 60
MEAL_BLOCK_MIN = 60          # DESIGN CHOICE: no hard training in the hour after a meal (fuel check "just ate")
LATEST_END = 22 * 60 + 30    # DESIGN CHOICE: the window ends by 22:30
STEP = 15                    # candidate start times every 15 min
DEFAULT_SESSION_MIN = 30


def hm(t: str | None) -> int | None:
    """'18:30' / '18:30:00' → 1110."""
    if not t:
        return None
    h, m = str(t).split(":")[:2]
    return int(h) * 60 + int(m)


def fmt(m: int) -> str:
    m %= DAY
    return f"{m // 60:02d}:{m % 60:02d}"


def _busy(wake: int | None, work: tuple[int, int] | None, meals: list[int]) -> list[tuple[int, int]]:
    out = []
    if wake is not None:
        out.append((0, wake))
    if work is not None:
        a, b = work
        if a == b:
            pass
        elif a < b:
            out.append((a, b))
        else:                                    # night shift: wraps past midnight
            out += [(a, DAY), (0, b)]
    for m in meals:
        out.append((m, min(DAY, m + MEAL_BLOCK_MIN)))
    out.append((LATEST_END, DAY))
    return out


def _free(start: int, length: int, busy: list[tuple[int, int]]) -> bool:
    end = start + length
    if end > DAY:
        return False
    return all(end <= a or start >= b for a, b in busy)


def suggest(*, wake: str | None, work_start: str | None, work_end: str | None, meals: list[str],
            preferred: str | None, session_min: int = DEFAULT_SESSION_MIN) -> dict:
    w = hm(wake)
    ws, we = hm(work_start), hm(work_end)
    work = (ws, we) if ws is not None and we is not None else None
    meal_m = sorted(m for m in (hm(x) for x in meals or []) if m is not None)
    busy = _busy(w, work, meal_m)
    length = max(10, min(120, int(session_min or DEFAULT_SESSION_MIN)))
    p = hm(preferred)

    def win(start, reason):
        return dict(start=fmt(start), end=fmt(start + length), reason=reason, session_min=length)

    if p is not None and _free(p, length, busy):
        return win(p, "preferred")
    after_work = we if work is not None and we is not None and (ws is None or ws < we) else None
    for origin, reason in ((after_work, "after_work"), (w if w is not None else 6 * 60, "first_free")):
        if origin is None:
            continue
        t = origin + (-origin) % STEP
        while t + length <= DAY:
            if _free(t, length, busy):
                return win(t, reason)
            t += STEP
    return win(p if p is not None else 18 * 60, "no_free_slot")
