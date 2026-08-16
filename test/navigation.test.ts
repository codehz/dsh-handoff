import { describe, expect, test } from 'bun:test'
import type { SessionId } from '@deepseek-ai/dsh-client-runtime/client'
import {
  type HandoffNavigationSessions,
  openHandoffChildIfCurrent,
} from '../src/client/navigation.js'

function id(value: string): SessionId {
  return value as SessionId
}

function sessions(current: SessionId | undefined): {
  runtime: HandoffNavigationSessions
  opened: SessionId[]
} {
  const opened: SessionId[] = []
  return {
    opened,
    runtime: {
      list: { getSnapshot: () => ({ current }) },
      open: childId => { opened.push(childId) },
    },
  }
}

describe('handoff session navigation', () => {
  test('opens the child while the source session remains selected', () => {
    const sourceId = id('source')
    const childId = id('child')
    const { runtime, opened } = sessions(sourceId)

    expect(openHandoffChildIfCurrent(runtime, sourceId, childId)).toBe(true)
    expect(opened).toEqual([childId])
  })

  test('does not interrupt a user who switched to another session', () => {
    const sourceId = id('source')
    const { runtime, opened } = sessions(id('other'))

    expect(openHandoffChildIfCurrent(runtime, sourceId, id('child'))).toBe(false)
    expect(opened).toEqual([])
  })

  test('does not open from the no-session view', () => {
    const { runtime, opened } = sessions(undefined)

    expect(openHandoffChildIfCurrent(runtime, id('source'), id('child'))).toBe(false)
    expect(opened).toEqual([])
  })
})
