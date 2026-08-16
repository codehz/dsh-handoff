import { createElement, useState } from 'react'
import type { ClientContext, ConversationNodeDefinition } from '@deepseek-ai/dsh-client-runtime/client'
import type { SessionEvent } from '@deepseek-ai/dsh-session/types'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { extractMarkdownPlainText, MarkdownText } from '@deepseek-ai/dsh-client-ui-primitives'
import { HANDOFF_PLUGIN } from '../result.js'

const CONTEXT_OPEN = '<handoff-context>\n'
const CONTEXT_CLOSE = '\n</handoff-context>'

export interface HandoffCheckpointData {
  readonly seq: number
  readonly time: number
  readonly document: string
  readonly preview: string
}

declare module '@deepseek-ai/dsh-client-ui-conversation/client' {
  interface ChatNodeDataMap {
    /** In-place handoff replacement checkpoint. */
    handoff: HandoffCheckpointData
  }
}

/** Read the raw handoff Markdown from one wrapped replacement event. */
export function handoffDocument(event: SessionEvent): string | undefined {
  if (event.type !== 'user/message'
    || typeof event.surfaceOp !== 'object'
    || event.surfaceOp.op !== 'replace') return undefined
  const source = event.data.source
  if (source.kind !== 'plugin' || source.plugin !== HANDOFF_PLUGIN) return undefined
  const text = event.data.content
    .filter((block): block is Extract<typeof block, { type: 'text' }> => block.type === 'text')
    .map(block => block.text)
    .join('\n')
  if (!text.startsWith(CONTEXT_OPEN)) return undefined
  const close = text.indexOf(CONTEXT_CLOSE, CONTEXT_OPEN.length)
  if (close === -1) return undefined
  return text.slice(CONTEXT_OPEN.length, close)
}

/** Derive a compact one-line label from the handoff Markdown. */
export function handoffPreview(document: string): string {
  const preview = extractMarkdownPlainText(document, { mode: 'first-line' }).trim()
  if (preview.length <= 120) return preview
  return `${preview.slice(0, 119).trimEnd()}…`
}

export const handoffCheckpointDefinition: ConversationNodeDefinition<HandoffCheckpointData> = {
  kind: 'handoff-checkpoint',
  target: 'chat',
  match: (event) => handoffDocument(event) === undefined
    ? null
    : { id: String(event.seq), role: 'start' },
  start: (_context, match) => {
    const document = handoffDocument(match.event)
    if (document === undefined) throw new Error('handoff checkpoint start requires a replacement message')
    return {
      seq: match.event.seq,
      time: match.event.time,
      document,
      preview: handoffPreview(document),
    }
  },
  update: context => context.state,
  buildViewNode: (context) => {
    if (context.state === undefined || context.start === undefined) return null
    return {
      key: context.key,
      kind: 'handoff',
      id: context.id,
      target: 'chat',
      data: context.state,
      anchorSeq: context.state.seq,
      location: context.start.location,
      visibility: 'visible',
    }
  },
}

const CARD_CLASS = 'dsh-handoff-checkpoint'
const CARD_CSS = [
  `.${CARD_CLASS}{box-sizing:border-box;width:min(100%,760px);margin:6px 0;padding:0 12px;border:1px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary)}`,
  `.${CARD_CLASS}__toggle{box-sizing:border-box;width:100%;min-height:44px;display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:8px;padding:8px 0;border:0;background:transparent;color:inherit;text-align:left;cursor:pointer}`,
  `.${CARD_CLASS}__toggle:focus-visible{outline:1.5px solid var(--dsw-alias-state-business-primary);outline-offset:3px;border-radius:5px}`,
  `.${CARD_CLASS}__title{font:600 13px/20px var(--dsw-font-family);white-space:nowrap}`,
  `.${CARD_CLASS}__preview{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-tertiary);font:13px/20px var(--dsw-font-family)}`,
  `.${CARD_CLASS}__chevron{color:var(--dsw-alias-label-tertiary);transition:transform .12s;transform:rotate(-90deg)}`,
  `.${CARD_CLASS}[data-open] .${CARD_CLASS}__chevron{transform:rotate(0)}`,
  `.${CARD_CLASS}__body{max-height:min(60vh,640px);overflow:auto;border-top:1px solid var(--dsw-alias-border-l1);padding:10px 2px 14px;color:var(--dsw-alias-label-secondary)}`,
  `.${CARD_CLASS}__body>div{font-size:14px;line-height:22px}`,
  `@media(max-width:760px){.${CARD_CLASS}{width:100%;padding:0 10px}.${CARD_CLASS}__preview{display:none}}`,
].join('')

let cardCssInstalled = false
function ensureCardCss(): void {
  if (cardCssInstalled || typeof document === 'undefined') return
  cardCssInstalled = true
  const tag = document.createElement('style')
  tag.dataset.pluginCss = CARD_CLASS
  tag.textContent = CARD_CSS
  document.head.appendChild(tag)
}

type HandoffCheckpointCardProps = PropsRuntime<'conversation.chat.node', 'handoff'> & PropsLocale<'handoff'>

function HandoffCheckpointCard({ node, t }: HandoffCheckpointCardProps) {
  const [open, setOpen] = useState(false)
  ensureCardCss()
  const label = open ? t('checkpoint.collapse') : t('checkpoint.expand')
  return createElement('section', {
    className: CARD_CLASS,
    'data-open': open ? '' : undefined,
  },
  createElement('button', {
    type: 'button',
    className: `${CARD_CLASS}__toggle`,
    'aria-expanded': open,
    'aria-label': label,
    title: label,
    onClick: () => { setOpen(value => !value) },
  },
  createElement('span', { className: `${CARD_CLASS}__title` }, t('checkpoint.title')),
  createElement('span', { className: `${CARD_CLASS}__preview` }, node.data.preview || t('checkpoint.fallback')),
  createElement('span', { className: `${CARD_CLASS}__chevron`, 'aria-hidden': true }, '⌄')),
  open
    ? createElement('div', { className: `${CARD_CLASS}__body` },
        createElement(MarkdownText, { text: node.data.document, streaming: false }))
    : null)
}

/** Register the handoff checkpoint classifier and its keyed Chat renderer. */
export function registerHandoffCheckpointCard(ctx: ClientContext): void {
  ctx.effect(
    () => ctx.conversationEvents.register(handoffCheckpointDefinition),
    'handoff: checkpoint conversation node',
  )
  ctx.slots.inject('conversation.chat.node', () => ctx.slots.register({
    name: 'conversation.chat.node',
    key: 'handoff',
    locale: 'handoff',
  }, HandoffCheckpointCard))
}
