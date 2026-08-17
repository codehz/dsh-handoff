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
  provider: z.string(),
  model: z.string(),
})

/** Cordis entry schema — same fields, defaults applied by schemastery. */
export const ConfigSchema = HandoffSettingsSchema as z<HandoffConfig>

/**
 * Validate and normalize a settings/config value.
 * @throws Error when a field is outside the accepted range or the route pair is incomplete.
 */
export function normalizeSettings(value: HandoffConfig | HandoffSettings | undefined): HandoffSettings {
  const route = normalizeRoute(value?.provider, value?.model)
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
    ...route,
  }
}

export function toSettingsView(settings: HandoffSettings, writable: boolean): HandoffSettingsView {
  return { ...normalizeSettings(settings), writable }
}

/**
 * Normalize an optional provider/model pair.
 * Empty strings are treated as absent; both must be present or both absent.
 */
export function normalizeRoute(
  provider: string | undefined,
  model: string | undefined,
): Pick<HandoffSettings, 'provider' | 'model'> {
  const nextProvider = emptyToUndefined(provider)
  const nextModel = emptyToUndefined(model)
  if ((nextProvider === undefined) !== (nextModel === undefined)) {
    throw new Error('provider and model must be supplied together (or both left empty to use the session model).')
  }
  if (nextProvider !== undefined && nextModel !== undefined) {
    return { provider: nextProvider, model: nextModel }
  }
  return {}
}

function emptyToUndefined(value: string | undefined): string | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'string') {
    throw new Error('provider and model overrides must be strings.')
  }
  const trimmed = value.trim()
  return trimmed.length === 0 ? undefined : trimmed
}

function integerInRange(value: number, min: number, max: number, name: string): number {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max}.`)
  }
  return value
}
