import type { ClientContext, SessionId } from '@deepseek-ai/dsh-client-runtime/client'
import type {} from '@deepseek-ai/dsh-client-ui-commands/client'
import { registerDirectHandoffAction } from './direct-action.js'
import {
  openHandoffChildIfCurrent,
  type HandoffNavigationSessions,
} from './navigation.js'
import { parseHandoffSessionId } from '../result.js'

export { directHandoffCommand, DIRECT_HANDOFF_PREFIX } from '../direct.js'
export { formatHandoffSuccess, parseHandoffSessionId, HANDOFF_PLUGIN } from '../result.js'
export { isDirectHandoffMessage } from './direct-action.js'

export const inject = ['sessions', 'slots', 'locale'] as const

/**
 * Switch the Web GUI to a newly created handoff child after `/handoff` succeeds.
 * @param ctx - browser context with the session runtime.
 */
export function apply(ctx: ClientContext): void {
  registerDirectHandoffAction(ctx)
  ctx.on('command/executed', (sessionId, name, result) => {
    if (name !== 'handoff' || result.kind !== 'success') return
    const childId = parseHandoffSessionId(result.text)
    if (childId === undefined) return
    const sessions = ctx.sessions as unknown as HandoffNavigationSessions
    openHandoffChildIfCurrent(sessions, sessionId, childId as SessionId)
  })
}
