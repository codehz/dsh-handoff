/**
 * Build the oneshot instruction for the handoff spawn child.
 * @param focus - optional user focus from `/handoff` arguments.
 * @returns the instruction portion of the child prompt.
 */
export function renderHandoffInstruction(focus: string | undefined): string {
  const additional = focus === undefined || focus.length === 0
    ? ''
    : `\n\nAdditional focus from the operator:\n${focus}`
  return `Write a handoff document for another instance of yourself.
The handoff MUST be sufficient for seamless continuation without access to this conversation.
Fill every structured field with exact technical state, not abstractions:
- File paths, symbol names, commands run
- Test results, observed failures
- Decisions made and why
- Partial work affecting the next step

Do NOT call any tool or take any other action.
Do NOT invent facts that are not supported by the transcript.

Pending notices are part of the current technical state. Incorporate their factual outcomes into progress, criticalContext, decisions, or nextSteps as appropriate. Do not omit them merely because they are outside the conversation surface.

Field guidance:
- goal: what the user is trying to accomplish
- constraints: constraints, preferences, or requirements mentioned
- progress.done / progress.inProgress / progress.pending: concrete task bullets
- decisions: decision + rationale pairs
- criticalContext: paths, symbols, errors, snippets, and other essentials
- nextSteps: ordered actions the next instance should take${additional}`
}

/**
 * Assemble the full spawn-child prompt: instruction + optional focus + transcript.
 * @param focus - optional `/handoff` focus text.
 * @param transcript - role-labeled conversation text (already capped).
 * @returns prompt body for the oneshot child user message.
 */
export function buildHandoffPrompt(focus: string | undefined, transcript: string): string {
  return `${renderHandoffInstruction(focus)}

## Conversation transcript
${transcript}`
}

/**
 * Wrap a generated handoff document as the current session's replacement context.
 * @param document - generated markdown.
 * @returns wrapped context text.
 */
export function wrapHandoffContext(document: string): string {
  return `<handoff-context>\n${document}\n</handoff-context>\n\nThe above handoff document replaces the earlier context in this session. Use it to continue the work seamlessly.`
}
