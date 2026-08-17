import { z } from 'zod'
import {
  MAX_MAX_TOKENS,
  MAX_TIMEOUT_MS,
  MAX_TRANSCRIPT_CAP_CHARS,
  MIN_MAX_TOKENS,
  MIN_TIMEOUT_MS,
  MIN_TRANSCRIPT_CAP_CHARS,
} from './settings-shared.js'

const routeField = z.string().trim().min(1).optional()

const settingsFields = {
  maxTokens: z.number().int().min(MIN_MAX_TOKENS).max(MAX_MAX_TOKENS),
  transcriptCapChars: z.number().int().min(MIN_TRANSCRIPT_CAP_CHARS).max(MAX_TRANSCRIPT_CAP_CHARS),
  timeoutMs: z.number().int().min(MIN_TIMEOUT_MS).max(MAX_TIMEOUT_MS),
  provider: routeField,
  model: routeField,
} as const

export const handoffSettingsSchema = z.object(settingsFields).readonly().superRefine((value, ctx) => {
  const hasProvider = value.provider !== undefined
  const hasModel = value.model !== undefined
  if (hasProvider !== hasModel) {
    ctx.addIssue({
      code: 'custom',
      message: 'provider and model must be supplied together',
      path: hasProvider ? ['model'] : ['provider'],
    })
  }
})

export const handoffSettingsViewSchema = z.object({
  ...settingsFields,
  writable: z.boolean(),
}).readonly().superRefine((value, ctx) => {
  const hasProvider = value.provider !== undefined
  const hasModel = value.model !== undefined
  if (hasProvider !== hasModel) {
    ctx.addIssue({
      code: 'custom',
      message: 'provider and model must be supplied together',
      path: hasProvider ? ['model'] : ['provider'],
    })
  }
})
