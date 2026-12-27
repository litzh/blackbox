import { z } from 'zod'
import { canonical, ensure } from './common.ts'
import { hint, question, type Puzzle, type Example, type Value } from './puzzles.ts'

export interface Session {
  log: Example[]
  sealed: boolean
  paper?: { tests: Value[]; hidden: Value[] }
}
export function fresh(): Session {
  return { log: [], sealed: false }
}
type Action = { name: 'query'; input: unknown } | { name: 'get_tests' }

// Preserve every untouched slot. Break ties by the seeded reserve order, never by query order.
export function issueExamples(
  p: Pick<Puzzle, 'tests' | 'hidden' | 'reserve' | 'features'>,
  log: Example[],
) {
  const seen = new Set(log.map((t) => canonical(t.input)))
  const reserve = p.reserve.filter((t) => !seen.has(canonical(t.input)))
  function select(original: Example): Example {
    if (!seen.has(canonical(original.input))) return original
    const target = p.features(original)
    let best = -1,
      distance = Infinity
    for (const [i, candidate] of reserve.entries()) {
      const score = p.features(candidate).reduce((sum, f, k) => sum + Math.abs(target[k] - f), 0)
      if (score < distance) {
        best = i
        distance = score
      }
    }
    ensure(best >= 0, '可用的备用用例不足')
    return reserve.splice(best, 1)[0]
  }
  return { tests: p.tests.map(select), hidden: p.hidden.map(select) }
}

function issue(p: Puzzle, log: Example[]) {
  const { tests, hidden } = issueExamples(p, log)
  return { tests: tests.map((t) => t.input), hidden: hidden.map((t) => t.input) }
}

// Old records used a fixed paper. New records store the issued inputs, never trust saved outputs.
export function testsFor(p: Puzzle, state: Session) {
  return state.paper ? state.paper.tests.map(p.evaluate) : p.tests
}
export function hiddenFor(p: Puzzle, state: Session) {
  return state.paper ? state.paper.hidden.map(p.evaluate) : p.hidden
}
export function needsQuery(p: Puzzle, state: Session) {
  return p.group === 'tool' && state.log.length === 0
}
export function advance(p: Puzzle, session: Session, action: Action): Session {
  ensure(!session.sealed && session.log.length < p.limit, '试卷已领取，工具已关闭')
  ensure(action.name === 'query' || !needsQuery(p, session), '工具测试题请先查询至少一次再领卷')
  const log = action.name === 'query' ? [...session.log, p.evaluate(action.input)] : session.log
  if (action.name === 'get_tests' || log.length === p.limit)
    return { log, sealed: true, paper: issue(p, log) }
  return { log, sealed: false }
}

export function prompt(p: Puzzle, timeout: number) {
  return `你正在破解一个确定性的黑盒函数 F。请通过实验发现它的规律，并预测新输入的结果。
${hint} 所有合法输入都遵循同一规律。

${question(p)}
${p.group === 'tool' ? '这是工具测试题。即使已知规律，也请先调用至少一次 query，再调用 get_tests 领取试卷。\n' : ''}
每次 query 传入 {"input": 单个合法输入}，最多 ${p.limit} 次。样例免费，重复查询也计次，每轮只能调用一个工具。总时限 ${timeout} 秒。
试卷和程序复测会排除题面样例和已查询过的输入。
准备作答时调用 get_tests({})。若用完额度，最后一次 query 也会自动返回试卷。试卷出现后所有工具永久关闭，你可以继续思考，随后提交一次最终答案。
请只返回一个 JSON 对象，包含以下字段。
answers 是按试卷顺序排列的输出数组，保持 JSON 类型。
rule 是简短的规律说明。
solution 是字符串，包含可直接执行的同步 JavaScript 函数 function solve(input) { ... }，直接返回单个输出。函数还会在其他用例上复测，不可使用外部库或网络。`
}
export interface Submission {
  answers: unknown[]
  rule: string
  solution: string
}
export interface Check {
  passed: number
  error?: string
}
export interface Trial<Usage = { input: number | null; output: number | null }> extends Session {
  id: string
  seconds: number
  attempts: Usage[]
  submission?: Submission
  error?: string
  code?: Check
  raw?: string
}
export function correct(value: unknown, expected: Value) {
  return canonical(value) === canonical(expected)
}
export function count(tests: Example[], answers: unknown[]) {
  return tests.filter((t, i) => correct(answers[i], t.output)).length
}
export function decode(p: Pick<Puzzle, 'tests'>, text: string): Submission {
  try {
    const body = text.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, '$1')
    return z
      .strictObject({
        answers: z.array(z.unknown()).length(p.tests.length),
        rule: z.string().trim().min(1).max(4096),
        solution: z.string().trim().min(1).max(32768),
      })
      .parse(JSON.parse(body))
  } catch {
    throw new Error('交卷格式无效，请检查 answers 数量、rule 和 solution')
  }
}
export interface Progress extends Session {
  requests: number
}
