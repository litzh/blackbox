import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { puzzles } from 'blackbox/examples'
import { forgeExampleBatch } from 'blackbox/forge'
import { definePuzzle, z } from 'blackbox/puzzles'
import { parseRecord } from 'blackbox/record'
import { checkCode } from 'blackbox/sandbox/node'
import {
  createInferenceAgent,
  parseToolCall,
  play,
  recordBatch,
  recordGame,
  runBatch,
  runSession,
} from 'blackbox/runner'

const [first] = puzzles
const example = {
  answers: [0, 0, 0, 0],
  rule: '常数',
  solution: 'function solve(x){return 0}',
}
const submit = (answer) => ({ name: 'submit', text: JSON.stringify(answer) })

test('离线策略只看公开信息，六种示例都能独立推断，程序用 QuickJS 复测', async () => {
  const progress = []
  const trials = await runBatch({
    puzzles,
    checkCode,
    workers: 2,
    onProgress(done, total, trial) {
      progress.push([done, total, trial.id])
    },
  })
  assert.deepEqual(
    trials.map((t) => t.id),
    puzzles.map((p) => p.id),
  )
  assert.deepEqual(
    progress.map(([n, total]) => [n, total]),
    puzzles.map((_, i) => [i + 1, puzzles.length]),
  )
  for (const trial of trials) {
    assert.equal(trial.error, undefined)
    assert.ok(trial.log.length)
    assert.equal(trial.grading.passed, 4)
    assert.deepEqual(trial.code, { passed: 64 })
  }
  const record = await recordBatch(puzzles, trials)
  assert.deepEqual((await parseRecord(JSON.parse(JSON.stringify(record)))).ids, record.ids)
  await assert.rejects(parseRecord({ ...record, hash: '0'.repeat(64) }), /校验失败/)
})

test('相同题号换成新规律时重新拟合，可用探测消除样例歧义', async () => {
  const puzzle = definePuzzle({
    kind: 'number',
    level: 1,
    title: '占位',
    description: '输入一个整数',
    limit: 4,
    schema: z.int().min(0).max(999),
    initial: 8,
    samples: [2, 3],
    tests: [0, 1, 4, 5],
    rule: '不向策略展示的规则',
    solve: (x) => 7 * x + 1,
    generate: (r) => r(1000),
    features: (x) => [x],
  })(first.id)
  const trial = await play({ puzzle, checkCode })
  assert.equal(trial.grading.passed, 4)
  assert.deepEqual(trial.code, { passed: 64 })
  assert.deepEqual(trial.log[0], { input: 8, output: 57 })
  assert.deepEqual(trial.submission.answers, [1, 8, 29, 36])
})

test('查询用尽自动领卷，发给策略的视图脱敏，修改视图不会影响正式成绩和回放', async () => {
  const secret = structuredClone(first.examples)
  const input = first.tests[0].input
  const puzzle = { ...first, limit: 1, group: 'tool', rule: 'PRIVATE RULE' }
  const trial = await play({
    puzzle,
    agent: () => (view, signal, usage) => {
      assert.equal(signal.aborted, false)
      usage.input = 15
      assert.equal(JSON.stringify(view).includes('PRIVATE RULE'), false)
      assert.equal('hidden' in view, false)
      assert.equal('evaluate' in view, false)
      view.examples.length = 0
      if (!view.sealed) {
        assert.deepEqual(
          view.tools.map((t) => t.name),
          ['query'],
        )
        assert.equal(view.tests, undefined)
        return { name: 'query', input, id: 'one' }
      }
      assert.equal(view.result.output, puzzle.tests[0].output)
      assert.equal(view.result.remaining_queries, 0)
      assert.equal('hidden' in view.result, false)
      assert.equal(view.tests.length, 4)
      assert.ok(!view.tests.includes(input))
      view.tests.length = 0
      view.log.length = 0
      return submit(example)
    },
    checkCode,
  })
  assert.deepEqual(first.examples, secret)
  assert.equal(trial.log.length, 1)
  assert.equal(trial.paper.tests.length, 4)
  assert.deepEqual(
    trial.attempts.map((a) => a.input),
    [15, 15],
  )
  assert.equal((await recordGame(puzzle, trial)).trials[0].id, puzzle.id)
})

