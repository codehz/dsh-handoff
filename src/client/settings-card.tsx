import { createElement, Fragment, useCallback, useEffect, useState } from 'react'
import type { ClientContext } from '@deepseek-ai/dsh-client-runtime/client'
import { IconChevronDownOutline14 } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type { HandoffSettings, HandoffSettingsView } from '../settings-shared.js'
import {
  DEFAULT_MAX_TOKENS,
  DEFAULT_TIMEOUT_MS,
  DEFAULT_TRANSCRIPT_CAP_CHARS,
  MAX_MAX_TOKENS,
  MAX_TIMEOUT_MS,
  MAX_TRANSCRIPT_CAP_CHARS,
  MIN_MAX_TOKENS,
  MIN_TIMEOUT_MS,
  MIN_TRANSCRIPT_CAP_CHARS,
} from '../settings-shared.js'
import type { HandoffLocaleKey } from './locales.js'

// Declared by ui-settings-plugins at runtime; external plugins may register cards
// into this list without depending on that package's client bundle.
declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface SlotMap {
    'settings.plugin.item': { kind: 'list'; scope: 'root'; owner: { children?: never } }
  }
}

export interface HandoffSettingsInjected {
  load(): Promise<HandoffSettingsView>
  save(settings: HandoffSettings): Promise<HandoffSettingsView>
}

export type HandoffSettingsCardProps =
  PropsRuntime<'settings.plugin.item'>
  & PropsLocale<'handoff'>
  & HandoffSettingsInjected

const defaults: HandoffSettings = {
  maxTokens: DEFAULT_MAX_TOKENS,
  transcriptCapChars: DEFAULT_TRANSCRIPT_CAP_CHARS,
  timeoutMs: DEFAULT_TIMEOUT_MS,
}

const CARD = 'dsh-handoff-settings'
const CSS = [
  `.${CARD}{border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-3);border-radius:12px;list-style:none;transition:border-color .16s,background .16s}`,
  `.${CARD}:hover{border-color:var(--dsw-alias-label-dimmed)}`,
  `.${CARD}--open{background:var(--dsw-alias-bg-layer-2);border-color:var(--dsw-alias-label-dimmed)}`,
  `.${CARD}__header{appearance:none;width:100%;font:inherit;color:inherit;text-align:left;cursor:pointer;background:transparent;border:0;border-radius:12px;align-items:center;gap:12px;padding:14px 16px;display:flex}`,
  `.${CARD}__header:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}`,
  `.${CARD}__headText{flex-direction:column;flex:1;gap:4px;min-width:0;display:flex}`,
  `.${CARD}__name{color:var(--dsw-alias-label-primary);font-size:15px;font-weight:600;line-height:1.4}`,
  `.${CARD}__description{color:var(--dsw-alias-label-tertiary);font-size:13px;line-height:1.5}`,
  `.${CARD}__chevron{color:var(--dsw-alias-label-tertiary);flex:none;transition:transform .16s}`,
  `.${CARD}__chevron--open{transform:rotate(180deg)}`,
  `.${CARD}__pending{white-space:nowrap;background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-secondary);border-radius:999px;flex:none;padding:1px 8px;font-size:11px;font-weight:500;line-height:17px}`,
  `.${CARD}__body{border-top:1px solid var(--dsw-alias-border-l2);margin:0 16px;padding-bottom:8px}`,
  `.${CARD}__readOnly{color:var(--dsw-alias-label-tertiary);margin:12px 0 0;font-size:12px;line-height:1.5}`,
  `.${CARD}__status{margin:12px 0 0;color:var(--dsw-alias-label-tertiary);font-size:13px;line-height:1.5}`,
  `.${CARD}__field{flex-direction:column;gap:6px;padding:12px 0;display:flex}`,
  `.${CARD}__field+.${CARD}__field{border-top:1px solid var(--dsw-alias-border-l2)}`,
  `.${CARD}__head{align-items:center;gap:8px;display:flex}`,
  `.${CARD}__label{min-width:0;color:var(--dsw-alias-label-primary);flex:1;font-size:13px;font-weight:500;line-height:1.5}`,
  `.${CARD}__input{border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-3);height:34px;font:inherit;color:var(--dsw-alias-label-primary);border-radius:8px;padding:0 12px;font-size:13px;line-height:1.5}`,
  `.${CARD}__input:focus-visible{border-color:var(--dsw-alias-brand-primary);outline:none}`,
  `.${CARD}__input:disabled{color:var(--dsw-alias-label-tertiary);cursor:default}`,
  `.${CARD}__inputInvalid{border-color:var(--dsw-alias-label-error)}`,
  `.${CARD}__hint{color:var(--dsw-alias-label-tertiary);margin:0;font-size:12px;line-height:1.5}`,
  `.${CARD}__invalid{color:var(--dsw-alias-label-error);margin:0;font-size:12px;line-height:1.5}`,
  `.${CARD}__footer{border-top:1px solid var(--dsw-alias-border-l2);justify-content:flex-end;align-items:center;gap:8px;padding:12px 0 4px;display:flex}`,
  `.${CARD}__failed{min-width:0;color:var(--dsw-alias-label-error);flex:1;margin:0;font-size:12px;line-height:1.5}`,
  `.${CARD}__discard,.${CARD}__save{appearance:none;font:inherit;cursor:pointer;border:1px solid transparent;border-radius:8px;padding:5px 14px;font-size:13px;line-height:1.5}`,
  `.${CARD}__discard{border-color:var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary);background:transparent}`,
  `.${CARD}__discard:hover:not(:disabled){color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-label-dimmed)}`,
  `.${CARD}__save{background:var(--dsw-alias-label-primary);color:var(--dsw-alias-bg-layer-3)}`,
  `.${CARD}__discard:disabled,.${CARD}__save:disabled{opacity:.4;cursor:default}`,
  `.${CARD}__discard:focus-visible,.${CARD}__save:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}`,
].join('')

