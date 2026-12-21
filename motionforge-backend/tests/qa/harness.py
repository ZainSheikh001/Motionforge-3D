"""QA harness (docs/testing): every case records the ACTUAL value it computed and its Pass / Fail
into docs/testing/results/raw/backend/<module>.json (written at the end of the pytest run by
tests/qa/conftest.py), then asserts. The report tables are built only from these files.

    T = qa_table(__name__, "UB-level", level="unit", title="level_for_xp() …", objective="…")
    @pytest.mark.parametrize("case", CASES, ids=...)
    def test_x(case): T.check(case["no"], case["name"], case["attr"], case["expected"], actual, passed)
"""
from __future__ import annotations

import json
import math
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
OUT_DIR = ROOT / "docs" / "testing" / "results" / "raw" / "backend"
REGISTRY: dict[str, list[dict]] = {}


def fmt(v) -> str:
    if v is None:
        return "None"
    if isinstance(v, bool):
        return "True" if v else "False"
    if isinstance(v, float):
        return "NaN" if math.isnan(v) else (str(int(v)) if v.is_integer() else f"{v:.2f}".rstrip("0").rstrip("."))
    if isinstance(v, (dict, list, tuple)):
        return json.dumps(v, default=str, ensure_ascii=False)
    return str(v)


class QATable:
    def __init__(self, module: str, key: str, **meta):
        self.module = module.split(".")[-1]
        self.data = {"key": key, "layer": "backend", **meta, "rows": []}
        REGISTRY.setdefault(self.module, []).append(self.data)

    def check(self, no: int, name: str, attr: str, expected: str, actual, passed: bool) -> None:
        row = {"no": no, "name": name, "attr": attr, "expected": expected,
               "actual": actual if isinstance(actual, str) else fmt(actual), "result": "Pass" if passed else "Fail"}
        rows = self.data["rows"]
        rows[:] = [r for r in rows if r["no"] != no] + [row]
        rows.sort(key=lambda r: r["no"])
        assert passed, f"{self.data['key']} #{no} {name} — expected: {expected} — actual: {row['actual']}"

    def soft(self, no: int, name: str, attr: str, expected: str, actual, passed: bool) -> bool:
        """Record a row without stopping the scenario (integration steps run in order); call
        finish() at the end to fail the test if any row failed."""
        try:
            self.check(no, name, attr, expected, actual, passed)
        except AssertionError:
            pass
        return passed

    def finish(self) -> None:
        bad = [f"#{r['no']} {r['name']} — expected: {r['expected']} — actual: {r['actual']}" for r in self.data["rows"] if r["result"] == "Fail"]
        assert not bad, f"{self.data['key']}: " + " | ".join(bad)


def qa_table(module: str, key: str, **meta) -> QATable:
    return QATable(module, key, **meta)


def write_all() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).isoformat()
    for module, tables in REGISTRY.items():
        (OUT_DIR / f"{module}.json").write_text(json.dumps(
            {"file": module, "layer": "backend", "generated": stamp, "tables": tables}, indent=1, ensure_ascii=False), encoding="utf-8")