test('拒绝重复调用 ID、过早交卷、关卷后再调用工具以及异常模型响应', async () => {
  const call = {
    type: 'function',
    id: 'call',
    function: { name: 'query', arguments: '{"input":3}' },
  }
  assert.deepEqual(parseToolCall([call]), { id: 'call', action: { name: 'query', input: 3 } })
  assert.equal(parseToolCall([call, call]), null)
  for (const actions of [
    [
      { name: 'query', input: 3, id: 'x' },
      { name: 'get_tests', id: 'x' },
    ],
    [submit(example)],
    [{ name: 'get_tests' }, { name: 'query', input: 3 }],
    [{ name: 'get_tests' }, { name: 'submit', text: 'not JSON' }],
    [{ name: 'query', input: 'bad' }],
    [{ name: 'bogus' }],
  ]) {
    const trial = await play({ puzzle: first, agent: () => () => actions.shift() })
    assert.ok(trial.error)
    assert.equal(trial.submission, undefined)
    assert.equal((await recordGame(first, trial)).trials[0].error, trial.error)
  }
})

test('批量模拟每题建立新策略，结果保序，某题失败不影响下一题', async () => {
  let spawned = 0
  const trials = await runBatch({
    puzzles: [first, first],
    workers: 2,
    checkCode,
    agent() {
      if (++spawned === 1)
        return () => {
          throw Error('停在第一题')
        }
      return createInferenceAgent()
    },
  })
  assert.equal(spawned, 2)
  assert.equal(trials[0].error, '停在第一题')
  assert.equal(trials[1].grading.passed, 4)
  await assert.rejects(runBatch({ puzzles, workers: 0 }), /并发数/)
})

test('无响应策略到时退出，取消时向全部并发局转发信号', async () => {
  const hang = () => new Promise(() => {})
  const trial = await runSession({ puzzle: first, decide: hang, timeout: 1 })
  assert.equal(trial.error, '单题超时')
  const ctrl = new AbortController()
  let active = 0,
    stopped = 0
  await assert.rejects(
    runBatch({
      puzzles,
      workers: 2,
      signal: ctrl.signal,
      agent: () => (_, signal) => {
        signal.addEventListener('abort', () => stopped++, { once: true })
        if (++active === 2) ctrl.abort()
        return hang()
      },
    }),
    { name: 'AbortError' },
  )
  assert.equal(active, 2)
  assert.equal(stopped, 2)
})

test('离线 CLI 支持单题、工坊草稿和可信外部策略，批次保存为可重放文件', async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'blackbox runner-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const cli = fileURLToPath(new URL('../dist/runner/cli.js', import.meta.url))
  const run = (...args) =>
    spawnSync(process.execPath, [cli, ...args], {
      cwd,
      encoding: 'utf8',
      timeout: 20000,
    })
  const batch = run('batch', '--puzzle', '04', '--puzzle', '01', '--out', 'report.json')
  assert.equal(batch.status, 0, batch.stderr)
  const file = readFileSync(join(cwd, 'report.json'), 'utf8')
  assert.deepEqual((await parseRecord(JSON.parse(file))).ids, ['04', '01'])
  assert.equal(run('play', '--out', 'report.json').status, 1)
  assert.equal(readFileSync(join(cwd, 'report.json'), 'utf8'), file)
  writeFileSync(join(cwd, 'draft.json'), JSON.stringify(forgeExampleBatch()[0]))
  writeFileSync(
    join(cwd, 'agent.mjs'),
    `
    export default () => ({sealed}) => sealed
      ? { name:'submit',text:JSON.stringify(${JSON.stringify(example)}) }
      : { name:'get_tests' }
  `,
  )
  const single = run('play', '--agent', './agent.mjs', '--draft', 'draft.json')
  assert.equal(single.status, 0, single.stderr)
  const exported = await parseRecord(JSON.parse(single.stdout))
  assert.equal(exported.questions[0].title, forgeExampleBatch()[0].title)
  assert.deepEqual(exported.trials[0].submission, example)
})
