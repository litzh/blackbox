// Isolated guest code receives only the submitted function and the inputs.
// This module has no dependency on the rule catalog or any stored answer.
import { QuickJS } from 'quickjs-wasi'
import type { Job, Result } from './types.ts'

export async function execute(wasm: BufferSource, job: Job): Promise<Result> {
  const deadline = performance.now() + ('solution' in job ? 1000 : Math.min(job.timeoutMs, 3000))
  const vm = await QuickJS.create({
    wasm,
    memoryLimit: 'solution' in job ? 8 * 1024 * 1024 : Math.min(job.memoryBytes, 32 * 1024 * 1024),
    interruptHandler: () => performance.now() > deadline,
  })
  function run(code: string, limit: number) {
    const handle = vm.evalCode(code)
    try {
      const value = handle.toString()
      if (value.length > limit || performance.now() > deadline) throw Error()
      return value
    } finally {
      handle.dispose()
    }
  }
  try {
    if ('solution' in job) {
      vm.evalCode(job.solution).dispose()
      const outputs = job.inputs.map((input) =>
        run('JSON.stringify(solve(' + JSON.stringify(input) + '))', 2048),
      )
      return { outputs }
    }
    const limit = Math.min(job.maxOutputBytes, 512 * 1024)
    const text = run('JSON.stringify((function() { "use strict";\n' + job.code + '\n})())', limit)
    if (new TextEncoder().encode(text).length > limit) throw Error()
    return { value: JSON.parse(text) }
  } catch {
    // Do not return guest exceptions, which can contain hidden inputs.
    return { error: performance.now() > deadline ? 'timeout' : 'invalid' }
  } finally {
    vm.dispose()
  }
}
