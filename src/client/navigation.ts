import type { SessionId } from '@deepseek-ai/dsh-client-runtime/client'

/** Minimal session runtime face needed for guarded handoff navigation. */
export interface HandoffNavigationSessions {
  readonly list: {
    getSnapshot(): { readonly current: SessionId | undefined }
  }
  open(id: SessionId): void
}

/** Open the child only while its source is still the user's selected session. */
export function openHandoffChildIfCurrent(
  sessions: HandoffNavigationSessions,
  sourceId: SessionId,
  childId: SessionId,
): boolean {
  if (sessions.list.getSnapshot().current !== sourceId) return false
  sessions.open(childId)
  return true
}
