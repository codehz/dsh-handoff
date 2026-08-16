import { describe, expect, test } from 'bun:test'
import { Context } from '@deepseek-ai/cordis'
import type { Agent, CreateAgentOptions } from '@deepseek-ai/dsh-agent'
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
import { formatHandoffSuccess } from '../src/result.js'

const DOCUMENT = [
  '## Goal',
  'Ship handoff',
  '## Next Steps',
  '1. Continue',
].join('\n')

interface LlmCall {
  readonly options: GenerateOptions
}

function latestAssistantId(session: Session): string {
  for (let index = session.events.length - 1; index >= 0; index -= 1) {
    const event = session.events[index]
    if (event?.type === 'assistant/message') return String(event.data.message.id)
  }
  throw new Error('fixture has no assistant message')
}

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

class StubLlm {
  calls: LlmCall[] = []
  document = DOCUMENT
  empty = false
  fail: Error | undefined

  async *stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    this.calls.push({ options })
    if (this.fail !== undefined) throw this.fail
    if (options.signal?.aborted) {
      yield {
        type: 'finish',
        reason: { kind: 'aborted', failure: { message: 'aborted', code: 'ABORTED' } },
      }
      return
    }
    if (!this.empty) {
      yield { type: 'text-delta', index: 0, text: this.document }
    }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
}

class StubAgents {
  last: CreateAgentOptions | undefined
  children = new Map<string, Session>()
  mounts: Array<string | undefined> = []
  fail: Error | undefined

  async create(options: CreateAgentOptions): Promise<{ agent: Agent; dispose(): Promise<void> }> {
    if (this.fail !== undefined) throw this.fail
    this.last = options
    const session = Session.create(options.sessionId, options.seed, {
      version: 0,
      id: options.sessionId,
      createdAt: 1,
      ...options.meta?.cwd === undefined ? {} : { cwd: options.meta.cwd },
      ...options.meta?.parentSession === undefined ? {} : { parentSession: options.meta.parentSession },
      ...options.meta?.seedLength === undefined ? {} : { seedLength: options.meta.seedLength },
      ...options.meta?.agentPreset === undefined ? {} : { agentPreset: options.meta.agentPreset },
    })
    this.children.set(String(options.sessionId), session)
    const child = {
      id: options.sessionId,
      session,
      status: 'idle',
      options: options.agentOptions ?? {},
      inbox: { hasPending: false },
      ctx: new Context(),
    } as unknown as Agent
    await options.setup?.(child.ctx)
    return { agent: child, dispose: async () => undefined }
  }
}

interface Harness {
  readonly ctx: Context
  readonly llm: StubLlm
  readonly agents: StubAgents
  readonly agent: Agent
  readonly session: Session
  readonly permissionSelections: string[]
}

async function harness(options: {
  readonly messages?: boolean
  readonly status?: Agent['status']
  readonly pending?: boolean
} = {}): Promise<Harness> {
  const ctx = new Context()
  const llm = new StubLlm()
  const agents = new StubAgents()
  const permissionSelections: string[] = []
  ctx.provide('llm', llm as never)
  ctx.provide('agents', agents as never)
  ctx.provide('permissionPresets', {
    defaultPreset: 'danger-full-access',
    set: (_session: Session, name: string) => {
      permissionSelections.push(name)
    },
  } as never)
  ctx.provide('agentPresets', {
    mount: async (_agentCtx: Context, id?: string) => {
      agents.mounts.push(id)
      return { id: id ?? 'standard' }
    },
  } as never)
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
  const agent = {
    id: SessionId('source'),
    session,
    status: options.status ?? 'idle',
    options: { provider: 'test', model: 'test-model' },
    inbox: { hasPending: options.pending === true },
  } as unknown as Agent
  return { ctx, llm, agents, agent, session, permissionSelections }
}

