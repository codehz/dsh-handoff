/** Stable success text prefix used by the host command and the Web client. */
export const HANDOFF_SUCCESS_PREFIX = 'Handoff started in session '

/**
 * Format the command success text that the Web client parses to switch sessions.
 * @param sessionId - newly created child session id.
 * @returns human-readable success text carrying the id.
 */
export function formatHandoffSuccess(sessionId: string): string {
  return `${HANDOFF_SUCCESS_PREFIX}${sessionId}`
}

/**
 * Extract a child session id from a `/handoff` success result.
 * @param text - command result text.
 * @returns the session id, or undefined when the text is not a handoff success.
 */
export function parseHandoffSessionId(text: string | undefined): string | undefined {
  if (text === undefined || !text.startsWith(HANDOFF_SUCCESS_PREFIX)) return undefined
  const rest = text.slice(HANDOFF_SUCCESS_PREFIX.length).trim()
  const token = rest.split(/\s/u)[0]
  if (token === undefined || token.length === 0) return undefined
  return token.endsWith('.') ? token.slice(0, -1) : token
}

/** Plugin provenance marker on the injected handoff user message. */
export const HANDOFF_PLUGIN = 'handoff'
