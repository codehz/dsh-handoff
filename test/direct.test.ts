import { describe, expect, test } from 'bun:test'
import { createMessage } from '@deepseek-ai/dsh-llm'
import type { ConversationSnapshot } from '@deepseek-ai/dsh-client-runtime/client'
import {
  directHandoffCommand,
  parseHandoffRequest,
} from '../src/direct.js'
import { directHandoffOutcome, isDirectHandoffMessage } from '../src/client/direct-action.js'
import { appendHandoffNotices } from '../src/notices.js'
import { wrapHandoffContext } from '../src/prompt.js'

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

describe('direct handoff notice formatting', () => {
  test('leaves documents unchanged without notices', () => {
    expect(appendHandoffNotices('document', [])).toBe('document')
  })

  test('appends multiple notices inside stable explicit boundaries', () => {
    const document = appendHandoffNotices('assistant handoff', [
      { messageId: '1', summary: 'First', text: '# first result' },
      { messageId: '2', summary: 'Second', text: 'second **result**' },
    ])
    expect(document).toContain('## Notices absorbed into this handoff')
    expect(document).toContain('<handoff-notices>')
    expect(document).toContain('<notice summary="First">')
    expect(document.indexOf('First')).toBeLessThan(document.indexOf('Second'))
    expect(document).toContain('# first result')
    expect(document).toContain('second **result**')
    const wrapped = wrapHandoffContext(document)
    expect(wrapped.startsWith('<handoff-context>')).toBe(true)
    expect(wrapped).toContain('</handoff-context>')
  })
})

describe('direct handoff command completion', () => {
  test('finds the settled result for the command issued by the button', () => {
    const line = directHandoffCommand('message-id')
    expect(directHandoffOutcome(snapshot([
      {
        kind: 'command',
        seq: 41,
        name: 'handoff',
        args: ' --direct-message=other-id',
        outcome: { kind: 'success', text: 'Handoff applied to another checkpoint' },
      },
      {
        kind: 'command',
        seq: 42,
        name: 'handoff',
        args: ' --direct-message=message-id',
        outcome: { kind: 'success', text: 'Handoff applied to the current session.' },
      },
    ]), line, 40)).toEqual({
      kind: 'success',
      text: 'Handoff applied to the current session.',
    })
  })

  test('ignores old and still-running command nodes', () => {
    const line = directHandoffCommand('message-id')
    expect(directHandoffOutcome(snapshot([
      {
        kind: 'command',
        seq: 40,
        name: 'handoff',
        args: ' --direct-message=message-id',
        outcome: { kind: 'success', text: 'Handoff applied earlier' },
      },
      {
        kind: 'command',
        seq: 41,
        name: 'handoff',
        args: ' --direct-message=message-id',
        outcome: null,
      },
    ]), line, 40)).toBeUndefined()
  })
})

describe('direct handoff action visibility', () => {
  test('selects the last text assistant of every completed turn', () => {
    const older = messageId('older')
    const latest = messageId('latest')
    const nodes = snapshot([
      { kind: 'assistant', turn: 1, messageId: older, blocks: [{ kind: 'text', text: 'older' }] },
      { kind: 'user', content: [] },
      { kind: 'assistant', turn: 2, messageId: latest, blocks: [{ kind: 'text', text: 'latest' }] },
    ])
    expect(isDirectHandoffMessage(nodes, older)).toBe(true)
    expect(isDirectHandoffMessage(nodes, latest)).toBe(true)
  })

  test('ignores a later textless or interrupted closer without hiding earlier turns', () => {
    const older = messageId('older')
    const tool = messageId('tool')
    expect(isDirectHandoffMessage(snapshot([
      { kind: 'assistant', turn: 1, messageId: older, blocks: [{ kind: 'text', text: 'older' }] },
      { kind: 'assistant', turn: 2, messageId: tool, blocks: [{ kind: 'tool-call' }] },
    ]), older)).toBe(true)
    expect(isDirectHandoffMessage(snapshot([
      { kind: 'assistant', turn: 1, messageId: older, blocks: [{ kind: 'text', text: 'older' }] },
      { kind: 'assistant', turn: 2, messageId: tool, blocks: [{ kind: 'tool-call' }] },
    ]), tool)).toBe(false)
    expect(isDirectHandoffMessage(snapshot([
      { kind: 'assistant', turn: 1, messageId: older, blocks: [{ kind: 'text', text: 'older' }] },
      { kind: 'assistant', turn: 2, blocks: [{ kind: 'text', text: 'partial' }], interrupted: true },
    ]), older)).toBe(true)
  })

  test('hides a closer that is not last in its turn or is followed by later transcript', () => {
    const first = messageId('first')
    const last = messageId('last')
    expect(isDirectHandoffMessage(snapshot([
      { kind: 'assistant', turn: 1, messageId: first, blocks: [{ kind: 'text', text: 'first' }] },
      { kind: 'assistant', turn: 1, messageId: last, blocks: [{ kind: 'text', text: 'last' }] },
    ]), first)).toBe(false)
    expect(isDirectHandoffMessage(snapshot([
      { kind: 'assistant', turn: 1, messageId: first, blocks: [{ kind: 'text', text: 'first' }] },
      { kind: 'assistant', turn: 1, messageId: last, blocks: [{ kind: 'text', text: 'last' }] },
    ]), last)).toBe(true)
    expect(isDirectHandoffMessage(snapshot([
      { kind: 'assistant', turn: 1, messageId: last, blocks: [{ kind: 'text', text: 'last' }] },
      { kind: 'tool-result', callId: 'call' },
    ]), last)).toBe(false)
  })
})
