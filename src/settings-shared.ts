/** Shared handoff settings types and limits (safe for host and client). */

export const DEFAULT_MAX_TOKENS = 8192
export const DEFAULT_TRANSCRIPT_CAP_CHARS = 120_000
export const DEFAULT_TIMEOUT_MS = 600_000

export const MIN_MAX_TOKENS = 1024
export const MAX_MAX_TOKENS = 65_536
export const MIN_TRANSCRIPT_CAP_CHARS = 4_000
export const MAX_TRANSCRIPT_CAP_CHARS = 2_000_000
export const MIN_TIMEOUT_MS = 30_000
export const MAX_TIMEOUT_MS = 3_600_000

/** Plugin config / settings section fields. */
export interface HandoffSettings {
  /** Generation cap for the oneshot handoff request. */
  maxTokens: number
  /** Max characters of role-labeled transcript injected into the child prompt. */
  transcriptCapChars: number
  /** Wall-clock budget for the oneshot spawn generation. */
  timeoutMs: number
  /**
   * Optional provider route for oneshot generation. Must be paired with
   * {@link model}; when both are absent the parent session route is used.
   */
  provider?: string
  /**
   * Optional model id for oneshot generation. Must be paired with
   * {@link provider}; when both are absent the parent session route is used.
   */
  model?: string
}

/** Optional composition entry shape (pre-defaulting). */
export interface HandoffConfig {
  maxTokens?: number
  transcriptCapChars?: number
  timeoutMs?: number
  provider?: string
  model?: string
}

/** Browser-facing view, including whether the Host document accepts writes. */
export interface HandoffSettingsView extends HandoffSettings {
  writable: boolean
}
