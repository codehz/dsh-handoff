import z from '@deepseek-ai/schemastery'
import { settingsNamespace } from '@deepseek-ai/dsh-settings'
import {
  DEFAULT_MAX_TOKENS,
  DEFAULT_TIMEOUT_MS,
  DEFAULT_TRANSCRIPT_CAP_CHARS,
  MAX_MAX_TOKENS,
  MAX_TIMEOUT_MS,
  MAX_TRANSCRIPT_CAP_CHARS,
  MIN_MAX_TOKENS,
  MIN_TIMEOUT_MS,
  MIN_TRANSCRIPT_CAP_CHARS,
  type HandoffConfig,
  type HandoffSettings,
  type HandoffSettingsView,
} from './settings-shared.js'

export * from './settings-shared.js'

/** Settings namespace owned by this plugin (`handoff:` in settings.yaml). */
export const HANDOFF_SETTINGS_NAMESPACE = settingsNamespace('handoff')

export const HandoffSettingsSchema: z<HandoffSettings> = z.object({
  maxTokens: z.number().default(DEFAULT_MAX_TOKENS),
  transcriptCapChars: z.number().default(DEFAULT_TRANSCRIPT_CAP_CHARS),
  timeoutMs: z.number().default(DEFAULT_TIMEOUT_MS),
})

/** Cordis entry schema — same fields, defaults applied by schemastery. */
export const ConfigSchema = HandoffSettingsSchema as z<HandoffConfig>

/**
 * Validate and normalize a settings/config value.
 * @throws Error when a field is outside the accepted range.
 */
export function normalizeSettings(value: HandoffConfig | HandoffSettings | undefined): HandoffSettings {
  return {
    maxTokens: integerInRange(
      value?.maxTokens ?? DEFAULT_MAX_TOKENS,
      MIN_MAX_TOKENS,
      MAX_MAX_TOKENS,
      'maxTokens',
    ),
    transcriptCapChars: integerInRange(
      value?.transcriptCapChars ?? DEFAULT_TRANSCRIPT_CAP_CHARS,
      MIN_TRANSCRIPT_CAP_CHARS,
      MAX_TRANSCRIPT_CAP_CHARS,
      'transcriptCapChars',
    ),
    timeoutMs: integerInRange(
      value?.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      MIN_TIMEOUT_MS,
      MAX_TIMEOUT_MS,
      'timeoutMs',
    ),
  }
}

export function toSettingsView(settings: HandoffSettings, writable: boolean): HandoffSettingsView {
  return { ...normalizeSettings(settings), writable }
}

function integerInRange(value: number, min: number, max: number, name: string): number {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max}.`)
  }
  return value
}
