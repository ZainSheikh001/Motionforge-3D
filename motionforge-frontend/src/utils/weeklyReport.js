/**
 * The deep weekly report (2026-12-09) — pure view helpers. The backend decides everything (app/coach/report.py);
 * this only turns the saved report into text and colours. Tests: tests/weeklyReport.test.mjs
 *
 * Colours: green (lime) = done / on target · amber = missed / partly / over · grey = rest / not logged.
 */

export const VERDICT_TONE = { on_track: 'good', close: 'near', behind: 'warn', ahead: 'warn', not_enough: 'muted' }

/** A day's workout line: "Done · 108 / 108 reps", "Missed · 0 / 72 reps", "Rest day", "Extra workout · Squat 12 reps". */
export function workoutLine(day) {
  if (!day) return ''
  if (day.kind === 'before_account') return 'Before your account'
  if (day.kind === 'rest') return day.extra ? `Extra workout · ${day.extra_text}` : 'Rest day'
  if (day.status === 'paused') return 'Paused'
  const reps = `${day.done_reps} / ${day.planned_reps} reps`
  const head = { done: 'Done', partial: 'Partly done', missed: 'Missed' }[day.status] ?? ''
  return `${head} · ${reps}`
}

/** Tone of a day's workout: good | warn | muted. */
export function workoutTone(day) {
  if (!day || day.kind !== 'training') return day?.extra ? 'good' : 'muted'
  return day.status === 'done' ? 'good' : day.status === 'paused' ? 'muted' : 'warn'
}

/** "3 sets × 12 · Bicep Curl, Shoulder Press, Push-up" (the plan that day; paused exercises marked). */
export function planLine(day) {
  if (!day?.plan?.length) return ''
  const groups = new Map()
  for (const r of day.plan) {
    const k = r.status === 'paused' ? 'paused' : `${r.sets} sets × ${r.reps}`
    groups.set(k, [...(groups.get(k) ?? []), r.name])
  }
  return [...groups].map(([k, n]) => (k === 'paused' ? `${n.join(', ')} paused` : `${k} · ${n.join(', ')}`)).join(' · ')
}

/** Food: "1,823 / 1,824 kcal" + tone; "Not logged" grey; null when the user has no targets. */
export function foodLine(day) {
  if (!day || day.food == null) return null
  if (day.food === 'not_logged') return { text: 'Not logged', tone: 'muted' }
  const n = (v) => Number(v).toLocaleString('en-US')
  return { text: `${n(day.eaten)} / ${n(day.target)} kcal`, tone: day.food === 'on' ? 'good' : 'warn',
    label: { on: 'On target', over: 'Over', under: 'Under' }[day.food] }
}

/** Burn: "42 / 39 kcal" (rest day planned 0). */
export function burnLine(day) {
  if (!day || day.kind === 'before_account') return ''
  return `${day.burned} / ${day.planned_burn} kcal`
}

export const weightText = (kg) => (kg == null ? '–' : `${Number(kg).toFixed(1)} kg`)

/** "Mon 30 Nov – Sun 6 Dec" */
export function weekRange(week) {
  if (!week?.start || !week?.end) return ''
  const f = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
  return `${f(week.start)} – ${f(week.end)}`
}

/** The history picker: one row per month, 4 week slots (done | latest | upcoming) + the month report.
 *  index = GET /coach/weekly-reports. */
export function historyRows(index) {
  const weeks = index?.weeks ?? []
  return (index?.months ?? []).map((m) => ({
    n: m.n,
    complete: m.complete,
    label: `Month ${m.n}`,
    weeks: [1, 2, 3, 4].map((k) => {
      const w = weeks.find((x) => x.month === m.n && x.week === k)
      return w ? { k, start: w.start, n: w.n, latest: w.n === index.latest, verdict: w.verdict, label: `Week ${k}` }
        : { k, start: null, upcoming: true, label: `Week ${k}` }
    }),
    monthLabel: m.complete ? `Month ${m.n} report` : `Month ${m.n} so far`,
  }))
}

/** After Accept: one line for one or two parts (far behind: sets AND calories). */
export function acceptedText(s) {
  const cs = s?.changes?.length ? s.changes : s?.change ? [s.change] : []
  const kcal = cs.find((c) => c.field === 'kcal')
  const sets = cs.find((c) => c.field === 'sets')
  const k = kcal ? `your calorie target is now ${kcal.to_value.toLocaleString('en-US')} kcal` : null
  if (sets && k) return `Accepted: your plan is updated from today (${sets.to_value} sets) and ${k}.`
  if (k) return `Accepted: ${k}.`
  return 'Accepted: your plan is updated from today. Check My Plan.'
}