function ensureCss(): void {
  if (typeof document === 'undefined') return
  let tag = document.querySelector(`style[data-plugin-css="${CARD}"]`) as HTMLStyleElement | null
  if (!tag) {
    tag = document.createElement('style')
    tag.dataset.pluginCss = CARD
    document.head.appendChild(tag)
  }
  tag.textContent = CSS
}

function parseInteger(text: string, min: number, max: number): number | undefined {
  const trimmed = text.trim()
  if (!/^-?\d+$/.test(trimmed)) return undefined
  const value = Number(trimmed)
  if (!Number.isSafeInteger(value) || value < min || value > max) return undefined
  return value
}

function fieldInvalid(text: string, min: number, max: number): boolean {
  return parseInteger(text, min, max) === undefined
}

/** Expandable plugin-configuration card for handoff generation limits. */
export function HandoffSettingsCard(props: HandoffSettingsCardProps) {
  const { load, save, t } = props
  const [open, setOpen] = useState(false)
  const [status, setStatus] = useState<'loading' | 'ready' | 'unavailable'>('loading')
  const [writable, setWritable] = useState(false)
  const [saved, setSaved] = useState<HandoffSettings>(defaults)
  const [maxTokensText, setMaxTokensText] = useState(String(defaults.maxTokens))
  const [transcriptText, setTranscriptText] = useState(String(defaults.transcriptCapChars))
  const [timeoutText, setTimeoutText] = useState(String(defaults.timeoutMs))
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let active = true
    void load().then((view) => {
      if (!active) return
      const { writable: nextWritable, ...value } = view
      setSaved(value)
      setMaxTokensText(String(value.maxTokens))
      setTranscriptText(String(value.transcriptCapChars))
      setTimeoutText(String(value.timeoutMs))
      setWritable(nextWritable)
      setStatus('ready')
    }, () => {
      if (!active) return
      setStatus('unavailable')
    })
    return () => { active = false }
  }, [load])

  const draft: HandoffSettings | undefined = (() => {
    const maxTokens = parseInteger(maxTokensText, MIN_MAX_TOKENS, MAX_MAX_TOKENS)
    const transcriptCapChars = parseInteger(transcriptText, MIN_TRANSCRIPT_CAP_CHARS, MAX_TRANSCRIPT_CAP_CHARS)
    const timeoutMs = parseInteger(timeoutText, MIN_TIMEOUT_MS, MAX_TIMEOUT_MS)
    if (maxTokens === undefined || transcriptCapChars === undefined || timeoutMs === undefined) return undefined
    return { maxTokens, transcriptCapChars, timeoutMs }
  })()

  const invalid = draft === undefined
    || fieldInvalid(maxTokensText, MIN_MAX_TOKENS, MAX_MAX_TOKENS)
    || fieldInvalid(transcriptText, MIN_TRANSCRIPT_CAP_CHARS, MAX_TRANSCRIPT_CAP_CHARS)
    || fieldInvalid(timeoutText, MIN_TIMEOUT_MS, MAX_TIMEOUT_MS)
  const dirty = draft === undefined
    || draft.maxTokens !== saved.maxTokens
    || draft.transcriptCapChars !== saved.transcriptCapChars
    || draft.timeoutMs !== saved.timeoutMs
    || maxTokensText.trim() !== String(saved.maxTokens)
    || transcriptText.trim() !== String(saved.transcriptCapChars)
    || timeoutText.trim() !== String(saved.timeoutMs)

  const onDiscard = useCallback(() => {
    setMaxTokensText(String(saved.maxTokens))
    setTranscriptText(String(saved.transcriptCapChars))
    setTimeoutText(String(saved.timeoutMs))
    setFailed(false)
  }, [saved])

  const onSave = useCallback(async () => {
    if (!writable || saving || draft === undefined || invalid) return
    setSaving(true)
    setFailed(false)
    try {
      const view = await save(draft)
      const { writable: nextWritable, ...value } = view
      setSaved(value)
      setMaxTokensText(String(value.maxTokens))
      setTranscriptText(String(value.transcriptCapChars))
      setTimeoutText(String(value.timeoutMs))
      setWritable(nextWritable)
    } catch {
      setFailed(true)
    } finally {
      setSaving(false)
    }
  }, [draft, invalid, save, saving, writable])

  ensureCss()
  const title = t('settings.title')
  return createElement('li', {
    className: `${CARD}${open ? ` ${CARD}--open` : ''}`,
  },
  createElement('button', {
    type: 'button',
    className: `${CARD}__header`,
    'aria-expanded': open,
    'aria-label': `${t(open ? 'settings.collapse' : 'settings.expand')}: ${title}`,
    onClick: () => { setOpen(value => !value) },
  },
  createElement('span', { className: `${CARD}__headText` },
    createElement('span', { className: `${CARD}__name` }, title),
    createElement('span', { className: `${CARD}__description` }, t('settings.description')),
  ),
  dirty && status === 'ready'
    ? createElement('span', { className: `${CARD}__pending` }, t('settings.unsaved'))
    : null,
  createElement(IconChevronDownOutline14, {
    className: `${CARD}__chevron${open ? ` ${CARD}__chevron--open` : ''}`,
  })),
  open
    ? createElement('div', { className: `${CARD}__body` },
        status === 'loading'
          ? createElement('p', { className: `${CARD}__status` }, t('settings.loading'))
          : null,
        status === 'unavailable'
          ? createElement('p', { className: `${CARD}__failed`, role: 'status' }, t('settings.unavailable'))
          : null,
        status === 'ready'
          ? createElement(SettingsForm, {
              t,
              writable,
              saving,
              failed,
              maxTokensText,
              transcriptText,
              timeoutText,
              dirty,
              invalid,
              setMaxTokensText: (text: string) => { setMaxTokensText(text); setFailed(false) },
              setTranscriptText: (text: string) => { setTranscriptText(text); setFailed(false) },
              setTimeoutText: (text: string) => { setTimeoutText(text); setFailed(false) },
              onDiscard,
              onSave: () => { void onSave() },
            })
          : null)
    : null)
}

