import { correct, type Check } from '../protocol.ts'
import type { Example } from '../puzzles.ts'
import type { Execute, JsSandboxExecutor, Result } from './types.ts'

export function compareOutputs(hidden: Example[], result: Result): Check {
  if ('error' in result)
    return {
      passed: 0,
      error:
        result.error === 'timeout'
          ? '程序执行超时'
          : '程序执行失败，请检查语法、solve 函数与返回值',
    }
  if (!('outputs' in result) || result.outputs.length !== hidden.length)
    return { passed: 0, error: '复测结果格式错误' }
  const passed = hidden.filter((t, i) => {
    try {
      return correct(JSON.parse(result.outputs[i]), t.output)
    } catch {
      return false
    }
  }).length
  return { passed }
}

export function createJudge(execute: Execute) {
  const sandbox: JsSandboxExecutor = async (request, signal) => {
    const result = await execute(request, signal)
    if ('value' in result) return { ok: true, value: result.value }
    return {
      ok: false,
      error: 'error' in result && result.error === 'timeout' ? '执行超时' : '执行失败',
    }
  }
  async function checkCode(
    hidden: Example[],
    solution: string,
    signal = new AbortController().signal,
  ): Promise<Check> {
    try {
      const result = await execute({ solution, inputs: hidden.map((t) => t.input) }, signal)
      return compareOutputs(hidden, result)
    } catch {
      return { passed: 0, error: signal.aborted ? '复测已停止' : '复测环境不可用' }
    }
  }
  return { checkCode, sandbox }
}

export type { Result } from './types.ts'
