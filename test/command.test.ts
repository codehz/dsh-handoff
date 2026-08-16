import { describe, expect, test } from 'bun:test'
import { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import CommandRuntime from '@deepseek-ai/dsh-commands'
import {
  createMessage,
  createUserMessage,
  type GenerateOptions,
  type StreamChunk,
} from '@deepseek-ai/dsh-llm'
import { Session, SessionId } from '@deepseek-ai/dsh-session'
import * as handoff from '../src/index.js'
import { directHandoffCommand } from '../src/direct.js'
import { formatHandoffSuccess, HANDOFF_PLUGIN } from '../src/result.js'

const DOCUMENT = ['## Goal', 'Ship handoff', '## Next Steps', '1. Continue'].join('\n')

function appendExchange(session: Session, turn: number, user: string, assistant: string): void {
  session.append('turn/start', { turn })
  session.append('user/message', createUserMessage({
    content: [{ type: 'text', text: user }],
    source: { kind: 'user' },
  }), { surfaceOp: 'append' })
  session.append('assistant/message', {
    turn,
    step: 1,
    message: createMessage({
      role: 'assistant',
      content: [{ type: 'text', text: assistant }],
      source: { kind: 'model', provider: 'test', model: 'test-model' },
    }),
  }, { surfaceOp: 'append' })
  session.append('turn/end', { turn, reason: { kind: 'completed' } })
}

function latestAssistantId(session: Session): string {
  for (let index = session.events.length - 1; index >= 0; index -= 1) {
    const event = session.events[index]
    if (event?.type === 'assistant/message') return String(event.data.message.id)
  }
  throw new Error('fixture has no assistant message')
}

class StubLlm {
  calls: GenerateOptions[] = []
  document = DOCUMENT
  empty = false
  fail: Error | undefined
  beforeFinish: (() => void) | undefined

  async *stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    this.calls.push(options)
    if (this.fail !== undefined) throw this.fail
    options.signal?.throwIfAborted()
    if (!this.empty) yield { type: 'text-delta', index: 0, text: this.document }
    this.beforeFinish?.()
    options.signal?.throwIfAborted()
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
}

interface Harness {
  readonly ctx: Context
  readonly llm: StubLlm
  readonly agent: Agent
  readonly session: Session
}

async function harness(options: {
  readonly messages?: boolean
  readonly status?: Agent['status']
  readonly pending?: boolean
} = {}): Promise<Harness> {
  const ctx = new Context()
  const llm = new StubLlm()
  ctx.provide('llm', llm as never)
  await ctx.plugin(CommandRuntime)
  await ctx.plugin(handoff)

  const session = Session.create(SessionId('source'), undefined, {
    version: 0,
    id: SessionId('source'),
    createdAt: 1,
    cwd: '/work',
    agentPreset: 'standard',
  })
  if (options.messages !== false) {
    session.append('request/header', {
      header: {
        config: { provider: 'test', model: 'test-model' },
        system: 'you are a coding agent',
        tools: [{ name: 'bash', description: 'run', parameters: { type: 'object', properties: {} } }],
      },
      reason: 'initial',
    })
    appendExchange(session, 1, 'please implement handoff', 'working on it')
  }

  const status = options.status ?? 'idle'
  const agent = {
    id: SessionId('source'),
    session,
    status,
    options: { provider: 'test', model: 'test-model' },
    inbox: { hasPending: options.pending === true },
    runMaintenance: <T>(task: (signal: AbortSignal) => Promise<T>): Promise<T> => {
      if (status !== 'idle') throw new Error('agent is not idle')
      return task(new AbortController().signal)
    },
  } as unknown as Agent
  return { ctx, llm, agent, session }
}

async function run(
  fixture: Harness,
  line = '/handoff',
  signal = new AbortController().signal,
) {
  const execution = await fixture.ctx.commands.execute(fixture.agent, line, signal)
  if (execution === undefined) throw new Error('handoff command was not registered')
  return execution
}

function checkpointEvent(session: Session) {
  const seq = session.surface.nodes[0]
  if (seq === undefined) throw new Error('missing checkpoint surface')
  const event = session.events[seq]
  if (event?.type !== 'user/message') throw new Error('checkpoint is not a user message')
  return event
}

describe('handoff command registration', () => {
  test('registers an in-place command with an input hint', async () => {
    const fixture = await harness()
    expect(handoff.name).toBe('handoff')
    expect(handoff.inject).toEqual(['commands', 'llm'])
    expect(fixture.ctx.commands.list(fixture.agent)).toContainEqual({
      name: 'handoff',
      description: 'Replace this session context with a handoff checkpoint',
      input: { hint: '[focus instructions]' },
    })
  })
})

describe('/handoff', () => {
  test('refuses an empty, running, or queued conversation without mutation', async () => {
    const empty = await harness({ messages: false })
    expect((await run(empty)).result).toEqual({ kind: 'error', text: 'Nothing to hand off (no messages yet)' })

    const running = await harness({ status: 'running' })
    expect((await run(running)).result).toEqual({
      kind: 'error',
      text: 'Handoff is unavailable because the agent is not idle.',
    })
    const queued = await harness({ pending: true })
    expect((await run(queued)).result.kind).toBe('error')
    expect(running.llm.calls).toHaveLength(0)
  })

  test('generates a document and replaces the complete current surface', async () => {
    const fixture = await harness()
    const originalSurface = [...fixture.session.surface.nodes]
    const execution = await run(fixture, '/handoff continue the plan')

    expect(fixture.llm.calls).toHaveLength(1)
    const call = fixture.llm.calls[0]!
    expect(call.provider).toBe('test')
    expect(call.model).toBe('test-model')
    expect(call.system).toBe('you are a coding agent')
    expect(call.tools?.map(tool => tool.name)).toEqual(['bash'])
    expect(call.purpose).toBe('compaction')
    expect(call.sessionId).toBe(fixture.session.id)
    expect(JSON.stringify(call.messages.at(-1)?.content)).toContain('Additional focus: continue the plan')

    expect(fixture.session.surface.nodes).toHaveLength(1)
    const checkpoint = checkpointEvent(fixture.session)
    expect(checkpoint.data.source).toMatchObject({ kind: 'plugin', plugin: HANDOFF_PLUGIN, form: 'notice' })
    expect(checkpoint.surfaceOp).toEqual({ op: 'replace', start: originalSurface[0]!, end: originalSurface.at(-1)! })
    expect(checkpoint.sourceEventSeqs).toEqual(originalSurface)
    expect(fixture.session.deriveMessages()).toHaveLength(1)
    const content = fixture.session.deriveMessages()[0]?.content
      .filter(block => block.type === 'text')
      .map(block => block.text)
      .join('\n')
    expect(content).toContain(DOCUMENT)
    expect(execution.result).toEqual({
      kind: 'success',
      text: formatHandoffSuccess(),
      sourceEventSeq: checkpoint.seq,
    })
  })

  test('direct handoff reuses assistant text without an LLM call', async () => {
    const fixture = await harness()
    const execution = await run(fixture, directHandoffCommand(latestAssistantId(fixture.session)))
    expect(execution.result.kind).toBe('success')
    expect(fixture.llm.calls).toHaveLength(0)
    expect(JSON.stringify(fixture.session.deriveMessages()[0]?.content)).toContain('working on it')
  })

  test('can hand off again from an existing checkpoint', async () => {
    const fixture = await harness()
    expect((await run(fixture)).result.kind).toBe('success')
    fixture.llm.document = '## Goal\nContinue again'
    expect((await run(fixture)).result.kind).toBe('success')
    expect(fixture.session.surface.nodes).toHaveLength(1)
    expect(JSON.stringify(fixture.session.deriveMessages()[0]?.content)).toContain('Continue again')
  })

  test('keeps the original surface when generation fails or is empty', async () => {
    const failed = await harness()
    const failedSurface = [...failed.session.surface.nodes]
    failed.llm.fail = new Error('provider offline')
    expect((await run(failed)).result).toEqual({ kind: 'error', text: 'Handoff failed: provider offline' })
    expect(failed.session.surface.nodes).toEqual(failedSurface)

    const empty = await harness()
    const emptySurface = [...empty.session.surface.nodes]
    empty.llm.empty = true
    expect((await run(empty)).result.kind).toBe('error')
    expect(empty.session.surface.nodes).toEqual(emptySurface)
  })

  test('rejects a surface change before commit without replacing it', async () => {
    const fixture = await harness()
    const originalSurface = [...fixture.session.surface.nodes]
    fixture.llm.beforeFinish = () => {
      fixture.session.append('user/message', createUserMessage({
        content: [{ type: 'text', text: 'late context' }],
        source: { kind: 'user' },
      }), { surfaceOp: 'append' })
    }
    expect((await run(fixture)).result).toEqual({
      kind: 'error',
      text: 'The conversation changed while the handoff was being prepared. Nothing was replaced.',
    })
    expect(fixture.session.surface.nodes.slice(0, originalSurface.length)).toEqual(originalSurface)
    expect(fixture.session.surface.nodes).toHaveLength(originalSurface.length + 1)
  })

  test('cancellation before commit leaves the surface unchanged', async () => {
    const fixture = await harness()
    const surface = [...fixture.session.surface.nodes]
    const controller = new AbortController()
    fixture.llm.beforeFinish = () => { controller.abort(new Error('operator cancelled')) }
    await expect(run(fixture, '/handoff', controller.signal)).rejects.toThrow('operator cancelled')
    expect(fixture.session.surface.nodes).toEqual(surface)
  })
})
