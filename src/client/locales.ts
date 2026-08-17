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
  | 'settings.model'
  | 'settings.modelHint'
  | 'settings.modelSession'
  | 'settings.modelCustom'
  | 'settings.provider'
  | 'settings.providerHint'
  | 'settings.modelId'
  | 'settings.modelIdHint'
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
  | 'settings.invalidRoute'

export const en: Record<HandoffLocaleKey, string> = {
  'direct.action': 'Direct handoff',
  'direct.pending': 'Applying handoff',
  'checkpoint.title': 'Handoff context',
  'checkpoint.fallback': 'This session now continues from the handoff document',
  'checkpoint.expand': 'Expand handoff document',
  'checkpoint.collapse': 'Collapse handoff document',
  'settings.title': 'Handoff',
  'settings.description': 'Model and generation limits for /handoff oneshot documents',
  'settings.model': 'Model',
  'settings.modelHint': 'Oneshot generation route. Session model follows the parent conversation.',
  'settings.modelSession': 'Session model (default)',
  'settings.modelCustom': 'Custom provider / model…',
  'settings.provider': 'Provider',
  'settings.providerHint': 'Registered provider route (for example deepseek-official).',
  'settings.modelId': 'Model id',
  'settings.modelIdHint': 'Provider-owned model id for oneshot handoff generation.',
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
  'settings.invalidRoute': 'Provider and model must both be set, or both left empty.',
}

export const zh: Record<HandoffLocaleKey, string> = {
  'direct.action': '直接 Handoff',
  'direct.pending': '正在应用 Handoff',
  'checkpoint.title': 'Handoff 上下文',
  'checkpoint.fallback': '当前会话已从交接文档接续',
  'checkpoint.expand': '展开 Handoff 文档',
  'checkpoint.collapse': '收起 Handoff 文档',
  'settings.title': 'Handoff',
  'settings.description': '/handoff 一次性生成所用的模型与限额',
  'settings.model': '模型',
  'settings.modelHint': '一次性生成使用的模型路由。会话模型跟随当前会话。',
  'settings.modelSession': '会话模型（默认）',
  'settings.modelCustom': '自定义 provider / model…',
  'settings.provider': 'Provider',
  'settings.providerHint': '已注册的 provider 路由（例如 deepseek-official）。',
  'settings.modelId': '模型 ID',
  'settings.modelIdHint': '一次性生成交接文档使用的模型 ID。',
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
  'settings.invalidRoute': 'Provider 与 model 必须同时填写，或都留空。',
}

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    handoff: HandoffLocaleKey
  }
}
