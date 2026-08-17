export const NS = 'handoff' as const

export type HandoffLocaleKey =
  | 'direct.action'
  | 'direct.pending'
  | 'checkpoint.title'
  | 'checkpoint.fallback'
  | 'checkpoint.expand'
  | 'checkpoint.collapse'
  | 'settings.title'
  | 'settings.description'
  | 'settings.maxTokens'
  | 'settings.maxTokensHint'
  | 'settings.transcriptCapChars'
  | 'settings.transcriptCapCharsHint'
  | 'settings.timeoutMs'
  | 'settings.timeoutMsHint'
  | 'settings.expand'
  | 'settings.collapse'
  | 'settings.unsaved'
  | 'settings.readOnly'
  | 'settings.loading'
  | 'settings.unavailable'
  | 'settings.save'
  | 'settings.saving'
  | 'settings.discard'
  | 'settings.saveFailed'
  | 'settings.invalidNumber'

export const en: Record<HandoffLocaleKey, string> = {
  'direct.action': 'Direct handoff',
  'direct.pending': 'Applying handoff',
  'checkpoint.title': 'Handoff context',
  'checkpoint.fallback': 'This session now continues from the handoff document',
  'checkpoint.expand': 'Expand handoff document',
  'checkpoint.collapse': 'Collapse handoff document',
  'settings.title': 'Handoff',
  'settings.description': 'Generation limits for /handoff oneshot documents',
  'settings.maxTokens': 'Max tokens',
  'settings.maxTokensHint': 'Token budget for the oneshot handoff generation (1024–65536).',
  'settings.transcriptCapChars': 'Transcript cap (chars)',
  'settings.transcriptCapCharsHint': 'Max characters of conversation transcript injected into the child prompt.',
  'settings.timeoutMs': 'Timeout (ms)',
  'settings.timeoutMsHint': 'Wall-clock budget for handoff generation before the child is aborted.',
  'settings.expand': 'Expand',
  'settings.collapse': 'Collapse',
  'settings.unsaved': 'Unsaved',
  'settings.readOnly': 'Settings are read-only in this deployment.',
  'settings.loading': 'Loading handoff settings…',
  'settings.unavailable': 'Handoff settings are unavailable.',
  'settings.save': 'Save',
  'settings.saving': 'Saving…',
  'settings.discard': 'Discard',
  'settings.saveFailed': 'Could not save. Check the values and try again.',
  'settings.invalidNumber': 'Enter a whole number in the allowed range.',
}

export const zh: Record<HandoffLocaleKey, string> = {
  'direct.action': '直接 Handoff',
  'direct.pending': '正在应用 Handoff',
  'checkpoint.title': 'Handoff 上下文',
  'checkpoint.fallback': '当前会话已从交接文档接续',
  'checkpoint.expand': '展开 Handoff 文档',
  'checkpoint.collapse': '收起 Handoff 文档',
  'settings.title': 'Handoff',
  'settings.description': '/handoff 一次性生成文档的限额',
  'settings.maxTokens': '最大 token 数',
  'settings.maxTokensHint': '子代理生成交接文档的 token 上限（1024–65536）。',
  'settings.transcriptCapChars': '转录字符上限',
  'settings.transcriptCapCharsHint': '注入子代理提示词的会话转录最大字符数。',
  'settings.timeoutMs': '超时（毫秒）',
  'settings.timeoutMsHint': '生成交接文档的墙钟超时；超时后中止子代理。',
  'settings.expand': '展开',
  'settings.collapse': '折叠',
  'settings.unsaved': '未保存',
  'settings.readOnly': '当前部署中设置为只读。',
  'settings.loading': '正在加载 Handoff 设置…',
  'settings.unavailable': '无法加载 Handoff 设置。',
  'settings.save': '保存',
  'settings.saving': '保存中…',
  'settings.discard': '丢弃',
  'settings.saveFailed': '保存失败，请检查数值后重试。',
  'settings.invalidNumber': '请输入允许范围内的整数。',
}

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    handoff: HandoffLocaleKey
  }
}
