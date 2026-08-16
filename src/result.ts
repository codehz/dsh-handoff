/** Stable success text for an in-place handoff. */
export const HANDOFF_SUCCESS_TEXT = 'Handoff applied to the current session.'

/** Format the command success shown after the replacement checkpoint lands. */
export function formatHandoffSuccess(): string {
  return HANDOFF_SUCCESS_TEXT
}

/** Plugin provenance marker on handoff instructions and replacement checkpoints. */
export const HANDOFF_PLUGIN = 'handoff'
