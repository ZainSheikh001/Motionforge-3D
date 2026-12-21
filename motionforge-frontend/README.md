# React + Vite

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the ESLint configuration

If you are developing a production application, we recommend using TypeScript with type-aware lint rules enabled. Check out the [TS template](https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts) for information on how to integrate TypeScript and [`typescript-eslint`](https://typescript-eslint.io) in your project.

## Known issues

- **Rejected shallow reps keep high rep accuracy (validator).** A rep rejected as
  `partial_range` loses at most `MOVEMENT.RANGE_PENALTY` (30) points and the penalty grows only
  linearly with the missing range, so a shallow squat still scores about 92 in
  `utils/movementValidator.js` (`finishRep`). The session score guards against it for now: in
  `utils/sessionScoring.js` a rep that wasn't counted scores at most
  `SESSION_SCORING.REJECTED_REP_MAX` (50), and a different-movement rep scores 0. The proper fix
  is a per-rep range penalty that scales with the shortfall. It's a separate task: it changes live
  rep accuracy, so it needs the scenario harness and `ml-pipeline/fitness7/cue_probe.mjs`
  re-run. Marked `TODO(range-penalty)` in the validator.

## Known limitations

- **A hand raised to the face reads like a curl rep.** It bends the elbow from the arms-down
  start pose and moves the upper arm about 34°. Real curls move it up to 40° (good form, p99)
  and 52° (bad form, p99), so from the joint angles alone it can't be told apart. The curl's
  rep-attempt gate (`attemptGate` in `utils/movementSpecs.js`) only blocks larger arm movements,
  such as reaching or raising the arm (> 60°). Tightening it would drop real bad-form curls.
  Effect: brushing hair or adjusting the phone with curl selected can count as one curl attempt.
  Wrong-exercise detection is not affected (one such motion is never treated as a set).
