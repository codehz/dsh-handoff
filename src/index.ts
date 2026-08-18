/**
 * Host plugin: register `/handoff` and replace the current session surface with
 * one handoff checkpoint.
 * @module dsh-handoff
 */
import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { CommandInvocation, CommandResult } from '@deepseek-ai/dsh-commands'
import {
  applyHandoffCheckpoint,
  HandoffSurfaceChangedError,
  snapshotHandoffSurface,
} from './checkpoint.js'
import { parseHandoffRequest } from './direct.js'
import { generateHandoffDocument } from './generate.js'
import {
  appendHandoffNotices,
  HandoffPendingChangedError,
  inspectPending,
  pendingSnapshotEquals,
  removeAbsorbedNotices,
} from './notices.js'
import { formatHandoffSuccess } from './result.js'
import { HandoffSettingsService } from './service.js'
import {
  ConfigSchema,
  type HandoffConfig,
  type HandoffSettings,
} from './settings.js'

export { applyHandoffCheckpoint, HandoffSurfaceChangedError, snapshotHandoffSurface } from './checkpoint.js'
export { directHandoffCommand, DIRECT_HANDOFF_PREFIX, parseHandoffRequest } from './direct.js'
export { formatHandoffSuccess, HANDOFF_PLUGIN, HANDOFF_SUCCESS_TEXT } from './result.js'
export { buildHandoffPrompt, renderHandoffInstruction, wrapHandoffContext } from './prompt.js'
export { renderHandoffDocument } from './render.js'
export {
  HANDOFF_OUTPUT_SCHEMA,
  parseHandoffStructuredOutput,
  type HandoffDecision,
  type HandoffProgress,
  type HandoffStructuredOutput,
} from './schema.js'
export { buildHandoffTranscript, type HandoffTranscript } from './transcript.js'
export {
  appendHandoffNotices,
  HandoffPendingChangedError,
  inspectPending,
  pendingSnapshotEquals,
  removeAbsorbedNotices,
  type HandoffNotice,
  type HandoffPendingInspection,
  type HandoffPendingSnapshot,
} from './notices.js'
export {
  ConfigSchema,
  DEFAULT_MAX_TOKENS,
  DEFAULT_TIMEOUT_MS,
  DEFAULT_TRANSCRIPT_CAP_CHARS,
  HANDOFF_SETTINGS_NAMESPACE,
  HandoffSettingsSchema,
  normalizeRoute,
  normalizeSettings,
  type HandoffConfig,
  type HandoffSettings,
  type HandoffSettingsView,
} from './settings.js'
export { createSettingsRuntime } from './settings-runtime.js'
export { HandoffSettingsService } from './service.js'

export const name = 'handoff'
export const inject = ['commands', 'subagents']

/** @deprecated Prefer {@link HandoffConfig}; kept for cordis Config discovery. */
export type Config = HandoffConfig

/** Cordis plugin config schema (composition entry + settings base). */
export const Config = ConfigSchema

/** Register `/handoff` and the settings remote for every composed host. */
export function apply(ctx: Context, config: HandoffConfig = {}): void {
  const settings = new HandoffSettingsService(ctx, config)
  const active = new Map<string, Promise<CommandResult>>()

  const handler = (invocation: CommandInvocation): Promise<CommandResult> => {
    const key = String(invocation.agent.id)
    const existing = active.get(key)
    if (existing !== undefined) {
      return Promise.resolve({
        kind: 'error',
        text: 'Handoff is already running for this session.',
      })
    }
    const operation = executeHandoff(ctx, invocation, settings.current())
    active.set(key, operation)
    const retire = (): void => { active.delete(key) }
    void operation.then(retire, retire)
    return operation
  }

  ctx.effect(function* () {
    yield async () => { await Promise.allSettled(active.values()) }
    yield ctx.commands.register({
      name: 'handoff',
      description: 'Replace this session context with a handoff checkpoint',
      input: { hint: '[focus instructions]' },
      handler,
    })
  }, 'handoff command lifecycle')
}

