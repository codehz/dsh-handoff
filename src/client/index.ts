import type { ClientContext } from '@deepseek-ai/dsh-client-runtime/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {
  IApiClient,
  ModelProviderGroup,
} from '@deepseek-ai/dsh-api-remotes/client'
import { registerHandoffCheckpointCard } from './checkpoint-card.js'
import { registerDirectHandoffAction } from './direct-action.js'
import { en, zh } from './locales.js'
import {
  registerHandoffSettingsCard,
  type HandoffModelOption,
} from './settings-card.js'
import type { HandoffSettings, HandoffSettingsView } from '../settings-shared.js'
import TYPERT_REMOTE from '../remote.js'

export const name = 'handoff-client'
export const inject = ['conversationEvents', 'sessions', 'slots', 'locale', 'remote']

/** Register the in-place handoff checkpoint card, direct-response action, and settings card. */
export async function apply(ctx: ClientContext): Promise<() => Promise<void>> {
  const disposeRemote = await ctx.remote.$mount(TYPERT_REMOTE)
  ctx.effect(() => ctx.locale.register('handoff', { zh, en }), 'handoff: client dictionaries')
  registerDirectHandoffAction(ctx)
  registerHandoffCheckpointCard(ctx)

  ctx.inject(['remote.handoff'], (scope) => {
    const unwrap = async <T>(
      promise: Promise<{ ok: true; value: T } | { ok: false; error: { code: string; message: string } }>,
    ): Promise<T> => {
      const result = await promise
      if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`)
      return result.value
    }
    const load = (): Promise<HandoffSettingsView> => unwrap(scope.remote.handoff.describeSettings())
    const save = (settings: HandoffSettings): Promise<HandoffSettingsView> =>
      unwrap(scope.remote.handoff.updateSettings(settings))

    const loadModels = async (): Promise<readonly HandoffModelOption[]> => {
      const connection = scope.get('connection') as { api: IApiClient } | undefined
      if (connection?.api.llm === undefined) return []
      const { result } = await connection.api.llm.models({})
      if (!result.ok) return []
      return flattenModelOptions(result.value.groups)
    }

    registerHandoffSettingsCard(scope, { load, save, loadModels })
  })

  return disposeRemote
}

function flattenModelOptions(groups: readonly ModelProviderGroup[]): HandoffModelOption[] {
  const options: HandoffModelOption[] = []
  for (const group of groups) {
    for (const model of group.models) {
      options.push({
        provider: group.id,
        providerName: group.name,
        model: model.id,
        modelName: model.name,
      })
    }
  }
  return options
}

export {
  handoffCheckpointDefinition,
  handoffDocument,
  handoffPreview,
  registerHandoffCheckpointCard,
} from './checkpoint-card.js'
export { isDirectHandoffMessage, runDirectHandoff } from './direct-action.js'
export { HandoffSettingsCard, registerHandoffSettingsCard } from './settings-card.js'
export type { HandoffLocaleKey } from './locales.js'
