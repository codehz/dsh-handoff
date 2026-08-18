/** Shared handling for absorbable plugin notices and pending-input stability. */
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { MessageId, UserMessage } from '@deepseek-ai/dsh-llm'

/** A plugin notice captured for inclusion in a handoff document. */
export interface HandoffNotice {
  readonly messageId: string
  readonly summary: string
  readonly text: string
}

/** Identity and content snapshot of pending input observed during handoff. */
export interface HandoffPendingSnapshot {
  readonly pendingMessageIds: readonly string[]
  readonly notices: readonly HandoffNotice[]
}

/** Pending input split into absorbable notices and blocking messages. */
export interface HandoffPendingInspection extends HandoffPendingSnapshot {
  readonly blockingMessages: readonly UserMessage[]
}

/** Raised when pending input changes before the handoff checkpoint can land. */
export class HandoffPendingChangedError extends Error {
  readonly name = 'HandoffPendingChangedError'
}

function messageText(message: UserMessage): string {
  const text = message.content
    .filter((block): block is Extract<typeof block, { type: 'text' }> => block.type === 'text')
    .map(block => block.text)
    .join('\n')
    .trim()
  return text.length > 0 ? text : ''
}

function toNotice(message: UserMessage): HandoffNotice | undefined {
  const source = message.source
  if (source.kind !== 'plugin' || source.form !== 'notice') return undefined
  return {
    messageId: String(message.id),
    summary: source.summary,
    text: messageText(message) || source.summary,
  }
}

/** Inspect pending input in the same order the agent claims it: nextStep, then nextTurn. */
export function inspectPending(agent: Agent): HandoffPendingInspection {
  const messages = [...agent.inbox.nextStep, ...agent.inbox.nextTurn]
  const notices: HandoffNotice[] = []
  const blockingMessages: UserMessage[] = []
  for (const message of messages) {
    const notice = toNotice(message)
    if (notice === undefined) blockingMessages.push(message)
    else notices.push(notice)
  }
  return {
    pendingMessageIds: messages.map(message => String(message.id)),
    notices,
    blockingMessages,
  }
}

/** Compare pending identity snapshots, including list order. */
export function pendingSnapshotEquals(
  left: HandoffPendingSnapshot,
  right: HandoffPendingSnapshot,
): boolean {
  return left.pendingMessageIds.length === right.pendingMessageIds.length
    && left.pendingMessageIds.every((id, index) => id === right.pendingMessageIds[index])
    && left.notices.length === right.notices.length
    && left.notices.every((notice, index) => {
      const other = right.notices[index]
      return other !== undefined
        && notice.messageId === other.messageId
        && notice.summary === other.summary
        && notice.text === other.text
    })
}

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
}

/** Append notices with explicit boundaries so they cannot be mistaken for user instructions. */
export function appendHandoffNotices(
  document: string,
  notices: readonly HandoffNotice[],
): string {
  if (notices.length === 0) return document
  const entries = notices.map(notice => [
    `<notice summary="${escapeXml(notice.summary)}">`,
    escapeXml(notice.text),
    '</notice>',
  ].join('\n')).join('\n')
  return `${document}\n\n## Notices absorbed into this handoff\n\n<handoff-notices>\n${entries}\n</handoff-notices>`
}

/** Remove notices only after the checkpoint has committed; cleanup is best-effort. */
export function removeAbsorbedNotices(agent: Agent, notices: readonly HandoffNotice[]): void {
  for (const notice of notices) {
    try {
      agent.inbox.remove(notice.messageId as MessageId)
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error)
      console.warn(`Failed to remove absorbed handoff notice ${notice.messageId}: ${message}`)
    }
  }
}
