import { z } from 'zod'
import { ensure } from './common.ts'
import { correct, testsFor, type Session } from './protocol.ts'
import type { Puzzle, Value } from './puzzles.ts'
import { parseRecord, type BoxRecord, type SavedTrial } from './record.ts'

// A manual recording is a read-only snapshot, never a scored AI submission.
// No hidden cases, executable puzzle code, or unsubmitted drafts are exported.
const example = z.strictObject({ input: z.json(), output: z.json() })
const manual = z
  .strictObject({
    kind: z.literal('blackbox-manual'),
    version: z.literal(1),
    question: z.strictObject({
      id: z.string().min(1),
      title: z.string().min(1),
      description: z.string(),
      examples: z.array(example).min(1),
      limit: z.int().min(1).max(60),
      rule: z.string(),
    }),
    log: z.array(example).max(60),
    tests: z.array(example).length(4),
    answers: z.array(z.json()).length(4),
  })
  .refine((data) => data.log.length <= data.question.limit, '查询次数超出上限')

export type ManualReplay = z.infer<typeof manual>
export type ReplayFile = ManualReplay | BoxRecord

export function recordManual(p: Puzzle, play: Session & { answers?: Value[] }): ManualReplay {
  ensure(play.sealed && play.paper && play.answers, '请先交卷再导出回放')
  const { id, title, description, examples, limit, rule } = p
  return manual.parse({
    kind: 'blackbox-manual',
    version: 1,
    question: { id, title, description, examples, limit, rule },
    log: play.log,
    tests: testsFor(p, play),
    answers: play.answers,
  })
}

/** Read recordings without evaluating imported source or looking up the live puzzle. */
export async function parseReplay(raw: unknown): Promise<ReplayFile> {
  if (raw && typeof raw === 'object' && 'kind' in raw && raw.kind === 'blackbox-manual')
    return manual.parse(raw)
  return parseRecord(raw)
}

export type ReplayEntry = {
  question: ManualReplay['question']
  log: Session['log']
  tests?: Value[]
  answers?: unknown[]
  grading?: SavedTrial['grading']
  trial?: SavedTrial
}

export function replayEntries(data: ReplayFile): ReplayEntry[] {
  if (data.kind === 'blackbox') {
    return data.trials.map((trial, i) => ({
      question: data.questions[i],
      log: trial.log,
      tests: trial.paper?.tests,
      answers: trial.submission?.answers,
      grading: trial.grading,
      trial,
    }))
  }
  const { question, log, tests, answers } = data
  const items = tests.map(({ output }, i) => ({ output, correct: correct(answers[i], output) }))
  return [
    {
      question,
      log,
      tests: tests.map((t) => t.input),
      answers,
      grading: { passed: items.filter((item) => item.correct).length, items },
    },
  ]
}
