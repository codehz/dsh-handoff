import { describe, expect, test } from 'bun:test'
import {
  DEFAULT_MAX_TOKENS,
  DEFAULT_TIMEOUT_MS,
  DEFAULT_TRANSCRIPT_CAP_CHARS,
  normalizeSettings,
} from '../src/settings.js'
import { createSettingsRuntime } from '../src/settings-runtime.js'
import { TYPERT } from '../src/typert.js'
import { handoffDescriptors } from '../src/typert-descriptors.js'

describe('handoff settings', () => {
  test('normalize fills defaults and rejects out-of-range values', () => {
    expect(normalizeSettings(undefined)).toEqual({
      maxTokens: DEFAULT_MAX_TOKENS,
      transcriptCapChars: DEFAULT_TRANSCRIPT_CAP_CHARS,
      timeoutMs: DEFAULT_TIMEOUT_MS,
    })
    expect(normalizeSettings({ maxTokens: 4096 })).toMatchObject({ maxTokens: 4096 })
    expect(() => normalizeSettings({ maxTokens: 1 })).toThrow(/maxTokens/)
    expect(() => normalizeSettings({ timeoutMs: 100 })).toThrow(/timeoutMs/)
    expect(() => normalizeSettings({ transcriptCapChars: 10 })).toThrow(/transcriptCapChars/)
  })

  test('runtime describe/update without a settings provider stays composition-only', async () => {
    const runtime = createSettingsRuntime({ maxTokens: 4096 })
    expect(runtime.current().maxTokens).toBe(4096)
    expect(runtime.describe()).toEqual({
      maxTokens: 4096,
      transcriptCapChars: DEFAULT_TRANSCRIPT_CAP_CHARS,
      timeoutMs: DEFAULT_TIMEOUT_MS,
      writable: false,
    })
    const next = await runtime.update({
      maxTokens: 2048,
      transcriptCapChars: 50_000,
      timeoutMs: 60_000,
    })
    expect(next.writable).toBe(false)
    expect(runtime.current().maxTokens).toBe(4096)
  })

  test('typert contribution exposes settings endpoints', () => {
    expect(TYPERT.package).toBe('dsh-handoff')
    expect(TYPERT.face).toBe('host')
    expect(handoffDescriptors.map(entry => entry.method)).toEqual([
      'describeSettings',
      'updateSettings',
    ])
  })
})
