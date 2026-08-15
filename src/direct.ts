/** Stable private command argument used by the Web action. */
export const DIRECT_HANDOFF_PREFIX = '--direct-message='

export type HandoffRequest =
  | { readonly kind: 'generate'; readonly focus?: string }
  | { readonly kind: 'direct'; readonly messageId: string }
  | { readonly kind: 'invalid-direct' }

/** Parse the public focus form or the private message-id form. */
export function parseHandoffRequest(rawInput: string): HandoffRequest {
  const input = rawInput.trim()
  if (!input.startsWith(DIRECT_HANDOFF_PREFIX)) {
    return input.length === 0
      ? { kind: 'generate' }
      : { kind: 'generate', focus: input }
  }

  const encoded = input.slice(DIRECT_HANDOFF_PREFIX.length)
  if (encoded.length === 0 || /\s/u.test(encoded)) return { kind: 'invalid-direct' }
  try {
    const messageId = decodeURIComponent(encoded)
    return messageId.length === 0
      ? { kind: 'invalid-direct' }
      : { kind: 'direct', messageId }
  } catch {
    return { kind: 'invalid-direct' }
  }
}

/** Build the command line issued by the per-message Web action. */
export function directHandoffCommand(messageId: string): string {
  return `/handoff ${DIRECT_HANDOFF_PREFIX}${encodeURIComponent(messageId)}`
}
