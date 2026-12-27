import { canonical } from './common.ts'
import { count, correct, issueExamples, type Check, type Submission } from './protocol.ts'
import { editors, forgeFeatures, type Example, type Value, type EditorKind } from './puzzles.ts'
import type { QueryWorkerResult } from './forge/worker.ts'

export const MIN_SELFTEST_INPUTS = 3
export const MAX_SELFTEST_QUERIES = 60

// Public state is derived from this private record. Never send the answer pool or
// guest functions to a player. A host persists the returned state after each move.
export type SelftestQuery = Example & { matched?: boolean }
export interface SelftestSpec {
  title: string
  kind: EditorKind
  description: string
  examples: Example[]
  tests: Example[]
  hidden: Example[]
  reserve: Example[]
}
export interface SelftestTrial {
  log: SelftestQuery[]
  sealed: boolean
  paper?: { tests: Example[]; hidden: Example[] }
}
export class SelftestConflict extends Error {}

export function selftestStats(spec: Pick<SelftestSpec, 'examples'>, log: SelftestQuery[]) {
  const inputs = new Set(spec.examples.map((e) => canonical(e.input)))
  const initial = inputs.size
  let verification = 0
  let matched = 0
  for (const entry of log) {
    inputs.add(canonical(entry.input))
    if (entry.matched !== undefined) verification++
    if (entry.matched) matched++
  }
  return {
    distinct: inputs.size - initial,
    exploration: log.length - verification,
    verification,
    matched,
  }
}

export function requireSelftestInputs(spec: SelftestSpec, log: SelftestQuery[]) {
  const { distinct } = selftestStats(spec, log)
  if (distinct < MIN_SELFTEST_INPUTS)
    throw new SelftestConflict(
      spec.title +
        ' 已查询 ' +
        distinct +
        ' 个不同的新输入，还需 ' +
        (MIN_SELFTEST_INPUTS - distinct) +
        ' 个。请用 /query 验证，重复输入和公开样例不计入。',
    )
}

export async function selftestQuery(
  spec: SelftestSpec,
  trial: SelftestTrial,
  request: { input?: unknown; prediction?: unknown },
  evaluate: (input: Value) => Promise<QueryWorkerResult>,
) {
  if (trial.sealed) throw new SelftestConflict('本题已领卷，不能再查询')
  if (trial.log.length >= MAX_SELFTEST_QUERIES)
    throw new SelftestConflict('已达自测安全上限 ' + MAX_SELFTEST_QUERIES + ' 次，请直接领卷作答')
  if (!Object.hasOwn(request, 'input')) throw Error('缺少 input 字段')
  const [inputSchema, outputSchema] = editors[spec.kind]
  const parsed = inputSchema.safeParse(request.input)
  if (!parsed.success || canonical(parsed.data) !== canonical(request.input))
    throw Error('输入不符合题目格式：' + spec.description)
  const input = parsed.data
  const key = canonical(input)
  const fresh = ![...spec.examples, ...trial.log].some((e) => canonical(e.input) === key)
  const needed = MIN_SELFTEST_INPUTS - selftestStats(spec, trial.log).distinct
  if (!fresh && MAX_SELFTEST_QUERIES - trial.log.length <= needed)
    throw new SelftestConflict('剩余额度需用于 ' + needed + ' 个不同的新输入，请更换输入')
  const result = await evaluate(input)
  if (!result.ok) throw Error(result.detail ?? '输入不符合题目格式：' + spec.description)
  const { output } = result
  if (!outputSchema.safeParse(output).success) throw Error('输出不符合题目格式')
  const matched = Object.hasOwn(request, 'prediction')
    ? correct(request.prediction, output)
    : undefined
  const entry = { input, output, matched }
  const log = [...trial.log, entry]
  return {
    trial: { ...trial, log },
    reply: { ...entry, fresh, used: log.length, stats: selftestStats(spec, log) },
  }
}

export function selftestPaper(spec: SelftestSpec, trial: SelftestTrial) {
  if (trial.sealed && trial.paper) return { ...trial, paper: trial.paper }
  requireSelftestInputs(spec, trial.log)
  const paper = issueExamples(
    { ...spec, features: ({ input, output }) => forgeFeatures(input, output) },
    trial.log,
  )
  return { ...trial, sealed: true, paper }
}

function limitAdvice(queries: number, solved: boolean) {
  if (!solved) return { limitReason: '未解出，保留当前额度，请人工复核' }
  return {
    suggestedLimit: Math.max(10, Math.min(20, Math.ceil(queries * 1.5))),
    limitReason: `总查询 ${queries} 次 × 1.5，向上取整后限制在 10～20 次`,
  }
}

export function scoreSelftest(
  spec: SelftestSpec,
  trial: SelftestTrial,
  sub: Submission,
  code: Check,
) {
  if (!trial.paper || !trial.sealed) throw new SelftestConflict('请先领卷后再交卷')
  requireSelftestInputs(spec, trial.log)
  const answersPassed = count(trial.paper.tests, sub.answers)
  const solved =
    answersPassed === trial.paper.tests.length &&
    code.passed === trial.paper.hidden.length &&
    !code.error
  const stats = selftestStats(spec, trial.log)
  return {
    queries: trial.log.length,
    stats,
    answersPassed,
    codePassed: code.passed,
    ...(code.error ? { codeError: code.error } : {}),
    solved,
    ...limitAdvice(trial.log.length, solved),
    rule: sub.rule,
  }
}
