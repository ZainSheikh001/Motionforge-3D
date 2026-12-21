// D-5: the browser applies the backend's 72-byte password limit (UTF-8 bytes, not characters).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { passwordTooLong } from '../src/utils/passwordRules.js'

test('72 bytes is fine, 73 is too long; accents and emoji count as several bytes', () => {
  assert.equal(passwordTooLong('a'.repeat(72)), false)
  assert.equal(passwordTooLong('a'.repeat(73)), true)
  assert.equal(passwordTooLong('é'.repeat(36)), false)   // 72 bytes
  assert.equal(passwordTooLong('é'.repeat(37)), true)    // 74 bytes
  assert.equal(passwordTooLong('😀'.repeat(19)), true)   // 76 bytes
  assert.equal(passwordTooLong(undefined), false)
})
