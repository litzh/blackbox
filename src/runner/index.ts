import { ensure, sha } from '../common.ts'
import { hiddenFor, type Check } from '../protocol.ts'
import type { Example, Puzzle, Value } from '../puzzles.ts'
import { gradeAnswers, parseRecord, snapshot, type BoxRecord, type SavedTrial } from '../record.ts'
import { selectionVersion } from '../version.ts'
import { createInferenceAgent } from './infer.ts'
import { defaultTimeout, runSession, type Agent } from './session.ts'

export * from './session.ts'
export { createInferenceAgent } from './infer.ts'

export interface PlayOptions {
  puzzle: Puzzle
  agent?: 'infer' | (() => Agent)
  signal?: AbortSignal
  timeout?: number
  checkCode?: (hidden: Example[], solution: string, signal?: AbortSignal) => Promise<Check>
  onProgress?: (progress: {
    log: Example[]
    requests: number
    sealed: boolean
    tests?: Value[]
  }) => void | Promise<void>
}

export async function play({
  puzzle,
  agent = 'infer',
  signal,
  timeout,
  checkCode,
  onProgress,
}: PlayOptions): Promise<SavedTrial> {
  signal?.throwIfAborted()
  ensure(agent === 'infer' || typeof agent === 'function', '需要内置策略或策略工厂')
  const decide = agent === 'infer' ? createInferenceAgent() : agent()
  ensure(typeof decide === 'function', '策略工厂必须返回函数')
  const trial: SavedTrial = await runSession({
    puzzle,
    decide,
    timeout,
    signal,
    onProgress:
      onProgress &&
      (({ log, requests, sealed, paper }) =>
        onProgress(structuredClone({ log, requests, sealed, tests: paper?.tests }))),
  })
  signal?.throwIfAborted()
  if (trial.submission) {
    trial.grading = gradeAnswers(puzzle, trial, trial.submission.answers)
    trial.code = checkCode
      ? await checkCode(hiddenFor(puzzle, trial), trial.submission.solution, signal)
      : { passed: 0, error: '未配置程序复测执行器' }
    signal?.throwIfAborted()
  }
  return trial
}

export interface BatchOptions extends Omit<PlayOptions, 'puzzle' | 'onProgress'> {
  puzzles: readonly Puzzle[]
  workers?: number
  onProgress?: (done: number, total: number, trial: SavedTrial) => void | Promise<void>
}

// A fresh policy for every trial, stable result order even with async agents.
export async function runBatch({
  puzzles,
  workers = 1,
  onProgress,
  signal,
  ...options
}: BatchOptions): Promise<SavedTrial[]> {
  ensure(Number.isSafeInteger(workers) && workers >= 1, '并发数应为正整数')
  ensure(puzzles.length > 0, '至少需要一道题')
  const queue = [...puzzles]
  const results = new Array<SavedTrial>(queue.length)
  const stop = new AbortController()
  const cancellation = signal ? AbortSignal.any([signal, stop.signal]) : stop.signal
  let next = 0,
    done = 0
  async function worker() {
    while (next < queue.length) {
      cancellation.throwIfAborted()
      const index = next++
      const trial = await play({ ...options, puzzle: queue[index], signal: cancellation })
      cancellation.throwIfAborted()
      results[index] = trial
      await onProgress?.(++done, queue.length, trial)
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(workers, queue.length) }, () =>
      worker().catch((error) => stop.abort(error)),
    ),
  )
  cancellation.throwIfAborted()
  return results
}

export type RecordOptions = { model?: string; timeout?: number }

// Local recordings are for viewing. Their identities never claim membership
// in an official evaluation suite, even when the displayed puzzle IDs match.
export async function recordBatch(
  puzzles: readonly Puzzle[],
  trials: readonly SavedTrial[],
  { model = 'infer', timeout = defaultTimeout }: RecordOptions = {},
): Promise<BoxRecord> {
  ensure(puzzles.length === trials.length, '题目数量与对局记录不匹配')
  const ids = puzzles.map((p) => p.id)
  const questions = puzzles.map((p) => snapshot(p, timeout))
  const hashes = await Promise.all(questions.map(async (q) => [q.id, await sha({ practice: q })]))
  return parseRecord({
    kind: 'blackbox',
    benchmark: 'blackbox-local',
    ...(await selectionVersion(ids, Object.fromEntries(hashes))),
    created: Date.now(),
    id: crypto.randomUUID(),
    model,
    timeout,
    effort: '',
    name: (
      model +
      ' · ' +
      (questions.length === 1 ? questions[0].title : questions.length + ' 题')
    ).slice(0, 200),
    questions,
    trials,
  })
}

export const recordGame = (puzzle: Puzzle, trial: SavedTrial, options?: RecordOptions) =>
  recordBatch([puzzle], [trial], options)
