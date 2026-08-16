import { describe, expect, test } from 'bun:test'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { Session, SessionId } from '@deepseek-ai/dsh-session'
import { applyHandoffCheckpoint, snapshotHandoffSurface } from '../src/checkpoint.js'
import {
  handoffCheckpointDefinition,
  handoffDocument,
  handoffPreview,
} from '../src/client/checkpoint-card.js'

function session(): Session {
  const value = Session.create(SessionId('checkpoint-test'), undefined, {
    version: 0,
    id: SessionId('checkpoint-test'),
    createdAt: 1,
  })
  value.append('user/message', createUserMessage({
    content: [{ type: 'text', text: 'old context' }],
    source: { kind: 'user' },
  }), { surfaceOp: 'append' })
  return value
}

describe('handoff checkpoint conversation node', () => {
  test('recognizes and unwraps only handoff replacement messages', () => {
    const value = session()
    const seq = applyHandoffCheckpoint(value, snapshotHandoffSurface(value), '# Goal\nContinue')
    const event = value.events[seq]!
    expect(handoffDocument(event)).toBe('# Goal\nContinue')
    expect(handoffCheckpointDefinition.match(event)).toEqual({ id: String(seq), role: 'start' })
  })

  test('does not claim ordinary append messages', () => {
    const value = session()
    const event = value.events[value.surface.nodes[0]!]!
    expect(handoffDocument(event)).toBeUndefined()
    expect(handoffCheckpointDefinition.match(event)).toBeNull()
  })

  test('projects a bounded plain-text preview', () => {
    expect(handoffPreview('## Goal\nContinue')).toBe('Goal')
    expect(handoffPreview('x'.repeat(130))).toBe('x'.repeat(119) + '…')
  })
})