interface SettingsFormProps {
  t: (key: HandoffLocaleKey) => string
  writable: boolean
  saving: boolean
  failed: boolean
  maxTokensText: string
  transcriptText: string
  timeoutText: string
  dirty: boolean
  invalid: boolean
  setMaxTokensText: (text: string) => void
  setTranscriptText: (text: string) => void
  setTimeoutText: (text: string) => void
  onDiscard: () => void
  onSave: () => void
}

function SettingsForm(props: SettingsFormProps) {
  const disabled = !props.writable || props.saving
  return createElement(Fragment, null,
    !props.writable
      ? createElement('p', { className: `${CARD}__readOnly`, role: 'status' }, props.t('settings.readOnly'))
      : null,
    createElement(NumberField, {
      id: 'dsh-handoff-max-tokens',
      label: props.t('settings.maxTokens'),
      hint: props.t('settings.maxTokensHint'),
      invalidLabel: props.t('settings.invalidNumber'),
      text: props.maxTokensText,
      min: MIN_MAX_TOKENS,
      max: MAX_MAX_TOKENS,
      disabled,
      onEdit: props.setMaxTokensText,
    }),
    createElement(NumberField, {
      id: 'dsh-handoff-transcript-cap',
      label: props.t('settings.transcriptCapChars'),
      hint: props.t('settings.transcriptCapCharsHint'),
      invalidLabel: props.t('settings.invalidNumber'),
      text: props.transcriptText,
      min: MIN_TRANSCRIPT_CAP_CHARS,
      max: MAX_TRANSCRIPT_CAP_CHARS,
      disabled,
      onEdit: props.setTranscriptText,
    }),
    createElement(NumberField, {
      id: 'dsh-handoff-timeout',
      label: props.t('settings.timeoutMs'),
      hint: props.t('settings.timeoutMsHint'),
      invalidLabel: props.t('settings.invalidNumber'),
      text: props.timeoutText,
      min: MIN_TIMEOUT_MS,
      max: MAX_TIMEOUT_MS,
      disabled,
      onEdit: props.setTimeoutText,
    }),
    createElement('div', { className: `${CARD}__footer` },
      props.failed
        ? createElement('p', { className: `${CARD}__failed`, role: 'status' }, props.t('settings.saveFailed'))
        : null,
      createElement('button', {
        type: 'button',
        className: `${CARD}__discard`,
        disabled: !props.dirty || props.saving,
        onClick: props.onDiscard,
      }, props.t('settings.discard')),
      createElement('button', {
        type: 'button',
        className: `${CARD}__save`,
        disabled: !props.writable || !props.dirty || props.saving || props.invalid,
        onClick: props.onSave,
      }, props.t(props.saving ? 'settings.saving' : 'settings.save')),
    ),
  )
}

