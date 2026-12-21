// QA harness (docs/testing): every case records the ACTUAL value it computed and its
// Pass / Fail into docs/testing/results/raw/frontend/<file>.json, then asserts. The report
// (docs/testing/tools/build_report.py) builds its tables only from these files — no result is
// ever typed by hand.
//
//   const t = qaTable(import.meta.url, 'UF-angle', { level: 'unit', title: 'calculateAngle3D() …', objective: '…' })
//   t.case({ name, attr, expected, run: () => value, pass: (value) => boolean, show?: (value) => string })
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const OUT_DIR = path.join(ROOT, 'docs/testing/results/raw/frontend')
const files = new Map()          // test file → tables

export function fmt(v) {
  if (v === undefined) return 'undefined'
  if (v === null) return 'null'
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100)
  if (typeof v === 'string') return v
  if (typeof v === 'boolean') return v ? 'true' : 'false'
  return JSON.stringify(v)
}

export function qaTable(fileUrl, key, meta) {
  const file = path.basename(fileURLToPath(fileUrl)).replace(/\.test\.mjs$/, '')
  if (!files.has(file)) {
    files.set(file, [])
    after(() => {
      fs.mkdirSync(OUT_DIR, { recursive: true })
      fs.writeFileSync(path.join(OUT_DIR, `${file}.json`), JSON.stringify({ file, layer: 'frontend', generated: new Date().toISOString(), tables: files.get(file) }, null, 1))
    })
  }
  const t = { key, layer: 'frontend', ...meta, rows: [] }
  files.get(file).push(t)
  let n = 0
  return {
    case({ name, attr, expected, run, pass, show = fmt }) {
      const no = ++n
      const row = { no, name, attr, expected, actual: null, result: 'Fail' }
      t.rows.push(row)
      test(`[${key}] ${no}. ${name}`, async () => {
        let value, err
        try { value = await run() } catch (e) { err = e }
        row.actual = err ? `Error: ${err.message}` : show(value)
        let ok = false
        if (!err) { try { ok = !!(await pass(value)) } catch { ok = false } }
        row.result = ok ? 'Pass' : 'Fail'
        assert.ok(ok, `${key} #${no} ${name} — expected: ${expected} — actual: ${row.actual}`)
      })
    },
  }
}
