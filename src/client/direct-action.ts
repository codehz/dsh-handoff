import { createElement, useCallback, useState } from 'react'
import type {
  AssistantMessageNode,
  ClientContext,
  CommandNode,
  ConversationSnapshot,
  SessionFace,
  SessionId,
} from '@deepseek-ai/dsh-client-runtime/client'
import type {
  InjectFace,
  PropsLocale,
  PropsRuntime,
} from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-commands/client'
import { directHandoffCommand } from '../direct.js'

export type HandoffLocaleKey =
  | 'direct.action'
  | 'direct.pending'
  | 'checkpoint.title'
  | 'checkpoint.fallback'
  | 'checkpoint.expand'
  | 'checkpoint.collapse'

const zh: Record<HandoffLocaleKey, string> = {
  'direct.action': '直接 Handoff',
  'direct.pending': '正在应用 Handoff',
  'checkpoint.title': 'Handoff 上下文',
  'checkpoint.fallback': '当前会话已从交接文档接续',
  'checkpoint.expand': '展开 Handoff 文档',
  'checkpoint.collapse': '收起 Handoff 文档',
}

const en: Record<HandoffLocaleKey, string> = {
  'direct.action': 'Direct handoff',
  'direct.pending': 'Applying handoff',
  'checkpoint.title': 'Handoff context',
  'checkpoint.fallback': 'This session now continues from the handoff document',
  'checkpoint.expand': 'Expand handoff document',
  'checkpoint.collapse': 'Collapse handoff document',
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

/** Outgoing-from-box glyph: replace this session context with the selected reply. */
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

const LATER_TRANSCRIPT_KINDS = new Set([
  'tool-result',
  'turn-error',
  'model-retry',
  'turn-max-tokens',
])

function hasVisibleText(node: AssistantMessageNode): boolean {
  return node.blocks.some(block => block.kind === 'text' && block.text.trim().length > 0)
}

/**
 * Whether this finalized assistant is a turn-tail direct-handoff target.
 * Matches fork's clickable rule: last assistant of its turn, visible text, nothing after it.
 */
export function isDirectHandoffMessage(
  snapshot: ConversationSnapshot,
  messageId: DirectMessageId,
): boolean {
  let target: AssistantMessageNode | undefined
  let lastInTurn: AssistantMessageNode | undefined
  let targetIndex = -1
  for (let index = 0; index < snapshot.nodes.length; index += 1) {
    const node = snapshot.nodes[index]
    if (node?.kind !== 'assistant') continue
    if (node.messageId === messageId) {
      target = node
      targetIndex = index
    }
    if (target !== undefined && node.turn === target.turn) lastInTurn = node
  }
  if (target === undefined || lastInTurn !== target || target.interrupted === true) return false
  if (!hasVisibleText(target)) return false

  for (let index = targetIndex + 1; index < snapshot.nodes.length; index += 1) {
    const node = snapshot.nodes[index]
    if (node === undefined) continue
    if (node.kind === 'assistant' && node.turn > target.turn) return true
    if (node.kind === 'user') return true
    if (LATER_TRANSCRIPT_KINDS.has(node.kind)) return false
  }
  return true
}

type SettledCommandOutcome = NonNullable<CommandNode['outcome']>

/** Find this button's newly settled command without relying on command/executed. */
export function directHandoffOutcome(
  snapshot: ConversationSnapshot,
  line: string,
  afterSeq: number,
): SettledCommandOutcome | undefined {
  const args = line.slice('/handoff'.length).trim()
  for (const node of snapshot.nodes) {
    if (node.kind !== 'command' || node.seq <= afterSeq) continue
    if (node.name !== 'handoff' || node.args?.trim() !== args) continue
    if (node.outcome !== null) return node.outcome
  }
  return undefined
}

function latestNodeSeq(snapshot: ConversationSnapshot): number {
  let latest = -1
  for (const node of snapshot.nodes) latest = Math.max(latest, node.seq)
  return latest
}

export async function runDirectHandoff(
  session: SessionFace,
  line: string,
): Promise<void> {
  const afterSeq = latestNodeSeq(session.getSnapshot())
  let settle!: (outcome: SettledCommandOutcome) => void
  const settled = new Promise<SettledCommandOutcome>((resolve) => { settle = resolve })
  const inspect = (): void => {
    const outcome = directHandoffOutcome(session.getSnapshot(), line, afterSeq)
    if (outcome !== undefined) settle(outcome)
  }
  const unsubscribe = session.subscribe(inspect)

  try {
    const admission = await session.command(line)
    if (!admission.ok) throw new Error(`Direct handoff command failed: ${admission.error.message}`)
    if (!admission.value.matched) throw new Error('Direct handoff command is unavailable')
    inspect()

    const outcome = await settled
    if (outcome.kind !== 'success') {
      throw new Error(outcome.text ?? 'Direct handoff failed')
    }
    return
  } finally {
    unsubscribe()
  }
}

function DirectHandoffAction({ messageId, useSession, runDirect, t }: DirectActionProps) {
  const active = useSession(snapshot => isDirectHandoffMessage(snapshot, messageId))
  const [pending, setPending] = useState(false)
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

/** Register locale copy and the per-turn-tail action contribution. */
export function registerDirectHandoffAction(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register('handoff', { zh, en }), 'handoff: client dictionaries')
  ctx.slots.inject('conversation.chat.assistant-actions', () => ctx.slots.register({
    name: 'conversation.chat.assistant-actions',
    id: 'handoff-direct',
    order: 20,
    locale: 'handoff',
    inject: (sessionId: SessionId) => ({
      runDirect: async (messageId: DirectMessageId): Promise<void> => {
        // Keep compatibility with rc.6's narrow SessionStore declaration; the
        // live runtime exposes the stable binding/session command and open faces.
        const sessions = ctx.sessions as unknown as {
          binding(id: SessionId): { session: SessionFace } | undefined
        }
        const session = sessions.binding(sessionId)?.session
        if (session === undefined) throw new Error('Handoff session is unavailable')
        await runDirectHandoff(
          session,
          directHandoffCommand(String(messageId)),
        )
      },
    }),
  }, DirectHandoffAction))
}
