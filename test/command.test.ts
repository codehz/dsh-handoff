import { describe, expect, test } from 'bun:test'
import { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import CommandRuntime from '@deepseek-ai/dsh-commands'
import {
  createMessage,
  createUserMessage,
  type UserMessage,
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

function pluginNotice(summary: string, text: string, plugin = 'arbitrary-plugin'): UserMessage {
  return createUserMessage({
    content: text.length === 0 ? [] : [{ type: 'text', text }],
    source: { kind: 'plugin', plugin, form: 'notice', summary },
  })
}

function pluginContext(form: 'instructions' | 'snapshot' | 'relay'): UserMessage {
  return createUserMessage({
    content: [{ type: 'text', text: 'blocking context' }],
    source: { kind: 'plugin', plugin: 'arbitrary-plugin', form } as never,
  })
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
  readonly removedMessageIds: string[]
  readonly queuePending: (target: 'next-step' | 'next-turn', message: UserMessage) => void
}

async function harness(options: {
  readonly messages?: boolean
  readonly status?: Agent['status']
  readonly pending?: boolean
  readonly nextStep?: UserMessage[]
  readonly nextTurn?: UserMessage[]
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
  const nextStep = [...(options.nextStep ?? [])]
  const nextTurn = [...(options.nextTurn ?? [])]
  if (options.pending === true) {
    nextTurn.push(createUserMessage({
      content: [{ type: 'text', text: 'queued input' }],
      source: { kind: 'user' },
    }))
  }
  const removedMessageIds: string[] = []
  const queuePending = (target: 'next-step' | 'next-turn', message: UserMessage): void => {
    ;(target === 'next-step' ? nextStep : nextTurn).push(message)
  }
  const agent = {
    id: SessionId('source'),
    session,
    status,
    options: { provider: 'test', model: 'test-model' },
    inbox: {
      nextStep,
      nextTurn,
      get hasPending() { return nextStep.length > 0 || nextTurn.length > 0 },
      remove(messageId: string): boolean {
        for (const messages of [nextStep, nextTurn]) {
          const index = messages.findIndex(message => String(message.id) === messageId)
          if (index >= 0) {
            messages.splice(index, 1)
            removedMessageIds.push(messageId)
            return true
          }
        }
        return false
      },
    },
    runMaintenance: <T>(task: (signal: AbortSignal) => Promise<T>): Promise<T> => {
      if (status !== 'idle') throw new Error('agent is not idle')
      return task(new AbortController().signal)
    },
  } as unknown as Agent
  return { ctx, subagents, agent, session, removedMessageIds, queuePending }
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
      text: 'Handoff is unavailable because the agent is running.',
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

  test('absorbs a generic plugin notice on the generated path and removes it after commit', async () => {
    const notice = pluginNotice('Build completed', 'Created artifact abc123.', 'another-plugin')
    const fixture = await harness({ nextStep: [notice] })
    const execution = await run(fixture)
    expect(execution.result.kind).toBe('success')
    const prompt = fixture.subagents.calls[0]?.request.prompt
      .filter(block => block.type === 'text')
      .map(block => block.text)
      .join('\\n')
    expect(prompt).toContain('[notice]')
    expect(prompt).toContain('Build completed')
    expect(prompt).toContain('Created artifact abc123.')
    expect(fixture.removedMessageIds).toEqual([String(notice.id)])
    expect(fixture.agent.inbox.nextStep).toHaveLength(0)
  })

  test('uses the notice summary when a notice has no text block', async () => {
    const notice = pluginNotice('Fallback summary', '')
    const fixture = await harness({ nextStep: [notice] })
    await run(fixture)
    const prompt = fixture.subagents.calls[0]?.request.prompt
      .filter(block => block.type === 'text')
      .map(block => block.text)
      .join('\\n') ?? ''
    expect(prompt).toContain('Summary: Fallback summary')
    expect(prompt).toContain('Content:\nFallback summary')
    expect(fixture.removedMessageIds).toEqual([String(notice.id)])
  })

  test('absorbs notices on direct handoff without starting a child', async () => {
    const notice = pluginNotice('Commit completed', 'Committed abc123.')
    const fixture = await harness({ nextTurn: [notice] })
    const execution = await run(fixture, directHandoffCommand(latestAssistantId(fixture.session)))
    expect(execution.result.kind).toBe('success')
    expect(fixture.subagents.calls).toHaveLength(0)
    const content = JSON.stringify(fixture.session.deriveMessages()[0]?.content)
    expect(content).toContain('working on it')
    expect(content).toContain('Commit completed')
    expect(content).toContain('Committed abc123.')
    expect(fixture.removedMessageIds).toEqual([String(notice.id)])
  })

  test('keeps user input and non-notice plugin context blocking', async () => {
    const user = createUserMessage({ content: [{ type: 'text', text: 'follow up' }], source: { kind: 'user' } })
    const withNotice = await harness({ nextStep: [pluginNotice('Done', 'done')], nextTurn: [user] })
    expect((await run(withNotice)).result).toEqual({
      kind: 'error',
      text: 'Handoff is unavailable because the agent has pending input.',
    })
    expect(withNotice.removedMessageIds).toHaveLength(0)

    for (const form of ['instructions', 'snapshot', 'relay'] as const) {
      const fixture = await harness({ nextTurn: [pluginContext(form)] })
      expect((await run(fixture)).result.kind).toBe('error')
      expect(fixture.subagents.calls).toHaveLength(0)
    }
  })

  test('preserves notices when generation fails or the surface changes', async () => {
    const failedNotice = pluginNotice('Provider failed', 'not lost')
    const failed = await harness({ nextTurn: [failedNotice] })
    failed.subagents.failStart = new Error('provider offline')
    expect((await run(failed)).result.kind).toBe('error')
    expect(failed.removedMessageIds).toHaveLength(0)
    expect(failed.agent.inbox.nextTurn).toContain(failedNotice)

    const changedNotice = pluginNotice('Surface changed', 'still pending')
    const changed = await harness({ nextTurn: [changedNotice] })
    changed.subagents.beforeResult = () => {
      changed.session.append('user/message', createUserMessage({
        content: [{ type: 'text', text: 'late context' }],
        source: { kind: 'user' },
      }), { surfaceOp: 'append' })
    }
    expect((await run(changed)).result.kind).toBe('error')
    expect(changed.removedMessageIds).toHaveLength(0)
    expect(changed.agent.inbox.nextTurn).toContain(changedNotice)
  })

  test('rejects a pending change during generation without deleting notices', async () => {
    const original = pluginNotice('Original notice', 'original')
    const added = pluginNotice('New notice', 'new')
    const fixture = await harness({ nextStep: [original] })
    const surface = [...fixture.session.surface.nodes]
    fixture.subagents.beforeResult = () => {
      fixture.queuePending('next-turn', added)
    }
    expect((await run(fixture)).result).toEqual({
      kind: 'error',
      text: 'The pending input changed while the handoff was being prepared. Nothing was replaced.',
    })
    expect(fixture.session.surface.nodes).toEqual(surface)
    expect(fixture.removedMessageIds).toHaveLength(0)
    expect(fixture.agent.inbox.nextStep).toContain(original)
    expect(fixture.agent.inbox.nextTurn).toContain(added)
  })

  test('absorbs multiple notices in claim order', async () => {
    const step = pluginNotice('Step notice', 'step result')
    const turn = pluginNotice('Turn notice', 'turn result')
    const fixture = await harness({ nextStep: [step], nextTurn: [turn] })
    await run(fixture)
    const prompt = fixture.subagents.calls[0]?.request.prompt
      .filter(block => block.type === 'text')
      .map(block => block.text)
      .join('\\n') ?? ''
    expect(prompt.indexOf('Step notice')).toBeLessThan(prompt.indexOf('Turn notice'))
    expect(fixture.removedMessageIds).toEqual([String(step.id), String(turn.id)])
  })
})
