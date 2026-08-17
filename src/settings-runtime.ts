import type { SettingsScope } from '@deepseek-ai/dsh-settings'
import {
  HANDOFF_SETTINGS_NAMESPACE,
  HandoffSettingsSchema,
  normalizeSettings,
  toSettingsView,
  type HandoffConfig,
  type HandoffSettings,
  type HandoffSettingsView,
} from './settings.js'

export interface SettingsRuntime {
  /** Resolved settings currently driving generation. */
  current(): HandoffSettings
  describe(): HandoffSettingsView
  update(next: HandoffSettings): Promise<HandoffSettingsView>
  attach(
    register: (
      ns: typeof HANDOFF_SETTINGS_NAMESPACE,
      schema: typeof HandoffSettingsSchema,
      options: { base: HandoffSettings; validate: (value: HandoffSettings) => void },
    ) => SettingsScope<HandoffSettings>,
  ): () => void
}

/** Own the composition entry and optional settings-file layer for handoff. */
export function createSettingsRuntime(config: HandoffConfig = {}): SettingsRuntime {
  const entry = normalizeSettings(config)
  let read = (): HandoffSettings => entry
  let persist: ((next: HandoffSettings) => Promise<void>) | undefined
  return {
    current: () => normalizeSettings(read()),
    describe: () => toSettingsView(read(), persist !== undefined),
    async update(next) {
      const value = normalizeSettings(next)
      if (persist === undefined) return toSettingsView(read(), false)
      await persist(value)
      return toSettingsView(read(), true)
    },
    attach(register) {
      const settings = register(HANDOFF_SETTINGS_NAMESPACE, HandoffSettingsSchema, {
        base: entry,
        validate: (value) => {
          normalizeSettings(value)
        },
      })
      read = () => normalizeSettings(settings.get())
      persist = async (next) => {
        await settings.replace(next)
      }
      return () => {
        read = () => entry
        persist = undefined
      }
    },
  }
}
