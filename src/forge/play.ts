import { canonical, ensure } from '../common.ts'
import {
  compareSolution,
  comparisonCases,
  parseForgeBatch,
  validateAgainstExisting,
  verifyForgePuzzle,
} from '../forge.ts'
import { definePuzzle, editorInput, forgeFeatures, type Puzzle, type Value } from '../puzzles.ts'
import { openEvaluator, runForgeJob, type WasmSource } from './worker.ts'

/**
 * Load a single JSON draft, including its untrusted functions, into QuickJS.
 * Never import a generated TypeScript puzzle to preview an unaudited draft.
 */
export async function openForgePuzzle(
  raw: unknown,
  wasm: WasmSource,
  { id = '99', existing = [] }: { id?: string; existing?: Puzzle[] } = {},
) {
  ensure(
    /^\d+$/.test(id) &&
      Number.isSafeInteger(Number(id)) &&
      Number(id) > 0 &&
      !existing.some((p) => p.id === id),
    '试玩题号须为未占用的正整数',
  )
  const [draft] = parseForgeBatch([raw])
  validateAgainstExisting([draft], existing)
  const verified = await verifyForgePuzzle(draft, 0, existing, (req) =>
    runForgeJob({ op: 'verify', ...req }, wasm),
  )
  const guest = await openEvaluator(draft.validate, draft.solve, wasm)
  try {
    const { title, kind, level, limit, description, initial, samples, tests, tags, checks, rule } =
      draft
    const puzzle = definePuzzle<Value>({
      title,
      kind,
      level,
      limit,
      description,
      initial,
      samples,
      tests,
      tags,
      checks,
      rule,
      schema: editorInput(kind),
      extra: verified.hidden.map((e) => e.input),
      alternates: verified.reserve.map((e) => e.input),
      features: forgeFeatures,
      // Random play only draws from validated inputs. The reserve is sized
      // for the entire query budget even when all of these are requested.
      generate: (rand) => verified.reserve[rand(verified.reserve.length)].input,
      solve: guest.evaluate,
    })(id)
    for (const [observed, expected] of [
      [puzzle.examples, verified.examples],
      [puzzle.tests, verified.testExamples],
      [puzzle.hidden, verified.hidden],
      [puzzle.reserve, verified.reserve],
    ]) {
      ensure(
        canonical(observed) === canonical(expected),
        '题目离开验证环境后无法复现，请检查函数是否依赖全局状态',
      )
    }
    return {
      puzzle,
      verified,
      dispose: guest.dispose,
      async compare(solution: string) {
        ensure(
          typeof solution === 'string' && !!solution.trim() && solution.length <= 32768,
          '请提供不超过 32 KiB 的 solve(x) 函数',
        )
        const cases = comparisonCases(verified)
        const result = await runForgeJob(
          { op: 'reimpl', solution, inputs: cases.map((c) => c.input) },
          wasm,
        )
        return compareSolution(cases, result)
      },
    }
  } catch (e) {
    guest.dispose()
    throw e
  }
}
