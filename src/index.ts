/**
 * Host plugin: register `/handoff` and create a child session with generated context.
 * @module dsh-handoff
 */
import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { CommandInvocation, CommandResult } from '@deepseek-ai/dsh-commands'
import z from '@deepseek-ai/schemastery'
import { createHandoffChild } from './child-session.js'
import { parseHandoffRequest } from './direct.js'
import { generateHandoffDocument } from './generate.js'
import { formatHandoffSuccess } from './result.js'

export { directHandoffCommand, DIRECT_HANDOFF_PREFIX, parseHandoffRequest } from './direct.js'
export { formatHandoffSuccess, parseHandoffSessionId, HANDOFF_PLUGIN, HANDOFF_SUCCESS_PREFIX } from './result.js'
export { renderHandoffInstruction, wrapHandoffContext } from './prompt.js'

export const name = 'handoff'
export const inject = ['commands', 'agents', 'llm']

export interface Config {
  /** Generation cap for the oneshot handoff request. */
  maxTokens?: number
}

export const Config: z<Config> = z.object({
  maxTokens: z.number().default(8192),
})

interface ResolvedConfig {
  readonly maxTokens: number
}

/**
 * Register `/handoff` for every composed human-command adapter.
 * @param ctx - host context with commands, agents, and llm.
 * @param config - optional generation limits.
 */
export function apply(ctx: Context, config: Config): void {
  const resolved: ResolvedConfig = { maxTokens: config.maxTokens ?? 8192 }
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
    const operation = executeHandoff(ctx, invocation, resolved)
    active.set(key, operation)
    const retire = (): void => { active.delete(key) }
    void operation.then(retire, retire)
    return operation
  }

  ctx.effect(function* () {
    yield async () => { await Promise.allSettled(active.values()) }
    yield ctx.commands.register({
      name: 'handoff',
      description: 'Hand off session context to a new session',
      input: { hint: '[focus instructions]' },
      handler,
    })
  }, 'handoff command lifecycle')
}

async function executeHandoff(
  ctx: Context,
  invocation: CommandInvocation,
  config: ResolvedConfig,
): Promise<CommandResult> {
  const gate = admissionError(invocation.agent, invocation.signal)
  if (gate !== undefined) return gate

  const request = parseHandoffRequest(invocation.rawInput)
  if (request.kind === 'invalid-direct') {
    return { kind: 'error', text: 'Direct handoff request is invalid.' }
  }

  try {
    const document = request.kind === 'direct'
      ? directHandoffDocument(invocation.agent, request.messageId)
      : await generateHandoffDocument(
          ctx,
          invocation.agent,
          request.focus,
          config,
          invocation.signal,
        )
    if (invocation.signal.aborted) return { kind: 'error', text: 'Handoff cancelled.' }
    const created = await createHandoffChild(ctx, invocation.agent, document, invocation.signal)
    const text = created.attachWarning === undefined
      ? formatHandoffSuccess(created.sessionId)
      : `${formatHandoffSuccess(created.sessionId)}. ${created.attachWarning}`
    return { kind: 'success', text }
  } catch (error: unknown) {
    if (invocation.signal.aborted) return { kind: 'error', text: 'Handoff cancelled.' }
    const message = error instanceof Error ? error.message : String(error)
    if (message === 'Handoff cancelled' || /abort/i.test(message)) {
      return { kind: 'error', text: 'Handoff cancelled.' }
    }
    return { kind: 'error', text: `Handoff failed: ${message}` }
  }
}

function admissionError(agent: Agent, signal: AbortSignal): CommandResult | undefined {
  if (signal.aborted) return { kind: 'error', text: 'Handoff cancelled.' }
  if (agent.status !== 'idle' || agent.inbox.hasPending) {
    return {
      kind: 'error',
      text: 'Handoff is unavailable because the agent is not idle.',
    }
  }
  if (countMessages(agent) < 2) {
    return { kind: 'error', text: 'Nothing to hand off (no messages yet)' }
  }
  return undefined
}

function countMessages(agent: Agent): number {
  let count = 0
  for (const seq of agent.session.surface.nodes) {
    const event = agent.session.events[seq]
    if (event?.type === 'user/message' || event?.type === 'assistant/message') count += 1
  }
  return count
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
