/**
 * Structured oneshot handoff output schema and defensive parsing.
 * @module dsh-handoff/schema
 */
import type { ObjectJsonSchema } from '@deepseek-ai/dsh-tools'

/** Decision entry in a structured handoff document. */
export interface HandoffDecision {
  readonly decision: string
  readonly rationale: string
}

/** Progress buckets for a structured handoff document. */
export interface HandoffProgress {
  readonly done: readonly string[]
  readonly inProgress: readonly string[]
  readonly pending: readonly string[]
}

/** Validated structured handoff payload from the spawn child. */
export interface HandoffStructuredOutput {
  readonly goal: string
  readonly constraints: readonly string[]
  readonly progress: HandoffProgress
  readonly decisions: readonly HandoffDecision[]
  readonly criticalContext: readonly string[]
  readonly nextSteps: readonly string[]
}

/**
 * Object-rooted JSON Schema for the spawn child's structured final result.
 * Kept within the enforced DSH subset (`type` / `properties` / `required` /
 * `additionalProperties` / `items` only).
 */
export const HANDOFF_OUTPUT_SCHEMA: ObjectJsonSchema = {
  type: 'object',
  properties: {
    goal: {
      type: 'string',
      description: 'What the user is trying to accomplish',
    },
    constraints: {
      type: 'array',
      items: { type: 'string' },
      description: 'Constraints, preferences, or requirements mentioned',
    },
    progress: {
      type: 'object',
      properties: {
        done: {
          type: 'array',
          items: { type: 'string' },
          description: 'Completed tasks with specifics',
        },
        inProgress: {
          type: 'array',
          items: { type: 'string' },
          description: 'Current work if any',
        },
        pending: {
          type: 'array',
          items: { type: 'string' },
          description: 'Tasks mentioned but not started',
        },
      },
      required: ['done', 'inProgress', 'pending'],
      additionalProperties: false,
    },
    decisions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          decision: { type: 'string' },
          rationale: { type: 'string' },
        },
        required: ['decision', 'rationale'],
        additionalProperties: false,
      },
      description: 'Key decisions and their rationale',
    },
    criticalContext: {
      type: 'array',
      items: { type: 'string' },
      description: 'Code snippets, paths, symbols, errors, and other essentials',
    },
    nextSteps: {
      type: 'array',
      items: { type: 'string' },
      description: 'Ordered next actions for seamless continuation',
    },
  },
  required: [
    'goal',
    'constraints',
    'progress',
    'decisions',
    'criticalContext',
    'nextSteps',
  ],
  additionalProperties: false,
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function stringList(value: unknown, path: string): string[] {
  if (!Array.isArray(value)) {
    throw new Error(`Handoff structured output ${path} must be an array of strings`)
  }
  const out: string[] = []
  for (let index = 0; index < value.length; index += 1) {
    const item = value[index]
    if (typeof item !== 'string') {
      throw new Error(`Handoff structured output ${path}[${index}] must be a string`)
    }
    out.push(item)
  }
  return out
}

/**
 * Defensively decode the spawn child's structured result.
 * Provider schema validation is trusted but not assumed complete across boundaries.
 * @param value - raw `SubagentResult.structured`.
 * @returns validated structured handoff payload.
 */
export function parseHandoffStructuredOutput(value: unknown): HandoffStructuredOutput {
  if (!isRecord(value)) {
    throw new Error('Handoff generation returned no structured document')
  }

  const goal = value['goal']
  if (typeof goal !== 'string' || goal.trim().length === 0) {
    throw new Error('Handoff structured output goal must be a non-empty string')
  }

  const progressRaw = value['progress']
  if (!isRecord(progressRaw)) {
    throw new Error('Handoff structured output progress must be an object')
  }

  const decisionsRaw = value['decisions']
  if (!Array.isArray(decisionsRaw)) {
    throw new Error('Handoff structured output decisions must be an array')
  }
  const decisions: HandoffDecision[] = []
  for (let index = 0; index < decisionsRaw.length; index += 1) {
    const entry = decisionsRaw[index]
    if (!isRecord(entry)
      || typeof entry['decision'] !== 'string'
      || typeof entry['rationale'] !== 'string') {
      throw new Error(
        `Handoff structured output decisions[${index}] must have decision and rationale strings`,
      )
    }
    decisions.push({
      decision: entry['decision'],
      rationale: entry['rationale'],
    })
  }

  return {
    goal,
    constraints: stringList(value['constraints'], 'constraints'),
    progress: {
      done: stringList(progressRaw['done'], 'progress.done'),
      inProgress: stringList(progressRaw['inProgress'], 'progress.inProgress'),
      pending: stringList(progressRaw['pending'], 'progress.pending'),
    },
    decisions,
    criticalContext: stringList(value['criticalContext'], 'criticalContext'),
    nextSteps: stringList(value['nextSteps'], 'nextSteps'),
  }
}
