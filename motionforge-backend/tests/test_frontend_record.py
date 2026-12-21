"""The record the frontend actually builds (tests/fixtures/frontend_record.json, written by
motionforge-frontend/scripts/make-record-fixture.mjs) is accepted and round-trips."""
import json
from pathlib import Path

REC = json.loads((Path(__file__).parent / "fixtures" / "frontend_record.json").read_text(encoding="utf-8"))


def test_frontend_record_is_accepted_and_round_trips(client, user):
    _, h = user
    r = client.post("/api/v1/sessions/complete", json=REC, headers=h)
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["client_session_id"] == REC["client_session_id"]
    assert body["reps_valid"] == REC["reps_valid"] and len(body["reps"]) == len(REC["reps"])
    assert body["accuracy_avg"] == REC["accuracy_avg"]
    assert body["error_counts"] == REC["error_counts"]
    assert [x["key_metric"] for x in body["reps"]] == [x["key_metric"] for x in REC["reps"]]
    assert body["injury"]["overall_level"] == "HIGH" and body["flags"]
    # the 00:30 Karachi start lands on the Karachi day in history filters
    assert body["timezone"] == "Asia/Karachi"
    assert REC["outcome"] == "completed" and body["outcome"] == "completed" and body["status"] == "completed"
