import { rm } from 'node:fs/promises'

const output = new URL('../lib/', import.meta.url)
await rm(output, { recursive: true, force: true })
