import { describe, expect, test } from 'bun:test'
import { createMessage } from '@deepseek-ai/dsh-llm'
import type { ConversationSnapshot } from '@deepseek-ai/dsh-client-runtime/client'
import {
  directHandoffCommand,
  parseHandoffRequest,
} from '../src/direct.js'
import { latestDirectMessageId } from '../src/client/direct-action.js'

function messageId(text: string): ReturnType<typeof createMessage>['id'] {
  return createMessage({
    role: 'assistant',
    content: [{ type: 'text', text }],
    source: { kind: 'model', provider: 'test', model: 'test-model' },
  }).id
}

function snapshot(nodes: unknown[]): ConversationSnapshot {
  return { nodes } as unknown as ConversationSnapshot
}

describe('direct handoff command protocol', () => {
  test('round-trips an opaque message id', () => {
    const command = directHandoffCommand('message with/slash')
    expect(command).toBe('/handoff --direct-message=message%20with%2Fslash')
    expect(parseHandoffRequest(command.slice('/handoff'.length))).toEqual({
      kind: 'direct',
      messageId: 'message with/slash',
    })
  })

  test('keeps ordinary focus input on the generated path', () => {
    expect(parseHandoffRequest(' continue the plan ')).toEqual({
      kind: 'generate',
      focus: 'continue the plan',
    })
  })
})

describe('latest direct handoff action', () => {
  test('selects only the latest finalized assistant with visible text', () => {
    const older = messageId('older')
    const latest = messageId('latest')
    expect(latestDirectMessageId(snapshot([
      { kind: 'assistant', messageId: older, blocks: [{ kind: 'text', text: 'older' }] },
      { kind: 'user', content: [] },
      { kind: 'assistant', messageId: latest, blocks: [{ kind: 'text', text: 'latest' }] },
    ]))).toBe(latest)
  })

  test('does not fall back past a textless or interrupted latest response', () => {
    const older = messageId('older')
    expect(latestDirectMessageId(snapshot([
      { kind: 'assistant', messageId: older, blocks: [{ kind: 'text', text: 'older' }] },
      { kind: 'assistant', messageId: messageId('tool'), blocks: [{ kind: 'tool-call' }] },
    ]))).toBeUndefined()
    expect(latestDirectMessageId(snapshot([
      { kind: 'assistant', messageId: older, blocks: [{ kind: 'text', text: 'older' }] },
      { kind: 'assistant', blocks: [{ kind: 'text', text: 'partial' }], interrupted: true },
    ]))).toBeUndefined()
  })
})
