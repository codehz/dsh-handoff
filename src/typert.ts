import { handoffDescriptors } from './typert-descriptors.js'

export const TYPERT = {
  package: 'dsh-handoff',
  face: 'host',
  schemas: [],
  invocations: handoffDescriptors,
  model: { services: [], events: [], objects: [] },
} as const

export default TYPERT