/** What a past week's coach card says instead of buttons. */
export function pastAnswerText(r) {
  if (!r?.past) return null
  const d = r.decision
  if (d === 'accepted') return 'You accepted this suggestion.'
  if (d === 'kept') return 'You kept your plan that week.'
  if (d === 'got_it') return 'You read this suggestion.'
  return r.rebuilt ? 'Not answered: this report was rebuilt from your saved data (you didn’t open it that week).'
    : 'Not answered: that week has passed.'
}

/** The monthly report's tiles: [{ key, label, value, sub }]. */
export function monthTiles(m) {
  const t = m?.totals ?? {}
  const tiles = [
    { key: 'adherence', label: 'Plan adherence', value: t.adherence == null ? '–' : `${t.adherence}%`, sub: `${t.done_reps ?? 0} / ${t.planned_reps ?? 0} planned reps` },
    { key: 'days', label: 'Training days done', value: `${t.days_done ?? 0} / ${t.days_planned ?? 0}`, sub: 'a day counts from 50% of its reps' },
  ]
  if (m?.nutrition && t.targets_on) {
    tiles.push({ key: 'food', label: 'Calorie days on target', value: t.food_logged ? `${t.food_on} / ${t.food_logged}` : '–', sub: t.food_logged ? 'of the days you logged' : 'No meals logged' })
  }
  if (t.start_kg != null && t.end_kg != null) {
    const d = Number(t.delta_kg)
    tiles.push({ key: 'weight', label: 'Average weight', value: `${Number(t.start_kg).toFixed(1)} → ${Number(t.end_kg).toFixed(1)} kg`,
      sub: `${d > 0 ? '+' : d < 0 ? '−' : '±'}${Math.abs(d).toFixed(2)} kg · ${t.rate_pct > 0 ? '+' : t.rate_pct < 0 ? '−' : ''}${Math.abs(t.rate_pct).toFixed(2)}% a week` })
  } else if (m?.nutrition) {
    tiles.push({ key: 'weight', label: 'Average weight', value: '–', sub: `${t.weigh_ins ?? 0} weigh-ins this month` })
  }
  if (t.stats) tiles.push({ key: 'stats', label: t.stats.label, value: `${t.stats.prev} → ${t.stats.this}`, sub: `${t.stats.total_pct > 0 ? '+' : ''}${t.stats.total_pct}% in ${t.stats.weeks} weeks` })
  return tiles
}

/** A month row's answer: "Accepted" | "Kept" | "Read" | "Not answered". */
export const answerLabel = (d) => ({ accepted: 'Accepted', kept: 'Kept', got_it: 'Read' })[d] ?? 'Not answered'

/** The four summary tiles: [{ key, label, value, sub }]. */
export function summaryTiles(r) {
  const t = r?.totals ?? {}
  const tiles = []
  if (r?.nutrition && t.targets_on) {
    tiles.push({ key: 'food', label: 'Calorie days on target', value: t.food_logged ? `${t.food_on} / ${t.food_logged}` : '–',
      sub: t.food_logged ? 'of the days you logged' : 'No meals logged' })
  }
  tiles.push({ key: 'burn', label: 'Burned vs planned', value: t.burn == null ? '–' : `${t.burn}%`, sub: `${t.burned ?? 0} / ${t.planned_burn ?? 0} kcal` })
  tiles.push({ key: 'adherence', label: 'Plan adherence', value: t.adherence == null ? '–' : `${t.adherence}%`,
    sub: `${t.done_reps ?? 0} / ${t.planned_reps ?? 0} planned reps` })
  if (r?.nutrition || t.weigh_ins) {
    const d = t.delta_kg
    tiles.push({ key: 'weight', label: 'Average weight', value: t.avg_kg == null ? '–' : `${Number(t.avg_kg).toFixed(1)} kg`,
      sub: `${t.weigh_ins ?? 0} weigh-in${t.weigh_ins === 1 ? '' : 's'}` + (d == null ? '' : ` · ${d > 0 ? '+' : d < 0 ? '−' : '±'}${Math.abs(d).toFixed(Math.abs(d) < 0.1 ? 2 : 1)} kg vs last week`) })
  } else if (t.stats) {
    tiles.push({ key: 'stats', label: t.stats.label, value: String(t.stats.this), sub: `${t.stats.prev} last week (${t.stats.pct > 0 ? '+' : ''}${t.stats.pct}%)` })
  } else {
    tiles.push({ key: 'days', label: 'Workout days', value: `${t.trained_picked ?? 0} / ${t.picked ?? 0}`, sub: 'picked days trained' })
  }
  return tiles.slice(0, 4)
}

/** Tip keys the backend may add (the existing "two checks"), and the health check line. */
export const TIP_TEXT = {
  activity_level: 'Is your activity level still right? Check it in your targets.',
  log_everything: 'Log every meal and snack for a week, drinks included.',
}
export const tipText = (t) => TIP_TEXT[t] ?? t
