import { randomUUID } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import type { Agent, CreateAgentOptions } from '@deepseek-ai/dsh-agent'
import { resolveSessionPreset } from '@deepseek-ai/dsh-agent-presets'
import { boundContextSummary, createUserMessage } from '@deepseek-ai/dsh-llm'
import {
  Session,
  SessionId,
  type SessionEvent,
  type SessionHeader,
} from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-permission-presets'
import type {} from '@deepseek-ai/dsh-session-title'
import type { Workspace } from '@deepseek-ai/dsh-workspace'
import { HANDOFF_PLUGIN } from './result.js'
import { wrapHandoffContext } from './prompt.js'

export interface CreatedHandoffSession {
  readonly sessionId: SessionId
  readonly attachWarning?: string
}

/**
 * Create a child session seeded with the handoff document and attach it to the
 * source workspace when one exists.
 * @param ctx - host context with `agents` and optional preset/workspace services.
 * @param source - idle source agent being handed off.
 * @param document - generated handoff markdown.
 * @param signal - creation-time cancellation.
 */
export async function createHandoffChild(
  ctx: Context,
  source: Agent,
  document: string,
  signal: AbortSignal,
): Promise<CreatedHandoffSession> {
  const sessionId = SessionId(`session-${randomUUID()}`)
  const message = createUserMessage({
    content: [{ type: 'text', text: wrapHandoffContext(document) }],
    source: {
      kind: 'plugin',
      plugin: HANDOFF_PLUGIN,
      form: 'notice',
      summary: boundContextSummary('Handoff from previous session'),
    },
  })
  const draft = Session.create(SessionId(`handoff-seed-${sessionId}`))
  const seeded = draft.append('user/message', message, { surfaceOp: 'append' })
  const seed: SessionEvent[] = [{
    type: 'user/message',
    seq: 0,
    time: seeded.time,
    data: seeded.data,
    surfaceOp: 'append',
  }]

  const presetId = resolveSessionPreset(source.session)
  const sourceCwd = source.session.header.cwd
  const meta: NonNullable<CreateAgentOptions['meta']> = {
    parentSession: source.id,
    seedLength: 1,
    ...sourceCwd === undefined ? {} : { cwd: sourceCwd },
    ...presetId === undefined ? {} : { agentPreset: presetId },
  }

  const presets = ctx.get('agentPresets')
  const setup = presets === undefined
    ? undefined
    : async (agentCtx: Context): Promise<void> => {
      await presets.mount(agentCtx, presetId)
    }

  const handle = await ctx.agents.create({
    sessionId,
    seed,
    meta,
    ...source.options.provider === undefined && source.options.model === undefined
      ? {}
      : { agentOptions: { ...source.options } },
    signal,
    ...setup === undefined ? {} : { setup },
  })

  // A seeded session is initialized from the deployment's low-level sandbox
  // fallback rather than the user's default permission preset. Handoff seeds a
  // context message but should otherwise behave like a newly created DSH
  // session, so explicitly apply that user default after publication.
  const permissionPresets = ctx.get('permissionPresets')
  if (permissionPresets !== undefined) {
    permissionPresets.set(handle.agent.session, permissionPresets.defaultPreset)
  }

  const title = childTitle(source.session)
  try {
    handle.agent.session.append('session/title', {
      title,
      messageSeqs: [],
      source: { kind: 'user' },
    })
  } catch {
    // Title is cosmetic; the handoff document is already seeded.
  }

  const attachWarning = await attachWorkspace(ctx, source, sessionId)
  return attachWarning === undefined ? { sessionId } : { sessionId, attachWarning }
}

function childTitle(session: { readonly events: readonly SessionEvent[]; readonly header: SessionHeader }): string {
  for (let index = session.events.length - 1; index >= 0; index -= 1) {
    const event = session.events[index]
    if (event?.type === 'session/title' && event.data.title.trim().length > 0) {
      return `Handoff · ${event.data.title}`
    }
  }
  return 'Handoff'
}

async function attachWorkspace(
  ctx: Context,
  source: Agent,
  childId: SessionId,
): Promise<string | undefined> {
  const registry = ctx.get('workspaceRegistry')
  if (registry === undefined) return undefined
  const workspace = registry.list().find((item: Workspace) => item.sessionIds.includes(source.id))
  if (workspace === undefined) return undefined
  try {
    await workspace.attachSession(childId)
    return undefined
  } catch (error: unknown) {
    const detail = error instanceof Error ? error.message : String(error)
    return `session "${childId}" was created but could not attach to workspace "${workspace.id}": ${detail}`
  }
}
