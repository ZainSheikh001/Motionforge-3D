import { test } from 'node:test'
import assert from 'node:assert/strict'
import { apiErrorMessage } from '../src/utils/apiError.js'

const err = (detail) => ({ response: { data: { detail } } })

test('string detail is shown as is', () => {
  assert.equal(apiErrorMessage(err('Invalid email or password'), 'x'), 'Invalid email or password')
})

test('422 validation list → its first message (never the raw objects)', () => {
  const d = [{ type: 'value_error', loc: ['body', 'email'], msg: 'Value error, value is not a valid email address', input: 'x', ctx: {} }]
  assert.equal(apiErrorMessage(err(d), 'fallback'), 'value is not a valid email address')
})

test('no detail / network error → fallback', () => {
  assert.equal(apiErrorMessage({}, 'Registration failed.'), 'Registration failed.')
  assert.equal(apiErrorMessage(err([]), 'F'), 'F')
  assert.equal(apiErrorMessage(err({ foo: 1 }), 'F'), 'F')
})
