import { readFileSync } from 'node:fs'
import { json } from 'node:stream/consumers'
import { execute } from './vm.ts'
import type { Job } from './types.ts'

const job = (await json(process.stdin)) as Job
const wasm = readFileSync(new URL(import.meta.resolve('quickjs-wasi/quickjs.wasm')))
process.stdout.write(JSON.stringify(await execute(wasm, job)))
