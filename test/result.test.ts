import { describe, expect, test } from 'bun:test'
import { formatHandoffSuccess, parseHandoffSessionId } from '../src/result.js'

describe('handoff success text', () => {
  test('round-trips a session id', () => {
    const text = formatHandoffSuccess('session-abc')
    expect(parseHandoffSessionId(text)).toBe('session-abc')
  })

  test('rejects missing, empty, and unrelated text', () => {
    expect(parseHandoffSessionId(undefined)).toBeUndefined()
    expect(parseHandoffSessionId('')).toBeUndefined()
    expect(parseHandoffSessionId('Handoff cancelled.')).toBeUndefined()
    expect(parseHandoffSessionId('Handoff started in session ')).toBeUndefined()
  })

  test('reads the id when a workspace warning follows', () => {
    expect(parseHandoffSessionId(`${formatHandoffSuccess('session-abc')}. attach failed`))
      .toBe('session-abc')
  })
})
