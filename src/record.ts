import { z } from 'zod'
import { canonical, ensure } from './common.ts'
import type { Example, Puzzle } from './puzzles.ts'
import {
  advance,
  decode,
  fresh,
  hiddenFor,
  correct,
  prompt,
  testsFor,
  type Check,
  type Session,
} from './protocol.ts'
import { schemaVersion, selectionVersion } from './version.ts'

// V1 snapshots must stay readable even after a puzzle is removed or its editor changes.
const id = z.string().regex(/^\d+$/)
const digest = z.string().regex(/^[0-9a-f]{64}$/)
const tokens = z.int().nonnegative().nullable()
const example = z.strictObject({ input: z.json(), output: z.json() })
const question = z.strictObject({
  id,
  title: z.string().min(1),
  description: z.string(),
  group: z.enum(['tool', 'featured']).optional(),
  tags: z
    .array(
      z
        .string()
        .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
        .max(40),
    )
    .optional(),
  author: z
    .strictObject({
      model: z.string().min(1).max(120),
      date: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .optional(),
      tool: z.string().max(80).optional(),
      effort: z.string().max(40).optional(),
      selfTest: z
        .strictObject({
          solved: z.boolean(),
          queries: z.int().min(0).max(200),
          passed: z.int().min(0).max(64).optional(),
        })
        .optional(),
    })
    .optional(),
  level: z.int().min(1).max(5),
  limit: z.int().min(1).max(60),
  examples: z.array(example).min(1),
  rule: z.string(),
  prompt: z.string(),
})
const trial = z.strictObject({
  id,
  sealed: z.boolean(),
  paper: z
    .strictObject({
      tests: z.array(z.json()).length(4),
      hidden: z.array(z.json()).length(64),
    })
    .optional(),
  seconds: z.number().nonnegative(),
  log: z.array(example).max(60),
  attempts: z
    .array(z.strictObject({ input: tokens, output: tokens }))
    .min(1)
    .max(61),
  error: z.string().max(500).optional(),
  raw: z.string().max(40000).optional(),
  submission: z
    .strictObject({
      answers: z.array(z.unknown()).length(4),
      rule: z.string().min(1).max(4096),
      solution: z.string().min(1).max(32768),
    })
    .optional(),
  code: z
    .strictObject({
      passed: z.int().min(0).max(64),
      error: z.string().optional(),
    })
    .optional(),
  grading: z
    .strictObject({
      passed: z.int().min(0).max(4),
      items: z.array(z.strictObject({ output: z.json(), correct: z.boolean() })).length(4),
    })
    .optional(),
})
const format = z.strictObject({
  schemaVersion: z.literal(schemaVersion),
  puzzleSetVersion: z.string().min(1).max(64),
  kind: z.literal('blackbox'),
  id: z.uuid(),
  name: z.string().min(1).max(200),
  benchmark: z.string(),
  hash: digest,
  puzzleHashes: z.record(id, digest),
  created: z.int().positive(),
  model: z.string().min(1).max(160),
  timeout: z.int().min(1).max(3600),
  effort: z.string().max(40),
  ids: z.array(id).min(1),
  questions: z.array(question).min(1),
  trials: z.array(trial).min(1),
})

export type BoxRecord = z.infer<typeof format>
export type SavedTrial = z.infer<typeof trial>
export type SavedQuestion = z.infer<typeof question>

export function snapshot(p: Puzzle, timeout: number): SavedQuestion {
  const { id, title, description, group, tags, author, level, limit, examples, rule } = p
  return {
    id,
    title,
    description,
    group,
    ...(tags.length ? { tags: [...tags] } : {}),
    ...(author ? { author } : {}),
    level,
    limit,
    examples,
    rule,
    prompt: prompt(p, timeout),
  }
}

export function gradeAnswers(p: Puzzle, state: Session, answers: unknown[]) {
  const items = testsFor(p, state).map(({ output }, i) => ({
    output,
    correct: correct(answers[i], output),
  }))
  return { passed: items.filter((item) => item.correct).length, items }
}

// Check the structure and the selected IDs against the file's own manifest.
// Never evaluate a historical input or run code from a historical submission.
export async function parseRecord(raw: unknown) {
  const data = format.parse(raw)
  const { ids, questions, trials, puzzleHashes } = data
  ensure(
    new Set(ids).size === ids.length && ids.length === Object.keys(puzzleHashes).length,
    '题号重复或遗漏',
  )
  ensure(canonical(questions.map((q) => q.id)) === canonical(ids), '题目与题号不匹配')
  ensure(trials.length <= ids.length, '对局数量超过所选题数')
  const version = await selectionVersion(ids, puzzleHashes)
  ensure(data.hash === version.hash, '题组校验失败')
  for (const [i, t] of trials.entries()) {
    const q = questions[i]
    ensure(t.id === ids[i] && t.log.length <= q.limit, '题号或查询次数不匹配')
    const requests = t.log.length + Number(t.sealed && t.log.length < q.limit) + 1
    ensure(t.sealed === !!t.paper && t.attempts.length === requests, '领卷状态或调用次数不匹配')
    if (t.error) {
      ensure(!t.submission && !t.code && !t.grading, '异常记录不可包含成绩')
    } else {
      ensure(
        t.sealed && t.seconds <= data.timeout && t.submission && t.code && t.grading,
        '交卷记录不完整',
      )
    }
  }
  return data
}

// Recheck the whole history before calling the host's isolated program judge.
// The host verifies the suite identity and supplies a trusted list of puzzles.
export async function regradeRecord(
  input: BoxRecord,
  puzzles: readonly Puzzle[],
  checkCode: (hidden: Example[], solution: string, signal: AbortSignal) => Promise<Check>,
  signal = new AbortController().signal,
) {
  const data = structuredClone(input)
  const selected = data.ids.map((id) => {
    const puzzle = puzzles.find((p) => p.id === id)
    ensure(puzzle, '找不到指定题目 ' + id)
    return puzzle
  })
  data.questions = selected.map((p, i) => {
    ensure(data.questions[i].limit === p.limit, '查询额度不匹配')
    return snapshot(p, data.timeout)
  })
  for (const [i, t] of data.trials.entries()) {
    const p = selected[i]
    let state = fresh()
    for (const entry of t.log) state = advance(p, state, { name: 'query', input: entry.input })
    ensure(canonical(state.log) === canonical(t.log), '查询记录不匹配')
    if (t.sealed && !state.sealed) state = advance(p, state, { name: 'get_tests' })
    ensure(
      canonical(state.paper ?? null) === canonical(t.paper ?? null),
      '记录中的试卷与查询历史不符',
    )
    ensure(state.sealed === t.sealed, '领卷状态不匹配')
    if (t.submission) {
      t.submission = decode(p, JSON.stringify(t.submission))
      t.grading = gradeAnswers(p, state, t.submission.answers)
    }
  }
  for (const [i, t] of data.trials.entries()) {
    if (t.submission) {
      signal.throwIfAborted()
      t.code = await checkCode(hiddenFor(selected[i], t), t.submission.solution, signal)
    }
  }
  return data
}
