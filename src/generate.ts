import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import {
  BlockAssembler,
  LlmError,
  contentHasImage,
  createUserMessage,
  type ContentBlock,
  type FinishReason,
  type GenerateOptions,
  type Message,
} from '@deepseek-ai/dsh-llm'
import { HANDOFF_PLUGIN } from './result.js'
import { renderHandoffInstruction } from './prompt.js'

export interface GenerateHandoffConfig {
  readonly maxTokens: number
}

/**
 * Generate a handoff document by replaying the live request prefix and appending
 * the handoff instruction as the final user message (KV-cache aligned).
 * @param ctx - host context providing `ctx.llm`.
 * @param agent - source agent whose history is condensed.
 * @param focus - optional `/handoff` focus text.
 * @param config - generation limits.
 * @param signal - cancellation from the command adapter.
 * @returns non-empty markdown document.
 */
export async function generateHandoffDocument(
  ctx: Context,
  agent: Agent,
  focus: string | undefined,
  config: GenerateHandoffConfig,
  signal: AbortSignal,
): Promise<string> {
  const header = agent.session.requestHeader()
  const latest = header?.config
  const agentTarget = agent.options.provider !== undefined
    && agent.options.provider.length > 0
    && agent.options.model !== undefined
    && agent.options.model.length > 0
    ? { provider: agent.options.provider, model: agent.options.model }
    : undefined
  const target = latest === undefined
    ? agentTarget
    : { provider: latest.provider, model: latest.model }
  if (target === undefined) {
    throw new Error('No model available for handoff')
  }

  const history = agent.session.deriveMessages()
  const messages: Message[] = [
    ...history,
    createUserMessage({
      content: [{ type: 'text', text: renderHandoffInstruction(focus) }],
      source: { kind: 'plugin', plugin: HANDOFF_PLUGIN },
    }),
  ]
  const options: GenerateOptions = {
    provider: target.provider,
    model: target.model,
    messages,
    maxTokens: config.maxTokens,
    sessionId: agent.session.id,
    purpose: 'compaction',
    ...header?.system === undefined ? {} : { system: header.system },
    ...header?.tools === undefined ? {} : { tools: [...header.tools] },
    signal,
  }

  const assembler = new BlockAssembler()
  for await (const chunk of ctx.llm.stream(options)) assembler.push(chunk)
  const error = finishError(assembler.finish)
  if (error !== undefined) throw error

  const document = textOf(assembler.blocks())
  if (document.trim().length === 0) {
    throw new Error('Handoff generation produced no content')
  }
  return document
}

function finishError(finish: FinishReason): Error | undefined {
  switch (finish.kind) {
    case 'error':
    case 'aborted': {
      const error = new Error(finish.failure.message) as Error & { code?: string }
      error.code = finish.failure.code
      return error
    }
    case 'max-tokens': {
      const error = new Error('Handoff generation truncated at the token cap') as Error & { code?: string }
      error.code = 'MAX_TOKENS'
      return error
    }
    default:
      return undefined
  }
}

function textOf(blocks: readonly ContentBlock[]): string {
  if (contentHasImage(blocks)) {
    throw new LlmError('handoff document cannot contain image output', 'UNSUPPORTED_CONTENT')
  }
  return blocks
    .filter((block): block is Extract<ContentBlock, { type: 'text' }> => block.type === 'text')
    .map(block => block.text)
    .join('\n')
}
