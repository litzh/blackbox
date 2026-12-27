import assert from 'node:assert/strict'
import { test } from 'node:test'
import { puzzles } from 'blackbox/examples'
import { fresh, advance, testsFor } from 'blackbox/protocol'
import { parseReplay, recordManual, replayEntries } from 'blackbox/replay'
import { recordGame, play } from 'blackbox/runner'

test('手动回放只导出可见样例、查询、实际试卷和答案，读取后独立于原局', async () => {
  const p = puzzles[0]
  const state = advance(p, fresh(), { name: 'query', input: p.tests[0].input })
  assert.throws(() => recordManual(p, state), /先交卷/)
  const ready = advance(p, state, { name: 'get_tests' })
  const answers = testsFor(p, ready).map((pair) => pair.output)
  const recording = recordManual(p, { ...ready, answers })
  assert.equal(recording.kind, 'blackbox-manual')
  assert.notEqual(recording.tests[0].input, p.tests[0].input)
  assert.equal('hidden' in recording, false)
  answers[0] = null
  const [entry] = replayEntries(await parseReplay(JSON.parse(JSON.stringify(recording))))
  assert.deepEqual(entry.tests, ready.paper.tests)
  assert.equal(entry.grading.passed, 4)
  assert.notEqual(entry.answers[0], null)
  await assert.rejects(parseReplay({ ...recording, hidden: [] }))
  await assert.rejects(
    parseReplay({ ...recording, log: Array(p.limit + 1).fill(recording.log[0]) }),
  )
  await assert.rejects(parseReplay({ ...recording, tests: recording.tests.slice(1) }))
})

test('离线自动玩家和旧版模型记录可共用同一播放器，回看不执行文件里的解题程序', async () => {
  const p = puzzles[0]
  const trial = await play({ puzzle: p, agent: 'infer' })
  const recording = await recordGame(p, trial)
  recording.trials[0].submission.solution = 'function solve(){throw Error("DO NOT EXECUTE")}'
  const [entry] = replayEntries(await parseReplay(recording))
  assert.equal(entry.grading.passed, 4)
  assert.deepEqual(entry.log, trial.log)
  assert.deepEqual(entry.tests, trial.paper.tests)
  assert.equal(entry.question.title, p.title)
  assert.match(entry.trial.submission.solution, /DO NOT EXECUTE/)
})
