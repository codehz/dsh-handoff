import type { ClientContext } from '@deepseek-ai/dsh-client-runtime/client'
import { registerHandoffCheckpointCard } from './checkpoint-card.js'
import { registerDirectHandoffAction } from './direct-action.js'

export const name = 'handoff-client'
export const inject = ['conversationEvents', 'sessions', 'slots', 'locale']

/** Register the in-place handoff checkpoint card and direct-response action. */
export function apply(ctx: ClientContext): void {
  registerDirectHandoffAction(ctx)
  registerHandoffCheckpointCard(ctx)
}

export {
  handoffCheckpointDefinition,
  handoffDocument,
  handoffPreview,
  registerHandoffCheckpointCard,
} from './checkpoint-card.js'
export { isDirectHandoffMessage, runDirectHandoff } from './direct-action.js'