function NumberField(props: {
  id: string
  label: string
  hint: string
  invalidLabel: string
  text: string
  min: number
  max: number
  disabled: boolean
  onEdit: (text: string) => void
}) {
  const invalid = fieldInvalid(props.text, props.min, props.max)
  return createElement('div', { className: `${CARD}__field` },
    createElement('div', { className: `${CARD}__head` },
      createElement('label', { className: `${CARD}__label`, htmlFor: props.id }, props.label),
    ),
    createElement('input', {
      id: props.id,
      className: invalid ? `${CARD}__input ${CARD}__inputInvalid` : `${CARD}__input`,
      type: 'text',
      inputMode: 'numeric',
      value: props.text,
      disabled: props.disabled,
      'aria-invalid': invalid || undefined,
      onChange: (event: { target: { value: string } }) => { props.onEdit(event.target.value) },
    }),
    createElement('p', { className: invalid ? `${CARD}__invalid` : `${CARD}__hint` },
      invalid ? props.invalidLabel : props.hint),
  )
}

/** Register the handoff card under Plugins → Plugin configuration. */
export function registerHandoffSettingsCard(
  ctx: ClientContext,
  options: HandoffSettingsInjected,
): void {
  ctx.slots.inject('settings.plugin.item', () => ctx.slots.register({
    name: 'settings.plugin.item',
    id: 'handoff',
    order: 40,
    locale: 'handoff',
    inject: () => options,
  }, HandoffSettingsCard))
}
