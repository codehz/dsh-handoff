import type { SessionId } from '@deepseek-ai/dsh-client-runtime/client'
import type { CommandResult } from '@deepseek-ai/dsh-commands'
import { parseHandoffSessionId } from '../result.js'

export { formatHandoffSuccess, parseHandoffSessionId, HANDOFF_PLUGIN } from '../result.js'

export const inject = ['sessions'] as const

/** Minimal browser face used by this plugin (avoids host SessionStore merge). */
interface HandoffBrowserContext {
  on(
    name: 'command/executed',
    listener: (sessionId: SessionId, commandName: string, result: CommandResult) => void,
  ): () => void
  sessions: { open(id: SessionId): void }
}

/**
 * Switch the Web GUI to a newly created handoff child after `/handoff` succeeds.
 * @param ctx - browser context with the session runtime.
 */
export function apply(ctx: HandoffBrowserContext): void {
  ctx.on('command/executed', (_sessionId, name, result) => {
    if (name !== 'handoff' || result.kind !== 'success') return
    const childId = parseHandoffSessionId(result.text)
    if (childId === undefined) return
    ctx.sessions.open(childId as SessionId)
  })
}
