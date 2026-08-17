import type { RemoteResult, TypertRemoteContribution } from '@deepseek-ai/dsh-typert-protocol'
import type { HandoffSettings, HandoffSettingsView } from './settings-shared.js'
import { handoffDescriptors } from './typert-descriptors.js'

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface TypertRemoteNamespaceMap {
    handoff: {
      describeSettings: () => Promise<RemoteResult<HandoffSettingsView>>
      updateSettings: (next: HandoffSettings) => Promise<RemoteResult<HandoffSettingsView>>
    }
  }
  interface TypertRemoteMap {
    'handoff/describeSettings': () => Promise<RemoteResult<HandoffSettingsView>>
    'handoff/updateSettings': (next: HandoffSettings) => Promise<RemoteResult<HandoffSettingsView>>
  }
}

export const TYPERT_REMOTE: TypertRemoteContribution = {
  package: 'dsh-handoff',
  descriptors: handoffDescriptors,
}

export default TYPERT_REMOTE
