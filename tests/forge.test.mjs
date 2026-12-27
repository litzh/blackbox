import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { forgeExampleBatch, parseForgeBatch, renderPuzzleTs, comparisonCases } from 'blackbox/forge'
import { openForgePuzzle } from 'blackbox/forge/play'
import { runForgeJob } from 'blackbox/forge/worker'
import { advance, fresh } from 'blackbox/protocol'
import { scoreSelftest, selftestPaper, selftestQuery } from 'blackbox/selftest'

const wasm = await WebAssembly.compile(
  readFileSync(new URL(import.meta.resolve('quickjs-wasi/quickjs.wasm'))),
)
const [example] = forgeExampleBatch()

test('JSON 草稿可独立试玩，候选池可复现，领取试卷后锁定查询', async (t) => {
  const opened = await openForgePuzzle(JSON.parse(JSON.stringify(example)), wasm)
  t.after(opened.dispose)
  const { puzzle, verified } = opened
  assert.deepEqual(puzzle.evaluate([4, 2, 1]).output, [2, 2, 2])
  assert.throws(() => puzzle.evaluate([1]), /输入/)
  assert.equal(puzzle.hidden.length, 64)
  assert.equal(puzzle.reserve.length, 60)
  assert.equal(verified.metrics.totalChecked, 132)
  assert.equal(verified.metrics.uniqueOutputs, 100)
  const again = await openForgePuzzle(example, wasm)
  t.after(again.dispose)
  assert.deepEqual(again.verified, verified)
  const input = puzzle.tests[0].input
  const queried = advance(puzzle, fresh(), { name: 'query', input })
  const sealed = advance(puzzle, queried, { name: 'get_tests' })
  assert.ok(sealed.sealed)
  assert.notDeepEqual(sealed.paper.tests[0], input)
  assert.throws(() => advance(puzzle, sealed, { name: 'query', input }), /关闭/)
  const source = renderPuzzleTs(verified, {
    author: { model: 'Example' },
    reimpl: { matched: 104, total: 104 },
  })
  assert.match(source, /from 'blackbox\/puzzles'/)
  opened.dispose()
  assert.throws(() => puzzle.evaluate(input), /试玩已结束/)
})

test('工坊拒绝不确定的实现、重复输入、无效断言和行为重合的题', async (t) => {
  assert.throws(() => parseForgeBatch([example, example]), /slug 重复/)
  await assert.rejects(
    openForgePuzzle(
      { ...example, generate: 'function generate(){ return [Math.random(),1] }' },
      wasm,
    ),
    /Math.random/,
  )
  await assert.rejects(
    openForgePuzzle({ ...example, samples: [...example.samples, example.tests[0]] }, wasm),
    /重复输入/,
  )
  await assert.rejects(
    openForgePuzzle(
      {
        ...example,
        checks: [
          [
            [3, 2, 1],
            [0, 0, 0],
          ],
        ],
      },
      wasm,
    ),
    /断言失败/,
  )
  await assert.rejects(
    openForgePuzzle({ ...example, solve: 'function solve(x) { return x.reverse() }' }, wasm),
    /修改输入/,
  )
  const opened = await openForgePuzzle(example, wasm)
  t.after(opened.dispose)
  await assert.rejects(
    openForgePuzzle({ ...example, title: '换个标题', slug: 'another-title' }, wasm, {
      id: '88',
      existing: [opened.puzzle],
    }),
    /行为与已有题目/,
  )
})

test('复现器输入与原始答案分离，报告最多五个反例', async (t) => {
  const opened = await openForgePuzzle(example, wasm)
  t.after(opened.dispose)
  const { compare, verified } = opened
  const total = comparisonCases(verified).length
  assert.equal(total, 104)
  assert.deepEqual(await compare(example.solve), {
    exact: true,
    matched: total,
    total,
    counterexamples: [],
  })
  const mismatch = await compare('function solve(x) {return []}')
  assert.equal(mismatch.exact, false)
  assert.equal(mismatch.matched, 0)
  assert.equal(mismatch.counterexamples.length, 5)
  assert.deepEqual(mismatch.counterexamples[0].input, example.samples[0])
  const failed = await compare('function other(x) { return x }')
  assert.match(failed.error, /必须定义/)
  assert.equal(failed.exact, false)
})

test('独立自测只计样例以外的不同输入，换卷后 4 道明题和 64 道复测题均不含查询记录', async (t) => {
  const opened = await openForgePuzzle(example, wasm)
  t.after(opened.dispose)
  const spec = opened.puzzle
  const execute = (input) =>
    runForgeJob({ op: 'query', validate: example.validate, solve: example.solve, input }, wasm)
  let trial = { log: [], sealed: false }
  const sample = await selftestQuery(spec, trial, { input: example.samples[0] }, execute)
  assert.equal(sample.reply.fresh, false)
  trial = sample.trial
  assert.throws(() => selftestPaper(spec, trial), /还需 3 个/)
  const seen = [spec.tests[0], spec.hidden[0], spec.reserve[0]]
  for (const { input, output } of seen) {
    const result = await selftestQuery(spec, trial, { input, prediction: output }, execute)
    assert.equal(result.reply.matched, true)
    assert.equal(result.reply.fresh, true)
    trial = result.trial
  }
  const sealed = selftestPaper(spec, trial)
  assert.deepEqual(selftestPaper(spec, sealed), sealed)
  const combined = [...sealed.paper.tests, ...sealed.paper.hidden].map((e) =>
    JSON.stringify(e.input),
  )
  assert.equal(new Set(combined).size, 68)
  assert.ok(seen.every((e) => !combined.includes(JSON.stringify(e.input))))
  await assert.rejects(selftestQuery(spec, sealed, { input: example.initial }, execute), /领卷/)
  const answers = sealed.paper.tests.map((e) => spec.evaluate(e.input).output)
  const sub = { answers, rule: example.rule, solution: example.solve }
  const score = scoreSelftest(spec, sealed, sub, { passed: 64 })
  assert.deepEqual(score.stats, { distinct: 3, exploration: 1, verification: 3, matched: 3 })
  assert.equal(score.solved, true)
  assert.equal(score.suggestedLimit, 10)
  assert.equal(scoreSelftest(spec, sealed, sub, { passed: 63 }).solved, false)
})
