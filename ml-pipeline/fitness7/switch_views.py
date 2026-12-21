"""Per-view switch detection (≤ 4 s) for one selected exercise, supported views only
(a side bend performed side-on / diagonally isn't a supported view for side bends).
  python switch_views.py squat [switch_validation.json]"""
import json, sys
a = sys.argv[1]
r = json.load(open(sys.argv[2] if len(sys.argv) > 2 else 'switch_validation.json'))
hit = lambda rs: sum(1 for x in rs if x['delayMs'] is not None and x['delayMs'] <= 4000)
rs = [x for x in r if x['a'] == a and not (x['b'] == 'abs' and x['view'] != 'front')]
print(f"{a}: supported views {100 * hit(rs) / max(1, len(rs)):.1f}% (n={len(rs)})", ' | '.join(
    f"{v} {100 * hit([x for x in rs if x['view'] == v]) / max(1, len([x for x in rs if x['view'] == v])):.0f}%" for v in ['front', 'side', 'diagonal']))
print('   ', ' | '.join(f"→{b} {100 * hit([x for x in rs if x['b'] == b]) / len([x for x in rs if x['b'] == b]):.0f}%"
                       for b in ['push_up', 'abs', 'back', 'squat', 'bicep_curl', 'deadlift'] if any(x['b'] == b for x in rs)))
