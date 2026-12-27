import { createJudge } from './check.ts'

export const { checkCode, sandbox } = createJudge(
  (job, signal) =>
    new Promise((resolve, reject) => {
      signal.throwIfAborted()
      const worker = new Worker(new URL('./browser.worker.js', import.meta.url), { type: 'module' })
      const timer = setTimeout(fail, 8000)
      function clear() {
        clearTimeout(timer)
        signal.removeEventListener('abort', fail)
        worker.terminate()
      }
      function fail() {
        clear()
        reject(Error('复测线程异常'))
      }
      signal.addEventListener('abort', fail, { once: true })
      worker.onerror = fail
      worker.onmessage = ({ data }) => {
        if (!data) return fail()
        clear()
        resolve(data)
      }
      try {
        worker.postMessage(job)
      } catch {
        fail()
      }
    }),
)