async function run(
  test: Harness,
  line = '/handoff',
  signal = new AbortController().signal,
) {
  const execution = await test.ctx.commands.execute(test.agent, line, signal)
  if (execution === undefined) throw new Error('handoff command was not registered')
  return execution
}

describe('handoff command registration', () => {
  test('registers the command with an input hint', async () => {
    const test = await harness()
    expect(handoff.name).toBe('handoff')
    expect(handoff.inject).toEqual(['commands', 'agents', 'llm'])
    expect(test.ctx.commands.list(test.agent)).toContainEqual({
      name: 'handoff',
      description: 'Hand off session context to a new session',
      input: { hint: '[focus instructions]' },
    })
  })
})

describe('/handoff', () => {
  test('refuses an empty conversation', async () => {
    const test = await harness({ messages: false })
    const execution = await run(test)
    expect(execution.result).toEqual({
      kind: 'error',
      text: 'Nothing to hand off (no messages yet)',
    })
    expect(test.agents.last).toBeUndefined()
  })

  test('refuses a running or queued agent', async () => {
    const running = await harness({ status: 'running' })
    expect((await run(running)).result).toEqual({
      kind: 'error',
      text: 'Handoff is unavailable because the agent is not idle.',
    })
    const queued = await harness({ pending: true })
    expect((await run(queued)).result).toEqual({
      kind: 'error',
      text: 'Handoff is unavailable because the agent is not idle.',
    })
    expect(running.llm.calls).toHaveLength(0)
  })

  test('replays the live prefix and creates a child seeded with the document', async () => {
    const test = await harness()
    const execution = await run(test, '/handoff continue the plan')
    expect(execution.result.kind).toBe('success')
    const childId = execution.result.kind === 'success'
      ? execution.result.text?.slice('Handoff started in session '.length)
      : undefined
    expect(childId).toBeDefined()
    expect(execution.result).toEqual({
      kind: 'success',
      text: formatHandoffSuccess(childId!),
    })

    expect(test.llm.calls).toHaveLength(1)
    const call = test.llm.calls[0]!.options
    expect(call.provider).toBe('test')
    expect(call.model).toBe('test-model')
    expect(call.system).toBe('you are a coding agent')
    expect(call.tools?.map(tool => tool.name)).toEqual(['bash'])
    expect(call.purpose).toBe('compaction')
    expect(call.sessionId).toBe(test.session.id)
    const last = call.messages.at(-1)
    expect(last?.role).toBe('user')
    expect(JSON.stringify(last?.content)).toContain('Additional focus: continue the plan')

    const created = test.agents.last
    expect(created?.meta).toMatchObject({
      parentSession: test.session.id,
      seedLength: 1,
      cwd: '/work',
      agentPreset: 'standard',
    })
    expect(created?.seed).toHaveLength(1)
    expect(created?.seed?.[0]?.type).toBe('user/message')
    expect(test.agents.mounts).toEqual(['standard'])
    expect(test.permissionSelections).toEqual(['danger-full-access'])

    const child = test.agents.children.get(childId!)
    expect(child).toBeDefined()
    const surface = child!.deriveMessages()
    expect(surface).toHaveLength(1)
    expect(JSON.stringify(surface[0]?.content)).toContain('<handoff-context>')
    expect(JSON.stringify(surface[0]?.content)).toContain('Ship handoff')
    expect(test.session.deriveMessages().map(message => message.role)).toEqual(['user', 'assistant'])
  })

  test('creates a handoff from the latest model text without calling the LLM', async () => {
    const test = await harness()
    test.session.append('assistant/message', {
      turn: 2,
      step: 1,
      message: createMessage({
        role: 'assistant',
        content: [
          { type: 'text', text: '## Complete plan' },
          { type: 'reasoning', text: 'private reasoning' },
          { type: 'text', text: '1. Continue' },
        ],
        source: { kind: 'model', provider: 'test', model: 'test-model' },
      }),
    }, { surfaceOp: 'append' })
    const messageId = latestAssistantId(test.session)
    const execution = await run(test, directHandoffCommand(messageId))

    expect(execution.result.kind).toBe('success')
    expect(test.llm.calls).toHaveLength(0)
    const childId = execution.result.kind === 'success'
      ? execution.result.text?.slice('Handoff started in session '.length)
      : undefined
    const child = test.agents.children.get(childId!)
    expect(child).toBeDefined()
    const content = JSON.stringify(child!.deriveMessages()[0]?.content)
    expect(content).toContain('## Complete plan\\n1. Continue')
    expect(content).not.toContain('private reasoning')
  })

  test('creates a handoff from an earlier turn after a newer exchange exists', async () => {
    const earlier = await harness()
    const earlierId = latestAssistantId(earlier.session)
    appendExchange(earlier.session, 2, 'new request', 'newer response')
    const execution = await run(earlier, directHandoffCommand(earlierId))
    expect(execution.result.kind).toBe('success')
    expect(earlier.llm.calls).toHaveLength(0)
    const childId = execution.result.kind === 'success'
      ? execution.result.text?.slice('Handoff started in session '.length)
      : undefined
    const content = JSON.stringify(earlier.agents.children.get(childId!)?.deriveMessages()[0]?.content)
    expect(content).toContain('working on it')
    expect(content).not.toContain('newer response')
  })

  test('rejects mid-turn, malformed, and textless direct handoff requests', async () => {
    const midTurn = await harness()
    const firstId = latestAssistantId(midTurn.session)
    midTurn.session.append('assistant/message', {
      turn: 1,
      step: 2,
      message: createMessage({
        role: 'assistant',
        content: [{ type: 'text', text: 'later in the same turn' }],
        source: { kind: 'model', provider: 'test', model: 'test-model' },
      }),
    }, { surfaceOp: 'append' })
    expect((await run(midTurn, directHandoffCommand(firstId))).result).toEqual({
      kind: 'error',
      text: 'Handoff failed: The selected response is not the last model message of its turn',
    })
    expect(midTurn.llm.calls).toHaveLength(0)
    expect(midTurn.agents.last).toBeUndefined()

    const malformed = await harness()
    expect((await run(malformed, '/handoff --direct-message=')).result).toEqual({
      kind: 'error',
      text: 'Direct handoff request is invalid.',
    })
    expect(malformed.llm.calls).toHaveLength(0)

    const textless = await harness()
    textless.session.append('assistant/message', {
      turn: 2,
      step: 1,
      message: createMessage({
        role: 'assistant',
        content: [{ type: 'reasoning', text: 'private reasoning' }],
        source: { kind: 'model', provider: 'test', model: 'test-model' },
      }),
    }, { surfaceOp: 'append' })
    const textlessId = latestAssistantId(textless.session)
    expect((await run(textless, directHandoffCommand(textlessId))).result).toEqual({
      kind: 'error',
      text: 'Handoff failed: The selected model message has no text to hand off',
    })
    expect(textless.agents.last).toBeUndefined()
  })

  test('surfaces empty generation and abort without creating a child', async () => {
    const empty = await harness()
    empty.llm.empty = true
    expect((await run(empty)).result).toEqual({
      kind: 'error',
      text: 'Handoff failed: Handoff generation produced no content',
    })
    expect(empty.agents.last).toBeUndefined()

    const cancelled = await harness()
    const controller = new AbortController()
    cancelled.llm.stream = async function* (options: GenerateOptions): AsyncIterable<StreamChunk> {
      cancelled.llm.calls.push({ options })
      controller.abort(new Error('operator cancelled'))
      yield {
        type: 'finish',
        reason: { kind: 'aborted', failure: { message: 'operator cancelled', code: 'ABORTED' } },
      }
    }
    await expect(run(cancelled, '/handoff', controller.signal)).rejects.toThrow('operator cancelled')
    expect(cancelled.agents.last).toBeUndefined()
  })
})
