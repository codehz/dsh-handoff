import { describe, expect, test } from 'bun:test'
import { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import CommandRuntime from '@deepseek-ai/dsh-commands'
import {
  createMessage,
  createUserMessage,
} from '@deepseek-ai/dsh-llm'
import { Session, SessionId } from '@deepseek-ai/dsh-session'
import type { SubagentResult, SubagentRun, SubagentStartRequest } from '@deepseek-ai/dsh-subagent'
import * as handoff from '../src/index.js'
import { directHandoffCommand } from '../src/direct.js'
import { renderHandoffDocument } from '../src/render.js'
import { formatHandoffSuccess, HANDOFF_PLUGIN } from '../src/result.js'
import type { HandoffStructuredOutput } from '../src/schema.js'

const STRUCTURED: HandoffStructuredOutput = {
  goal: 'Ship handoff',
  constraints: [],
  progress: { done: [], inProgress: [], pending: [] },
  decisions: [],
  criticalContext: [],
  nextSteps: ['Continue'],
}

const DOCUMENT = renderHandoffDocument(STRUCTURED)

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

class StubSubagents {
  calls: Array<{ name: string, request: SubagentStartRequest }> = []
  structured: unknown = STRUCTURED
  stopReason: SubagentResult['stopReason'] = 'completed'
  failStart: Error | undefined
  beforeResult: (() => void) | undefined
  disposed = 0

  getProvider(name: string): { name: string } | undefined {
    return name === 'spawn' ? { name: 'spawn' } : undefined
  }

  async start(name: string, request: SubagentStartRequest): Promise<SubagentRun> {
    this.calls.push({ name, request })
    if (this.failStart !== undefined) throw this.failStart
    request.signal.throwIfAborted()

    const result: SubagentResult = {
      output: [],
      structured: this.structured,
      stopReason: this.stopReason,
    }

    const run: SubagentRun = {
      id: SessionId('child-handoff'),
      localAgent: undefined,
      result: Promise.resolve().then(() => {
        this.beforeResult?.()
        if (request.signal.aborted) {
          throw new Error('Handoff cancelled')
        }
        return result
      }),
      dispose: async () => {
        this.disposed += 1
      },
    }
    return run
  }
}

interface Harness {
  readonly ctx: Context
  readonly subagents: StubSubagents
  readonly agent: Agent
  readonly session: Session
}

async function harness(options: {
  readonly messages?: boolean
  readonly status?: Agent['status']
  readonly pending?: boolean
  readonly config?: handoff.HandoffConfig
} = {}): Promise<Harness> {
  const ctx = new Context()
  const subagents = new StubSubagents()
  ctx.provide('subagents', subagents as never)
  await ctx.plugin(CommandRuntime)
  await ctx.plugin(handoff, options.config ?? {})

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
  return { ctx, subagents, agent, session }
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
    expect(handoff.inject).toEqual(['commands', 'subagents'])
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
    expect(running.subagents.calls).toHaveLength(0)
  })

  test('spawns a structured child and replaces the complete current surface', async () => {
    const fixture = await harness()
    const originalSurface = [...fixture.session.surface.nodes]
    const execution = await run(fixture, '/handoff continue the plan')

    expect(fixture.subagents.calls).toHaveLength(1)
    const call = fixture.subagents.calls[0]!
    expect(call.name).toBe('spawn')
    expect(call.request.agentOptions).toEqual({
      provider: 'test',
      model: 'test-model',
      maxTokens: 8192,
    })
    expect(call.request.toolFilter).toEqual({ allow: [] })
    expect(call.request.outputSchema).toBe(handoff.HANDOFF_OUTPUT_SCHEMA)
    expect(call.request.label).toBe('handoff')
    const promptText = call.request.prompt
      .filter(block => block.type === 'text')
      .map(block => block.text)
      .join('\n')
    expect(promptText).toContain('Additional focus from the operator:\ncontinue the plan')
    expect(promptText).toContain('[user]:\nplease implement handoff')
    expect(promptText).toContain('[assistant]:\nworking on it')
    expect(fixture.subagents.disposed).toBe(1)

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
    expect(content).toContain('## Goal')
    expect(content).toContain('Ship handoff')
    expect(execution.result).toEqual({
      kind: 'success',
      text: formatHandoffSuccess(),
      sourceEventSeq: checkpoint.seq,
    })
  })

  test('uses configured provider/model for oneshot generation', async () => {
    const fixture = await harness({
      config: { provider: 'override-provider', model: 'override-model', maxTokens: 4096 },
    })
    expect((await run(fixture)).result.kind).toBe('success')
    expect(fixture.subagents.calls[0]?.request.agentOptions).toEqual({
      provider: 'override-provider',
      model: 'override-model',
      maxTokens: 4096,
    })
  })

  test('direct handoff reuses assistant text without a subagent', async () => {
    const fixture = await harness()
    const execution = await run(fixture, directHandoffCommand(latestAssistantId(fixture.session)))
    expect(execution.result.kind).toBe('success')
    expect(fixture.subagents.calls).toHaveLength(0)
    expect(JSON.stringify(fixture.session.deriveMessages()[0]?.content)).toContain('working on it')
  })

  test('can hand off again from an existing checkpoint', async () => {
    const fixture = await harness()
    expect((await run(fixture)).result.kind).toBe('success')
    fixture.subagents.structured = {
      ...STRUCTURED,
      goal: 'Continue again',
      nextSteps: ['Keep going'],
    }
    expect((await run(fixture)).result.kind).toBe('success')
    expect(fixture.session.surface.nodes).toHaveLength(1)
    expect(JSON.stringify(fixture.session.deriveMessages()[0]?.content)).toContain('Continue again')
  })

  test('keeps the original surface when generation fails or is invalid', async () => {
    const failed = await harness()
    const failedSurface = [...failed.session.surface.nodes]
    failed.subagents.failStart = new Error('provider offline')
    expect((await run(failed)).result).toEqual({ kind: 'error', text: 'Handoff failed: provider offline' })
    expect(failed.session.surface.nodes).toEqual(failedSurface)

    const empty = await harness()
    const emptySurface = [...empty.session.surface.nodes]
    empty.subagents.structured = undefined
    expect((await run(empty)).result.kind).toBe('error')
    expect(empty.session.surface.nodes).toEqual(emptySurface)
    expect(empty.subagents.disposed).toBe(1)
  })

  test('rejects a surface change before commit without replacing it', async () => {
    const fixture = await harness()
    const originalSurface = [...fixture.session.surface.nodes]
    fixture.subagents.beforeResult = () => {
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

  test('aborted child result leaves the surface unchanged and disposes', async () => {
    const fixture = await harness()
    const surface = [...fixture.session.surface.nodes]
    fixture.subagents.stopReason = 'aborted'
    expect((await run(fixture)).result).toEqual({
      kind: 'error',
      text: 'Handoff cancelled.',
    })
    expect(fixture.session.surface.nodes).toEqual(surface)
    expect(fixture.subagents.disposed).toBe(1)
  })

  test('cancellation mid-generation leaves the surface unchanged', async () => {
    const fixture = await harness()
    const surface = [...fixture.session.surface.nodes]
    const controller = new AbortController()
    fixture.subagents.beforeResult = () => {
      controller.abort()
    }
    // Command runtime rejects when the invocation signal aborts mid-flight.
    await expect(run(fixture, '/handoff', controller.signal)).rejects.toThrow()
    expect(fixture.session.surface.nodes).toEqual(surface)
  })
})
