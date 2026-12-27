import url from 'quickjs-wasi/quickjs.wasm?url'
import { execute } from './vm.ts'
import type { Job } from './types.ts'

self.onmessage = async ({ data }: MessageEvent<Job>) => {
  try {
    const wasm = await (await fetch(url)).arrayBuffer()
    self.postMessage(await execute(wasm, data))
  } catch {
    self.postMessage(null)
  }
}
