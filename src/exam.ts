import { z } from 'zod'
import { canonical, ensure } from './common.ts'
import { issueExamples } from './protocol.ts'
import { editors, type Example, type Puzzle } from './puzzles.ts'
import { customPuzzle, customRuleSchema } from './custom-rule.ts'
import { verifyProgram } from './blackbox-program.ts'
import type { JsSandboxExecutor } from './sandbox/types.ts'

// Variable-size papers are shared by the question editor, live play and offline grading.
export const settings = {
  exploration: z
    .strictObject({
      minQueries: z.int().min(0).max(60).default(0),
      maxQueries: z.int().min(1).max(60),
    })
    .refine((x) => x.minQueries <= x.maxQueries, '最少查询次数不能超过查询上限'),
  paper: z.strictObject({
    predictions: z.int().min(1).max(4).default(4),
    verification: z.int().min(1).max(64).default(64),
    policy: z.enum(['assisted', 'closed']).default('assisted'),
  }),
}
export type Exam = z.infer<z.ZodObject<typeof settings>>
export type RuleSource = Exam & { implementation: string | z.infer<typeof customRuleSchema> }

export function puzzle(rules: ReadonlyMap<string, Puzzle>, q: RuleSource) {
  if (typeof q.implementation !== 'string')
    return customPuzzle(
      q.implementation,
      q.paper.predictions,
      q.paper.verification,
      q.exploration.maxQueries,
    )
  const p = rules.get(q.implementation)
  ensure(p, '未注册黑盒规则 ' + q.implementation)
  return {
    ...p,
    outputSchema: editors[p.kind][1],
    outputLabel: p.kind === 'number' ? '非负整数' : '非负整数数组',
  }
}

export type Rule = ReturnType<typeof puzzle>

export function submissionSchema(q: Exam, p: Rule) {
  const output = p.outputSchema
  return z.strictObject({
    answers: z.array(output).length(q.paper.predictions),
    program: z.string().trim().min(1).max(32768).optional(),
  })
}

function issue(q: Exam, p: Rule, log: Example[]) {
  const pool = issueExamples(p, log)
  return {
    tests: pool.tests.slice(0, q.paper.predictions).map((x) => x.input),
    hidden: pool.hidden.slice(0, q.paper.verification).map((x) => x.input),
  }
}

export type Evidence = {
  log: Example[]
  paper?: ReturnType<typeof issue>
  issuedBy?: 'tool' | 'auto'
}

export function issuePaper(q: Exam, p: Rule, state: Evidence, reason: 'tool' | 'auto') {
  ensure(!state.paper, '已领取试卷')
  ensure(
    state.log.length >= q.exploration.minQueries,
    '领卷前至少需要查询 ' + q.exploration.minQueries + ' 次',
  )
  state.issuedBy = reason
  state.paper = issue(q, p, state.log)
}

function verifyEvidence(q: Exam, p: Rule, evidence: unknown) {
  const input = z.fromJSONSchema(p.parameters)
  const state = z
    .strictObject({
      log: z.array(z.strictObject({ input, output: p.outputSchema })).max(q.exploration.maxQueries),
      paper: z
        .strictObject({
          tests: z.array(input).length(q.paper.predictions),
          hidden: z.array(input).length(q.paper.verification),
        })
        .optional(),
      issuedBy: z.enum(['tool', 'auto']).optional(),
    })
    .parse(evidence)
  const log = state.log.map((x) => p.evaluate(x.input))
  ensure(canonical(log) === canonical(state.log), '黑盒查询结果与题目规则不符')
  ensure(!!state.issuedBy === !!state.paper, '发卷记录不完整')
  if (log.length === q.exploration.maxQueries)
    ensure(state.issuedBy === 'auto', '达到上限时应自动发卷')
  if (state.paper) {
    ensure(log.length >= q.exploration.minQueries, '领卷时未达到最低查询次数')
    ensure(canonical(state.paper) === canonical(issue(q, p, log)), '试卷与查询记录不匹配')
  }
  return state
}

export async function gradeExam(
  q: Exam,
  p: Rule,
  frozen: { answer?: unknown; evidence?: unknown },
  sandbox?: JsSandboxExecutor,
  options?: { verifyProgram?: boolean },
) {
  const { log, paper } = verifyEvidence(q, p, frozen.evidence)
  const maxScore = q.paper.predictions
  if (frozen.answer === undefined)
    return {
      score: 0,
      maxScore,
      passed: false,
      summary: '未有效交卷',
      checks: [],
      metrics: { accuracy: 0, queries: log.length },
    }
  ensure(paper, '缺少正式试卷')
  const { answers, program } = submissionSchema(q, p).parse(frozen.answer)
  const checks: { name: string; passed: boolean; detail: string }[] = paper.tests.map(
    (input, i) => {
      const expected = p.evaluate(input).output
      return {
        name: '预测 ' + (i + 1),
        passed: canonical(answers[i]) === canonical(expected),
        detail:
          '输入 ' +
          canonical(input) +
          ' · 提交 ' +
          canonical(answers[i]) +
          ' · 正确 ' +
          canonical(expected),
      }
    },
  )
  const score = checks.filter((c) => c.passed).length
  const metrics: Record<string, number> = { accuracy: score / maxScore, queries: log.length }
  let summary = '预测 ' + score + '/' + maxScore
  if (program && sandbox && options?.verifyProgram !== false) {
    const result = await verifyProgram(program, paper.hidden.map(p.evaluate), sandbox)
    metrics.programPassed = result.passed
    metrics.programTotal = paper.hidden.length
    metrics.programAccuracy = result.passed / paper.hidden.length
    summary += ' · 程序 ' + result.passed + '/' + paper.hidden.length
    checks.push({
      name: '可选程序复测',
      passed: result.passed === paper.hidden.length,
      detail: result.error || result.passed + '/' + paper.hidden.length,
    })
  } else if (program) summary += ' · 程序未复测'
  return { score, maxScore, passed: score === maxScore, summary, metrics, checks }
}

export function previewPaper(q: Exam, p: Rule, inputs: unknown) {
  const queries = z
    .array(z.json())
    .min(q.exploration.minQueries)
    .max(q.exploration.maxQueries)
    .parse(inputs)
  const state: Evidence = { log: queries.map(p.evaluate) }
  issuePaper(q, p, state, state.log.length === q.exploration.maxQueries ? 'auto' : 'tool')
  return {
    state,
    expected: { answers: state.paper!.tests.map((input) => p.evaluate(input).output) },
  }
}

export function query(q: Exam, p: Rule, state: Evidence, input: unknown) {
  ensure(!state.paper && state.log.length < q.exploration.maxQueries, '查询已关闭')
  const observation = p.evaluate(input)
  state.log.push(observation)
  if (state.log.length === q.exploration.maxQueries) issuePaper(q, p, state, 'auto')
  return observation
}
