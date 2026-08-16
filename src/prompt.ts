/**
 * Build the oneshot instruction appended after the live conversation prefix.
 * @param focus - optional user focus from `/handoff` arguments.
 * @returns the trailing user-message text.
 */
export function renderHandoffInstruction(focus: string | undefined): string {
  const additional = focus === undefined || focus.length === 0
    ? ''
    : `\n\n<instruction>\nAdditional focus: ${focus}\n</instruction>`
  return `<critical>
Write a handoff document for another instance of yourself.
The handoff MUST be sufficient for seamless continuation without access to this conversation.
Output ONLY the handoff document. No preamble, no commentary, no wrapper text.
</critical>

<instruction>
Capture exact technical state, not abstractions.
- File paths, symbol names, commands run
- Test results, observed failures
- Decisions made
- Partial work affecting the next step
Do NOT call any tool or take any other action.
</instruction>

<output>
Use exactly this structure:

## Goal
[What the user is trying to accomplish]

## Constraints & Preferences
- [Any constraints, preferences, or requirements mentioned]

## Progress
### Done
- [x] [Completed tasks with specifics]

### In Progress
- [ ] [Current work if any]

### Pending
- [ ] [Tasks mentioned but not started]

## Key Decisions
- **[Decision]**: [Rationale]

## Critical Context
- Code snippets, file paths, function/type names, error messages, data essential to continue
- Repository state if relevant

## Next Steps
1. [What should happen next]
</output>${additional}`
}

/**
 * Wrap a generated handoff document as the current session's replacement context.
 * @param document - generated markdown.
 * @returns wrapped context text.
 */
export function wrapHandoffContext(document: string): string {
  return `<handoff-context>\n${document}\n</handoff-context>\n\nThe above handoff document replaces the earlier context in this session. Use it to continue the work seamlessly.`
}
