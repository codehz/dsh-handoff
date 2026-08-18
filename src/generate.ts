import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { SubagentRun, SubagentStartRequest } from '@deepseek-ai/dsh-subagent'
import { buildHandoffPrompt } from './prompt.js'
import { renderHandoffDocument } from './render.js'
import { HANDOFF_OUTPUT_SCHEMA, parseHandoffStructuredOutput } from './schema.js'
import { buildHandoffTranscript } from './transcript.js'
import type { HandoffNotice } from './notices.js'

export interface GenerateHandoffConfig {
  readonly maxTokens: number
  readonly transcriptCapChars: number
  readonly timeoutMs: number
  /** Optional oneshot provider override; must be paired with {@link model}. */
  readonly provider?: string
  /** Optional oneshot model override; must be paired with {@link provider}. */
  readonly model?: string
}

const HANDOFF_PERSONA = 'You write complete technical handoff documents so another agent can continue without the original conversation.'

/**
 * Generate a handoff document via a oneshot spawn subagent.
 * Host injects a capped user/assistant transcript into the child prompt; the
 * child has no tools and returns a structured payload that Host renders to markdown.
 * @param ctx - host context providing `ctx.subagents`.
 * @param agent - source agent whose surface is condensed.
 * @param focus - optional `/handoff` focus text.
 * @param config - generation limits and caps.
 * @param signal - cancellation from the command adapter / maintenance.
 * @param notices - absorbable pending plugin notices to include in the transcript.
 * @returns non-empty markdown document body.
 */
export async function generateHandoffDocument(
  ctx: Context,
  agent: Agent,
  focus: string | undefined,
  config: GenerateHandoffConfig,
  signal: AbortSignal,
  notices: readonly HandoffNotice[] = [],
): Promise<string> {
  signal.throwIfAborted()

  const provider = nonEmpty(config.provider) ?? nonEmpty(agent.options.provider)
  const model = nonEmpty(config.model) ?? nonEmpty(agent.options.model)
  if (provider === undefined || model === undefined) {
    throw new Error('No model available for handoff')
  }

  if (ctx.subagents.getProvider('spawn') === undefined) {
    throw new Error('Handoff requires the spawn subagent provider')
  }

  const transcript = buildHandoffTranscript(agent.session, config.transcriptCapChars, notices)
  const promptText = buildHandoffPrompt(focus, transcript.text)

  const timeout = AbortSignal.timeout(config.timeoutMs)
  const combined = AbortSignal.any([signal, timeout])

  const request: SubagentStartRequest = {
    label: 'handoff',
    prompt: [{ type: 'text', text: promptText }],
    parent: agent,
    signal: combined,
    agentOptions: {
      provider,
      model,
      maxTokens: config.maxTokens,
    },
    outputSchema: HANDOFF_OUTPUT_SCHEMA,
    persona: HANDOFF_PERSONA,
    toolFilter: { allow: [] },
  }

  let child: SubagentRun | undefined
  try {
    child = await ctx.subagents.start('spawn', request)
    const result = await child.result

    if (combined.aborted || signal.aborted) {
      throw new Error('Handoff cancelled')
    }
    if (timeout.aborted) {
      throw new Error('Handoff generation timed out')
    }

    if (result.stopReason === 'aborted') {
      throw new Error('Handoff cancelled')
    }
    if (result.stopReason === 'max-tokens') {
      throw new Error('Handoff generation truncated at the token cap')
    }
    if (result.stopReason === 'refusal') {
      throw new Error('Handoff generation was refused by the model')
    }
    if (result.stopReason !== 'completed') {
      const detail = textFromBlocks(result.output)
      throw new Error(
        detail.length > 0
          ? `Handoff generation failed: ${detail}`
          : `Handoff generation failed (${result.stopReason})`,
      )
    }

    const structured = parseHandoffStructuredOutput(result.structured)
    const document = renderHandoffDocument(structured)
    if (document.trim().length === 0) {
      throw new Error('Handoff generation produced no content')
    }
    return document
  } finally {
    if (child !== undefined) {
      await child.dispose()
    }
  }
}

function textFromBlocks(blocks: readonly { type: string, text?: string }[]): string {
  return blocks
    .filter((block): block is { type: 'text', text: string } => (
      block.type === 'text' && typeof block.text === 'string'
    ))
    .map(block => block.text)
    .join('\n')
    .trim()
}

function nonEmpty(value: string | undefined): string | undefined {
  if (value === undefined) return undefined
  const trimmed = value.trim()
  return trimmed.length === 0 ? undefined : trimmed
}
