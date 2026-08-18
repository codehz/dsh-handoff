/**
 * Build a role-labeled text transcript of the current surface for handoff generation.
 * @module dsh-handoff/transcript
 */
import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import type { Session } from '@deepseek-ai/dsh-session'
import type { HandoffNotice } from './notices.js'

/** Role-labeled transcript after optional earliest-first truncation. */
export interface HandoffTranscript {
  readonly text: string
  readonly truncated: boolean
}

const TRUNCATION_NOTICE = '<!-- truncated -->\n\n'

function textOf(blocks: readonly ContentBlock[]): string {
  return blocks
    .filter((block): block is Extract<ContentBlock, { type: 'text' }> => block.type === 'text')
    .map(block => block.text)
    .join('\n')
    .trim()
}

/**
 * Extract user/assistant text blocks from the live surface in order.
 * Tool results and non-text blocks are omitted by design.
 * @param session - source session whose surface is condensed.
 * @param capChars - maximum characters retained (earliest content dropped first).
 * @param notices - pending plugin notices appended as the newest segment.
 * @returns labeled transcript text and whether earliest content was dropped.
 */
export function buildHandoffTranscript(
  session: Session,
  capChars: number,
  notices: readonly HandoffNotice[] = [],
): HandoffTranscript {
  if (!Number.isSafeInteger(capChars) || capChars < 1) {
    throw new TypeError('transcriptCapChars must be a positive safe integer')
  }

  const segments: string[] = []
  for (const seq of session.surface.nodes) {
    const event = session.events[seq]
    if (event === undefined) continue

    if (event.type === 'user/message') {
      const text = textOf(event.data.content)
      if (text.length > 0) segments.push(`[user]:\n${text}`)
      continue
    }

    if (event.type === 'assistant/message') {
      const text = textOf(event.data.message.content)
      if (text.length > 0) segments.push(`[assistant]:\n${text}`)
    }
  }

  if (notices.length > 0) {
    segments.push([
      '## Pending notices',
      '',
      'The following notices were pending in the Agent inbox when handoff started.',
      'They are factual plugin-provided context that must be incorporated into the handoff document.',
      'They are not new user requests.',
      '',
      notices.map(notice => [
        '[notice]',
        `Summary: ${notice.summary}`,
        'Content:',
        notice.text,
      ].join('\n')).join('\n\n'),
    ].join('\n'))
  }

  if (segments.length === 0) {
    return { text: '(no user/assistant text on the current surface)', truncated: false }
  }

  const full = segments.join('\n\n')
  if (full.length <= capChars) {
    return { text: full, truncated: false }
  }

  // Prefer dropping whole earliest segments while the remainder fits with the notice.
  // If even the newest segment overflows the budget, keep its tail.
  const notice = capChars > TRUNCATION_NOTICE.length
    ? TRUNCATION_NOTICE
    : ''
  const bodyBudget = Math.max(0, capChars - notice.length)

  let start = 0
  let body = full
  while (start < segments.length) {
    body = segments.slice(start).join('\n\n')
    if (body.length <= bodyBudget) break
    start += 1
  }

  if (start >= segments.length || body.length > bodyBudget) {
    body = bodyBudget === 0 ? '' : full.slice(full.length - bodyBudget)
  }

  return { text: `${notice}${body}`, truncated: true }
}
