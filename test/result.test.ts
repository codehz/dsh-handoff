import { describe, expect, test } from 'bun:test'
import { formatHandoffSuccess, HANDOFF_PLUGIN, HANDOFF_SUCCESS_TEXT } from '../src/result.js'

describe('handoff result protocol', () => {
  test('reports an in-place success without a child session id', () => {
    expect(formatHandoffSuccess()).toBe(HANDOFF_SUCCESS_TEXT)
    expect(HANDOFF_SUCCESS_TEXT).toBe('Handoff applied to the current session.')
    expect(HANDOFF_PLUGIN).toBe('handoff')
  })
})