async function executeHandoff(
  ctx: Context,
  invocation: CommandInvocation,
  config: HandoffSettings,
): Promise<CommandResult> {
  const gate = admissionError(invocation.agent, invocation.signal)
  if (gate !== undefined) return gate

  const request = parseHandoffRequest(invocation.rawInput)
  if (request.kind === 'invalid-direct') {
    return { kind: 'error', text: 'Direct handoff request is invalid.' }
  }

  try {
    const checkpointSeq = await invocation.agent.runMaintenance(async (agentSignal) => {
      const signal = AbortSignal.any([invocation.signal, agentSignal])
      signal.throwIfAborted()
      const surface = snapshotHandoffSurface(invocation.agent.session)
      const pending = inspectPending(invocation.agent)
      if (pending.blockingMessages.length > 0) {
        throw new HandoffPendingChangedError('The pending input changed while the handoff was being prepared')
      }

      const document = request.kind === 'direct'
        ? appendHandoffNotices(
            directHandoffDocument(invocation.agent, request.messageId),
            pending.notices,
          )
        : await generateHandoffDocument(
            ctx,
            invocation.agent,
            request.focus,
            config,
            signal,
            pending.notices,
          )
      signal.throwIfAborted()
      const latestPending = inspectPending(invocation.agent)
      if (latestPending.blockingMessages.length > 0
        || !pendingSnapshotEquals(pending, latestPending)) {
        throw new HandoffPendingChangedError('The pending input changed while the handoff was being prepared')
      }
      const checkpointSeq = applyHandoffCheckpoint(invocation.agent.session, surface, document)
      removeAbsorbedNotices(invocation.agent, pending.notices)
      return checkpointSeq
    })
    return {
      kind: 'success',
      text: formatHandoffSuccess(),
      sourceEventSeq: checkpointSeq,
    }
  } catch (error: unknown) {
    if (invocation.signal.aborted) return { kind: 'error', text: 'Handoff cancelled.' }
    if (error instanceof HandoffSurfaceChangedError) {
      return {
        kind: 'error',
        text: 'The conversation changed while the handoff was being prepared. Nothing was replaced.',
      }
    }
    if (error instanceof HandoffPendingChangedError) {
      return {
        kind: 'error',
        text: 'The pending input changed while the handoff was being prepared. Nothing was replaced.',
      }
    }
    const message = error instanceof Error ? error.message : String(error)
    if (message === 'Handoff cancelled' || /abort/i.test(message)) {
      return { kind: 'error', text: 'Handoff cancelled.' }
    }
    return { kind: 'error', text: `Handoff failed: ${message}` }
  }
}

function admissionError(agent: Agent, signal: AbortSignal): CommandResult | undefined {
  if (signal.aborted) return { kind: 'error', text: 'Handoff cancelled.' }
  if (agent.status !== 'idle') {
    return { kind: 'error', text: 'Handoff is unavailable because the agent is running.' }
  }
  const pending = inspectPending(agent)
  if (pending.blockingMessages.length > 0) {
    return {
      kind: 'error',
      text: 'Handoff is unavailable because the agent has pending input.',
    }
  }
  if (agent.session.surface.nodes.length === 0) {
    return { kind: 'error', text: 'Nothing to hand off (no messages yet)' }
  }
  return undefined
}

function directHandoffDocument(agent: Agent, requestedMessageId: string): string {
  let found: (typeof agent.session.events)[number] | undefined
  for (const event of agent.session.events) {
    if (event?.type !== 'assistant/message') continue
    if (String(event.data.message.id) === requestedMessageId) found = event
  }
  if (found?.type !== 'assistant/message') {
    throw new Error('No model message is available for direct handoff')
  }

  const turn = found.data.turn
  let lastInTurn = found
  for (const event of agent.session.events) {
    if (event?.type === 'assistant/message' && event.data.turn === turn) lastInTurn = event
  }
  if (lastInTurn !== found) {
    throw new Error('The selected response is not the last model message of its turn')
  }

  const document = found.data.message.content
    .filter((block): block is Extract<typeof block, { type: 'text' }> => block.type === 'text')
    .map(block => block.text)
    .join('\n')
  if (document.trim().length === 0) {
    throw new Error('The selected model message has no text to hand off')
  }
  return document
}
