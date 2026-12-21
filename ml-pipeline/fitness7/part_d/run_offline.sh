#!/usr/bin/env bash
# QA Part D — the CPU-heavy offline part, after the live runs: D-B virtual-camera sweep (4 shards)
# + re-runs of the existing probes on the CURRENT engine. Outputs only under
# docs/testing/results/part-d/; validate_switch.mjs always writes fitness7/switch_validation.json,
# so the committed copy is backed up first and restored after the run.
set -u
REPO="$(cd "$(dirname "$0")/../../.." && pwd)"
OUTD="$REPO/docs/testing/results/part-d"
P="$OUTD/probes"; mkdir -p "$P"
FE="$REPO/motionforge-frontend"; F7="$REPO/ml-pipeline/fitness7"

( cd "$FE" && for s in 0 1 2 3; do node --import ./scripts/esm-loader.mjs tests/part-d/run_db.mjs "$s/4" > "$OUTD/db/run_$s.log" 2>&1 & done; wait ) &
( cd "$F7" && OUT=../../docs/testing/results/part-d/probes/movement_validation_current.json node --import ./esm-loader.mjs validate_movement.mjs push_up,abs,back,squat,bicep_curl > "$P/validate_movement.log" 2>&1 \
    && MV=../../docs/testing/results/part-d/probes/movement_validation_current.json "$REPO/ml-pipeline/venv/Scripts/python" evaluate_movement.py --md "$P/evaluate_movement.md" > "$P/evaluate_movement.log" 2>&1 ) &
( cd "$F7" && cp switch_validation.json "$OUTD/tmp/switch_validation.committed.json" \
    && node --import ./esm-loader.mjs validate_switch.mjs > "$P/validate_switch.log" 2>&1; \
    cp switch_validation.json "$P/switch_validation_current.json"; \
    "$REPO/ml-pipeline/venv/Scripts/python" switch_views.py > "$P/switch_views.txt" 2>&1; \
    cp "$OUTD/tmp/switch_validation.committed.json" switch_validation.json ) &
( cd "$F7" && node --import ./esm-loader.mjs cue_probe.mjs current > "$P/cue_probe.txt" 2>&1 ) &
( cd "$F7" && node --import ./esm-loader.mjs form_check_audit.mjs --md "$P/form_check_audit.md" > "$P/form_check_audit.log" 2>&1 ) &
( cd "$F7" && node --import ../../motionforge-frontend/scripts/esm-loader.mjs false_mismatch_probe.mjs all > "$P/false_mismatch_probe.txt" 2>&1 ) &
wait
echo "offline part done"
