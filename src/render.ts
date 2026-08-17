/**
 * Render a validated structured handoff payload as the markdown checkpoint body.
 * @module dsh-handoff/render
 */
import type { HandoffStructuredOutput } from './schema.js'

function bulletList(items: readonly string[], empty: string): string {
  if (items.length === 0) return `- ${empty}`
  return items.map(item => `- ${item}`).join('\n')
}

function taskList(items: readonly string[], checked: boolean, empty: string): string {
  if (items.length === 0) return `- [${checked ? 'x' : ' '}] ${empty}`
  const mark = checked ? 'x' : ' '
  return items.map(item => `- [${mark}] ${item}`).join('\n')
}

/**
 * Convert structured handoff fields into the stable markdown section layout.
 * @param structured - validated spawn child output.
 * @returns non-empty markdown document body (without the outer handoff wrapper).
 */
export function renderHandoffDocument(structured: HandoffStructuredOutput): string {
  const constraints = bulletList(structured.constraints, 'None noted')
  const done = taskList(structured.progress.done, true, 'None')
  const inProgress = taskList(structured.progress.inProgress, false, 'None')
  const pending = taskList(structured.progress.pending, false, 'None')

  const decisions = structured.decisions.length === 0
    ? '- None noted'
    : structured.decisions
      .map(entry => `- **${entry.decision}**: ${entry.rationale}`)
      .join('\n')

  const critical = bulletList(structured.criticalContext, 'None noted')

  const nextSteps = structured.nextSteps.length === 0
    ? '1. Continue from the current state'
    : structured.nextSteps
      .map((step, index) => `${index + 1}. ${step}`)
      .join('\n')

  return [
    '## Goal',
    structured.goal.trim(),
    '',
    '## Constraints & Preferences',
    constraints,
    '',
    '## Progress',
    '### Done',
    done,
    '',
    '### In Progress',
    inProgress,
    '',
    '### Pending',
    pending,
    '',
    '## Key Decisions',
    decisions,
    '',
    '## Critical Context',
    critical,
    '',
    '## Next Steps',
    nextSteps,
  ].join('\n')
}
