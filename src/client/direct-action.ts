import { createElement, useCallback, useState } from 'react'
import type {
  AssistantMessageNode,
  ClientContext,
  ConversationSnapshot,
  SessionId,
} from '@deepseek-ai/dsh-client-runtime/client'
import type {
  InjectFace,
  PropsLocale,
  PropsRuntime,
} from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import { directHandoffCommand } from '../direct.js'

export type HandoffLocaleKey =
  | 'direct.action'
  | 'direct.pending'

const zh: Record<HandoffLocaleKey, string> = {
  'direct.action': '直接 Handoff',
  'direct.pending': '正在创建 Handoff',
}

const en: Record<HandoffLocaleKey, string> = {
  'direct.action': 'Direct handoff',
  'direct.pending': 'Creating handoff',
}

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    handoff: HandoffLocaleKey
  }
}

type DirectMessageId = NonNullable<AssistantMessageNode['messageId']>

interface DirectActionInjected {
  runDirect(messageId: DirectMessageId): Promise<void>
}

type DirectActionProps = PropsRuntime<'conversation.chat.assistant-actions'>
  & InjectFace<DirectActionInjected>
  & PropsLocale<'handoff'>

/** Return the latest finalized model message only when it has visible text. */
export function latestDirectMessageId(snapshot: ConversationSnapshot): DirectMessageId | undefined {
  for (let index = snapshot.nodes.length - 1; index >= 0; index -= 1) {
    const node = snapshot.nodes[index]
    if (node?.kind !== 'assistant') continue
    if (node.messageId === undefined || node.interrupted === true) return undefined
    const hasText = node.blocks.some(block => block.kind === 'text' && block.text.trim().length > 0)
    return hasText ? node.messageId : undefined
  }
  return undefined
}

function DirectHandoffAction({ messageId, useSession, runDirect, t }: DirectActionProps) {
  const latestMessageId = useSession(latestDirectMessageId)
  const [pending, setPending] = useState(false)
  const active = latestMessageId === messageId
  const label = pending ? t('direct.pending') : t('direct.action')

  const onClick = useCallback(() => {
    if (!active || pending) return
    setPending(true)
    void runDirect(messageId).finally(() => { setPending(false) })
  }, [active, messageId, pending, runDirect])

  if (!active) return null
  return createElement('button', {
    type: 'button',
    disabled: pending,
    title: label,
    'aria-label': label,
    onClick,
    style: {
      minHeight: 24,
      padding: '2px 7px',
      border: '1px solid var(--dsw-color-border-subtle, currentColor)',
      borderRadius: 6,
      background: 'transparent',
      color: 'inherit',
      cursor: pending ? 'wait' : 'pointer',
      font: 'inherit',
      fontSize: 12,
      opacity: pending ? 0.6 : 0.8,
    },
  }, label)
}

/** Register locale copy and the latest-assistant action contribution. */
export function registerDirectHandoffAction(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register('handoff', { zh, en }), 'handoff: client dictionaries')
  ctx.slots.inject('conversation.chat.assistant-actions', () => ctx.slots.register({
    name: 'conversation.chat.assistant-actions',
    id: 'handoff-direct',
    order: 20,
    locale: 'handoff',
    inject: (sessionId: SessionId) => ({
      runDirect: async (messageId: DirectMessageId): Promise<void> => {
        // Keep this plugin compatible with the narrow SessionStore declaration
        // shipped by older rc.6 client type bundles; the live runtime exposes
        // the stable binding/session command face.
        const sessions = ctx.sessions as unknown as {
          binding(id: SessionId): { session: { command(line: string): Promise<unknown> } } | undefined
        }
        const session = sessions.binding(sessionId)?.session
        if (session === undefined) throw new Error('Handoff session is unavailable')
        await session.command(directHandoffCommand(String(messageId)))
      },
    }),
  }, DirectHandoffAction))
}
