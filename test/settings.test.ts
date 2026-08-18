import { describe, expect, test } from 'bun:test'
import {
  DEFAULT_MAX_TOKENS,
  DEFAULT_TIMEOUT_MS,
  DEFAULT_TRANSCRIPT_CAP_CHARS,
  normalizeRoute,
  normalizeSettings,
} from '../src/settings.js'
import { createSettingsRuntime } from '../src/settings-runtime.js'
import { registerHandoffSettingsCard } from '../src/client/settings-card.js'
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

  test('normalize accepts a paired model route and rejects half-pairs', () => {
    expect(normalizeSettings({
      provider: ' deepseek-official ',
      model: ' deepseek-chat ',
    })).toEqual({
      maxTokens: DEFAULT_MAX_TOKENS,
      transcriptCapChars: DEFAULT_TRANSCRIPT_CAP_CHARS,
      timeoutMs: DEFAULT_TIMEOUT_MS,
      provider: 'deepseek-official',
      model: 'deepseek-chat',
    })
    expect(normalizeSettings({ provider: '', model: '  ' })).toEqual({
      maxTokens: DEFAULT_MAX_TOKENS,
      transcriptCapChars: DEFAULT_TRANSCRIPT_CAP_CHARS,
      timeoutMs: DEFAULT_TIMEOUT_MS,
    })
    expect(() => normalizeSettings({ provider: 'deepseek-official' })).toThrow(/provider and model/)
    expect(() => normalizeSettings({ model: 'deepseek-chat' })).toThrow(/provider and model/)
    expect(normalizeRoute(undefined, undefined)).toEqual({})
    expect(normalizeRoute('p', 'm')).toEqual({ provider: 'p', model: 'm' })
  })

  test('runtime describe/update without a settings provider stays composition-only', async () => {
    const runtime = createSettingsRuntime({ maxTokens: 4096, provider: 'p', model: 'm' })
    expect(runtime.current()).toMatchObject({ maxTokens: 4096, provider: 'p', model: 'm' })
    expect(runtime.describe()).toEqual({
      maxTokens: 4096,
      transcriptCapChars: DEFAULT_TRANSCRIPT_CAP_CHARS,
      timeoutMs: DEFAULT_TIMEOUT_MS,
      provider: 'p',
      model: 'm',
      writable: false,
    })
    const next = await runtime.update({
      maxTokens: 2048,
      transcriptCapChars: 50_000,
      timeoutMs: 60_000,
      provider: 'other',
      model: 'other-model',
    })
    expect(next.writable).toBe(false)
    expect(runtime.current().maxTokens).toBe(4096)
    expect(runtime.current().provider).toBe('p')
  })

  test('registers the settings card with keyed slot options', () => {
    const registrations: Record<string, unknown>[] = []
    const ctx = {
      slots: {
        inject(_name: string, factory: () => unknown): void { factory() },
        register(options: Record<string, unknown>): unknown {
          registrations.push(options)
          return options
        },
      },
    }
    registerHandoffSettingsCard(ctx as never, {
      load: async () => ({
        maxTokens: DEFAULT_MAX_TOKENS,
        transcriptCapChars: DEFAULT_TRANSCRIPT_CAP_CHARS,
        timeoutMs: DEFAULT_TIMEOUT_MS,
        writable: false,
      }),
      save: async settings => ({ ...settings, writable: false }),
    })
    expect(registrations).toHaveLength(1)
    expect(registrations[0]).toMatchObject({
      name: 'settings.plugin.item',
      key: 'handoff',
    })
    expect(registrations[0]).not.toHaveProperty('id')
    expect(registrations[0]).not.toHaveProperty('order')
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
