import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'
import { createJudge } from './check.ts'

const worker = fileURLToPath(new URL('./worker.js', import.meta.url))
const runtime = dirname(fileURLToPath(import.meta.resolve('quickjs-wasi/package.json')))

export const { checkCode, sandbox } = createJudge(async (job, signal) => {
  signal.throwIfAborted()
  const task = promisify(execFile)(
    process.execPath,
    [
      '--permission',
      '--allow-fs-read=' + worker,
      '--allow-fs-read=' + fileURLToPath(new URL('./vm.js', import.meta.url)),
      '--allow-fs-read=' + runtime,
      '--max-old-space-size=128',
      worker,
    ],
    { signal, timeout: 8000, killSignal: 'SIGKILL', maxBuffer: 2 * 1024 * 1024, env: {} },
  )
  task.child.stdin?.on('error', () => {}).end(JSON.stringify(job))
  return JSON.parse((await task).stdout)
})
