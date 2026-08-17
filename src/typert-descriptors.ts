import type {
  InvocationDescriptor,
  InvocationParameterDescriptor,
  TypertCodec,
  TypertSchema,
} from '@deepseek-ai/dsh-typert-protocol'
import { handoffSettingsSchema, handoffSettingsViewSchema } from './typert-schema.js'

const jsonParameter = (
  name: string,
  typeSymbol: string,
  schema: TypertSchema,
): InvocationParameterDescriptor => ({
  name,
  wire: name,
  source: 'json',
  codec: { mode: 'strict', typeSymbol, schema },
})

const result = (typeSymbol: string, schema: TypertSchema): TypertCodec => ({
  mode: 'strict',
  typeSymbol,
  schema,
})

const global = (
  method: string,
  parameters: readonly InvocationParameterDescriptor[],
  typeSymbol: string,
  schema: TypertSchema,
): InvocationDescriptor => ({
  id: `dsh-handoff#handoff/${method}`,
  service: 'handoff',
  namespace: 'handoff',
  method,
  invocation: { kind: 'direct' },
  parameters,
  result: result(typeSymbol, schema),
})

export const handoffDescriptors: readonly InvocationDescriptor[] = [
  global('describeSettings', [], 'dsh-handoff#HandoffSettingsView', handoffSettingsViewSchema),
  global(
    'updateSettings',
    [jsonParameter('next', 'dsh-handoff#HandoffSettings', handoffSettingsSchema)],
    'dsh-handoff#HandoffSettingsView',
    handoffSettingsViewSchema,
  ),
]
