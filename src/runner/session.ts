import { ensure } from '../common.ts'
import {
  advance,
  decode,
  fresh,
  needsQuery,
  prompt,
  type Progress,
  type Trial,
} from '../protocol.ts'
import type { Example, Puzzle, Value } from '../puzzles.ts'

export interface Tool {
  name: string
  description: string
  parameters: Record<string, unknown>
}
export const getTests: Tool = {
  name: 'get_tests',
  description: '领取试卷，永久关闭所有工具。',
  parameters: { type: 'object', properties: {}, additionalProperties: false },
}
export type Decision =
  | { name: 'query'; input: unknown; id?: string }
  | { name: 'get_tests'; id?: string }
  | { name: 'submit'; text: string }

export interface Observation {
  prompt: string
  kind: Puzzle['kind']
  initial: Value
  examples: Example[]
  tools: Tool[]
  sealed: boolean
  log: Example[]
  tests?: Value[]
  result?: {
    output?: Value
    remaining_queries: number
    remaining_seconds: number
    tests?: Value[]
    message?: string
  }
}
export type Agent = (
  view: Observation,
  signal: AbortSignal,
  usage: Trial['attempts'][number],
) => Decision | Promise<Decision>

export function parseToolCall(calls: unknown) {
  if (!Array.isArray(calls) || calls.length !== 1) return null
  const c = calls[0],
    name = c?.function?.name,
    raw = c?.function?.arguments
  if (
    c?.type !== 'function' ||
    typeof c.id !== 'string' ||
    !c.id.trim() ||
    c.id.length > 256 ||
    typeof raw !== 'string' ||
    raw.length > 4096
  )
    return null
  try {
    const args = JSON.parse(raw)
    if (!args || typeof args !== 'object' || Array.isArray(args)) return null
    if (name === 'query' && Object.keys(args).length === 1 && Object.hasOwn(args, 'input'))
      return { id: c.id as string, action: { name: 'query', input: args.input } as const }
    if (name === 'get_tests' && !Object.keys(args).length)
      return { id: c.id as string, action: { name: 'get_tests' } as const }
  } catch {}
  return null
}

export const defaultTimeout = 60
export interface SessionOptions {
  puzzle: Puzzle
  decide: Agent
  signal?: AbortSignal
  timeout?: number
  onProgress?: (progress: Progress) => void | Promise<void>
}

// Keep a single deadline for all tool calls. Also bound a policy which never
// settles its Promise. The host owns any external resources used by the policy.
export async function runSession({
  puzzle: p,
  decide,
  timeout = defaultTimeout,
  signal,
  onProgress,
}: SessionOptions): Promise<Trial> {
  ensure(
    Number.isInteger(timeout) && timeout >= 1 && timeout <= 3600,
    '单题时限应为 1 到 3600 秒的整数',
  )
  signal?.throwIfAborted()
  const started = performance.now()
  const seconds = () => (performance.now() - started) / 1000
  const deadline = new AbortController()
  const cancel = signal ? AbortSignal.any([signal, deadline.signal]) : deadline.signal
  const timer = setTimeout(() => deadline.abort(), timeout * 1000)
  let stop!: () => void
  const cancelled = new Promise<undefined>((resolve) => {
    stop = () => resolve(undefined)
  })
  cancel.addEventListener('abort', stop, { once: true })
  const attempts: Trial['attempts'] = []
  const initialPrompt = prompt(p, timeout)
  const ids = new Set<string>()
  let state = fresh()
  let result: Observation['result']
  function finish(extra: Partial<Trial>): Trial {
    return { id: p.id, ...state, seconds: seconds(), attempts, ...extra }
  }
  try {
    while (true) {
      const usage = { input: null, output: null }
      attempts.push(usage)
      if (onProgress)
        await Promise.race([onProgress({ ...state, requests: attempts.length }), cancelled])
      cancel.throwIfAborted()
      // The puzzle, hidden inputs and correct outputs never cross this boundary.
      const view: Observation = structuredClone({
        prompt: initialPrompt,
        kind: p.kind,
        initial: p.initial,
        examples: p.examples,
        tools: [
          {
            name: 'query',
            description: '输入一个合法值，获取 F 的输出。额度用尽后同时领取试卷。',
            parameters: p.queryParameters,
          },
          ...(needsQuery(p, state) ? [] : [getTests]),
        ],
        log: state.log,
        sealed: state.sealed,
        tests: state.paper?.tests,
        result,
      })
      const action = await Promise.race([decide(view, cancel, usage), cancelled])
      cancel.throwIfAborted()
      ensure(seconds() < timeout, '单题超时')
      ensure(action && typeof action === 'object', '策略必须返回查询、领卷或交卷动作')
      if (action.name === 'submit') {
        const { text } = action
        ensure(typeof text === 'string', '交卷内容必须是 JSON 字符串')
        if (!state.sealed)
          return finish({ error: '尚未领取试卷就结束了作答', raw: text.slice(0, 40000) })
        try {
          return finish({ submission: decode(p, text) })
        } catch (e) {
          return finish({ error: (e as Error).message, raw: text.slice(0, 40000) })
        }
      }
      ensure(action.name === 'query' || action.name === 'get_tests', '策略返回未知动作')
      if (action.id !== undefined) {
        ensure(
          typeof action.id === 'string' && action.id.trim() && action.id.length <= 256,
          '无效的工具调用 ID',
        )
        ensure(!ids.has(action.id), '重复的工具调用 ID')
        ids.add(action.id)
      }
      state = advance(p, state, action)
      result = {
        ...(action.name === 'query' ? { output: state.log.at(-1)!.output } : {}),
        remaining_queries: state.sealed ? 0 : p.limit - state.log.length,
        remaining_seconds: Math.max(0, Math.floor(timeout - seconds())),
        ...(state.paper
          ? { tests: state.paper.tests, message: '所有工具已关闭，请按顺序提交答案、规律和程序。' }
          : {}),
      }
    }
  } catch (error) {
    signal?.throwIfAborted()
    const message = deadline.signal.aborted
      ? '单题超时'
      : error instanceof Error
        ? error.message
        : '请求失败'
    return finish({ error: message.slice(0, 500) || '请求失败' })
  } finally {
    clearTimeout(timer)
    cancel.removeEventListener('abort', stop)
  }
}
