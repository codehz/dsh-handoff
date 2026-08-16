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

const ACTION_CLASS = 'dsh-handoff-direct-action'
const ACTION_CSS = [
  `.${ACTION_CLASS}{width:28px;height:28px;color:var(--dsw-alias-label-tertiary);cursor:pointer;background:transparent;border:none;border-radius:28px;justify-content:center;align-items:center;padding:6px;display:inline-flex}`,
  `.${ACTION_CLASS}:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary)}`,
  `.${ACTION_CLASS}:disabled{cursor:default;opacity:.4}`,
  `.${ACTION_CLASS}:disabled:hover{background:transparent;color:var(--dsw-alias-label-tertiary)}`,
].join('')

let actionCssInstalled = false

/** Install the IconActions-matching chrome once for the Web document. */
function ensureActionCss(): void {
  if (actionCssInstalled || typeof document === 'undefined') return
  actionCssInstalled = true
  const tag = document.createElement('style')
  tag.dataset.pluginCss = ACTION_CLASS
  tag.textContent = ACTION_CSS
  document.head.appendChild(tag)
}

/** Outgoing-from-box glyph: pass this reply into a new session. */
function HandoffIcon() {
  return createElement('svg', {
    width: 16,
    height: 16,
    viewBox: '0 0 16 16',
    fill: 'none',
    xmlns: 'http://www.w3.org/2000/svg',
    'aria-hidden': true,
  }, createElement('path', {
    fill: 'currentColor',
    fillRule: 'evenodd',
    clipRule: 'evenodd',
    d: 'M2.25 3.15c0-.72.58-1.3 1.3-1.3h5.05v1.35H3.6v9.6h8.8V8.9h1.35v3.9c0 .72-.58 1.3-1.3 1.3H3.55c-.72 0-1.3-.58-1.3-1.3V3.15Zm7.2-1.4h4.95v4.95h-1.35V4.06L7.9 8.2 6.94 7.25l5.16-5.15H9.45V1.75Z',
  }))
}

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
  ensureActionCss()
  return createElement('button', {
    type: 'button',
    className: ACTION_CLASS,
    disabled: pending,
    title: label,
    'aria-label': label,
    onClick,
  }, createElement(HandoffIcon))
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
