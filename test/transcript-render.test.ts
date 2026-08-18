import { describe, expect, test } from 'bun:test'
import { createMessage, createUserMessage } from '@deepseek-ai/dsh-llm'
import { Session, SessionId } from '@deepseek-ai/dsh-session'
import { renderHandoffDocument } from '../src/render.js'
import {
  parseHandoffStructuredOutput,
  type HandoffStructuredOutput,
} from '../src/schema.js'
import { buildHandoffTranscript } from '../src/transcript.js'
import type { HandoffNotice } from '../src/notices.js'

function sessionWithExchange(): Session {
  const session = Session.create(SessionId('t'), undefined, {
    version: 0,
    id: SessionId('t'),
    createdAt: 1,
    cwd: '/work',
    agentPreset: 'standard',
  })
  session.append('user/message', createUserMessage({
    content: [{ type: 'text', text: 'hello world' }],
    source: { kind: 'user' },
  }), { surfaceOp: 'append' })
  session.append('assistant/message', {
    turn: 1,
    step: 1,
    message: createMessage({
      role: 'assistant',
      content: [{ type: 'text', text: 'hi there' }],
      source: { kind: 'model', provider: 'test', model: 'm' },
    }),
  }, { surfaceOp: 'append' })
  return session
}

describe('buildHandoffTranscript', () => {
  test('labels user and assistant text from the surface', () => {
    const transcript = buildHandoffTranscript(sessionWithExchange(), 10_000)
    expect(transcript.truncated).toBe(false)
    expect(transcript.text).toContain('[user]:\nhello world')
    expect(transcript.text).toContain('[assistant]:\nhi there')
  })

  test('includes notices as an explicit latest context segment', () => {
    const notices: HandoffNotice[] = [{
      messageId: 'notice-1',
      summary: 'Commit completed',
      text: 'Created commit abc123.',
    }]
    const transcript = buildHandoffTranscript(sessionWithExchange(), 10_000, notices)
    expect(transcript.text).toContain('## Pending notices')
    expect(transcript.text).toContain('[notice]')
    expect(transcript.text).toContain('Summary: Commit completed')
    expect(transcript.text).toContain('Created commit abc123.')
    expect(transcript.text.indexOf('[notice]')).toBeGreaterThan(transcript.text.indexOf('[assistant]'))
  })

  test('keeps the newest notice segment under the total cap', () => {
    const notices: HandoffNotice[] = [{
      messageId: 'notice-2',
      summary: 'Latest result',
      text: 'Z'.repeat(200),
    }]
    const full = buildHandoffTranscript(sessionWithExchange(), 10_000, notices)
    const transcript = buildHandoffTranscript(sessionWithExchange(), full.text.length - 20, notices)
    expect(transcript.truncated).toBe(true)
    expect(transcript.text.length).toBeLessThanOrEqual(full.text.length - 20)
    expect(transcript.text).toContain('Latest result')
    expect(transcript.text).toContain('Z'.repeat(200))
    expect(transcript.text).not.toContain('hello world')
  })

  test('falls back to the notice summary when its content has no text block', () => {
    const transcript = buildHandoffTranscript(sessionWithExchange(), 10_000, [{
      messageId: 'notice-3',
      summary: 'Fallback summary',
      text: 'Fallback summary',
    }])
    expect(transcript.text).toContain('Summary: Fallback summary')
    expect(transcript.text).toContain('Fallback summary')
  })

  test('drops earliest segments when over the character cap', () => {
    const session = Session.create(SessionId('cap'), undefined, {
      version: 0,
      id: SessionId('cap'),
      createdAt: 1,
      cwd: '/work',
      agentPreset: 'standard',
    })
    const early = 'A'.repeat(200)
    const mid = 'B'.repeat(200)
    const late = 'C'.repeat(200)
    session.append('user/message', createUserMessage({
      content: [{ type: 'text', text: early }],
      source: { kind: 'user' },
    }), { surfaceOp: 'append' })
    session.append('user/message', createUserMessage({
      content: [{ type: 'text', text: mid }],
      source: { kind: 'user' },
    }), { surfaceOp: 'append' })
    session.append('assistant/message', {
      turn: 1,
      step: 1,
      message: createMessage({
        role: 'assistant',
        content: [{ type: 'text', text: late }],
        source: { kind: 'model', provider: 'test', model: 'm' },
      }),
    }, { surfaceOp: 'append' })

    const full = buildHandoffTranscript(session, 10_000)
    const cap = Math.floor(full.text.length / 2)
    const transcript = buildHandoffTranscript(session, cap)
    expect(transcript.truncated).toBe(true)
    expect(transcript.text).toContain('truncated')
    expect(transcript.text).toContain(late)
    expect(transcript.text).not.toContain(early)
    expect(transcript.text.length).toBeLessThanOrEqual(cap)
  })
})

describe('structured handoff render', () => {
  test('parses and renders the stable markdown sections', () => {
    const structured: HandoffStructuredOutput = {
      goal: 'Finish the feature',
      constraints: ['Keep tests green'],
      progress: {
        done: ['Wrote schema'],
        inProgress: ['Wire generate'],
        pending: ['Update README'],
      },
      decisions: [{ decision: 'Use spawn', rationale: 'Observable child + schema' }],
      criticalContext: ['src/generate.ts'],
      nextSteps: ['Run pnpm verify'],
    }
    expect(parseHandoffStructuredOutput(structured)).toEqual(structured)
    const md = renderHandoffDocument(structured)
    expect(md).toContain('## Goal\nFinish the feature')
    expect(md).toContain('## Constraints & Preferences\n- Keep tests green')
    expect(md).toContain('### Done\n- [x] Wrote schema')
    expect(md).toContain('### In Progress\n- [ ] Wire generate')
    expect(md).toContain('### Pending\n- [ ] Update README')
    expect(md).toContain('- **Use spawn**: Observable child + schema')
    expect(md).toContain('- src/generate.ts')
    expect(md).toContain('1. Run pnpm verify')
  })

  test('rejects malformed structured payloads', () => {
    expect(() => parseHandoffStructuredOutput(null)).toThrow(/no structured document/)
    expect(() => parseHandoffStructuredOutput({ goal: '' })).toThrow(/goal/)
  })
})
