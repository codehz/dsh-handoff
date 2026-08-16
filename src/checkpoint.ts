import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { Session } from '@deepseek-ai/dsh-session'
import { wrapHandoffContext } from './prompt.js'
import { HANDOFF_PLUGIN } from './result.js'

/** Stable snapshot of the complete model-visible surface selected for handoff. */
export interface HandoffSurfaceSnapshot {
  readonly nodes: readonly number[]
  readonly start: number
  readonly end: number
}

/** Raised when the selected context changes before the checkpoint can land. */
export class HandoffSurfaceChangedError extends Error {
  readonly name = 'HandoffSurfaceChangedError'
}

/** Capture the complete non-empty surface that a handoff document describes. */
export function snapshotHandoffSurface(session: Session): HandoffSurfaceSnapshot {
  const nodes = [...session.surface.nodes]
  const start = nodes[0]
  const end = nodes.at(-1)
  if (start === undefined || end === undefined) {
    throw new Error('Nothing to hand off (no messages yet)')
  }
  return { nodes, start, end }
}

/** Replace an unchanged surface with one independently marked handoff checkpoint. */
export function applyHandoffCheckpoint(
  session: Session,
  snapshot: HandoffSurfaceSnapshot,
  document: string,
): number {
  const current = session.surface.nodes
  if (current.length !== snapshot.nodes.length
    || current.some((seq, index) => seq !== snapshot.nodes[index])) {
    throw new HandoffSurfaceChangedError('The conversation changed while the handoff was being prepared')
  }

  const event = session.append('user/message', createUserMessage({
    content: [{ type: 'text', text: wrapHandoffContext(document) }],
    source: {
      kind: 'plugin',
      plugin: HANDOFF_PLUGIN,
      form: 'notice',
      summary: 'Handoff context applied',
    },
  }), {
    surfaceOp: { op: 'replace', start: snapshot.start, end: snapshot.end },
    sourceEventSeqs: [...snapshot.nodes],
  })
  return event.seq
}
