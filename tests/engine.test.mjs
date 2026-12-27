import assert from 'node:assert/strict'
import test from 'node:test'
import { advance, compileRule, fresh, gradeAnswers, regradeRecord } from 'blackbox'
import { puzzles } from 'blackbox/examples'
import { gradeExam, previewPaper, puzzle, query } from 'blackbox/exam'
import { parseReplay, recordManual, replayEntries } from 'blackbox/replay'
import { play, recordGame } from 'blackbox/runner'
import { checkCode, sandbox } from 'blackbox/sandbox/node'

test('查询排除原题与备用输入，关卷后只能作答，手动回放不包含隐藏用例', async () => {
  for (const p of puzzles) {
    const inputs = [p.tests[0], p.hidden[0], p.reserve[0], p.tests[0]]
    let s = fresh()
    for (const { input } of inputs) s = advance(p, s, { name: 'query', input })
    const state = advance(p, s, { name: 'get_tests' })
    assert.throws(() => advance(p, state, { name: 'query', input: p.initial }), /已关闭/)
    const seen = new Set([...p.examples, ...inputs].map(({ input }) => JSON.stringify(input)))
    const all = [...state.paper.tests, ...state.paper.hidden].map((x) => JSON.stringify(x))
    assert.equal(new Set(all).size, 68)
    assert.ok(all.every((x) => !seen.has(x)))
    const answers = state.paper.tests.map((x) => p.evaluate(x).output)
    const file = recordManual(p, { ...state, answers })
    assert.ok(!('hidden' in file))
    const [entry] = replayEntries(await parseReplay(JSON.parse(JSON.stringify(file))))
    assert.deepEqual(entry.grading, gradeAnswers(p, state, answers))
    assert.equal(entry.grading.passed, 4)
  }
})

test('回放只读导入，复判使用可信规则，拒绝更改后的查询与试卷', async () => {
  const [p] = puzzles
  const original = await recordGame(p, await play({ puzzle: p, checkCode }))
  const file = structuredClone(original)
  file.trials[0].grading.passed = 0
  file.trials[0].code.passed = 0
  file.questions[0].rule = '改过的规律'
  const parsed = await parseReplay(file)
  assert.equal(parsed.trials[0].code.passed, 0)
  assert.deepEqual(await regradeRecord(parsed, [p], checkCode), original)
  const invalid = structuredClone(parsed)
  invalid.trials[0].paper.hidden.pop()
  await assert.rejects(parseReplay(invalid))
  invalid.trials[0].paper.hidden.push(123456)
  let invoked = false
  await assert.rejects(
    regradeRecord(invalid, [p], () => {
      invoked = true
    }),
    /试卷/,
  )
  assert.equal(invoked, false)
  parsed.trials[0].log[0].output = -1
  await assert.rejects(regradeRecord(parsed, [p], checkCode), /查询记录/)
})

test('有限域黑盒仅保存编译表，可变试卷按原始查询复判，程序复测独立计分', async () => {
  const q = {
    exploration: { minQueries: 1, maxQueries: 3 },
    paper: { predictions: 2, verification: 8, policy: 'closed' },
    implementation: await compileRule(
      {
        type: 'custom',
        input: { type: 'integer', min: 0, max: 30 },
        output: 'integer',
        description: '输入整数',
        seed: 3,
        examples: [{ input: 1, output: 5 }],
        solve: 'function solve(x){return x*3+2}',
      },
      sandbox,
    ),
  }
  assert.ok(!('solve' in q.implementation))
  const rule = puzzle(new Map(), q)
  const { state, expected } = previewPaper(q, rule, [3, 4, 5])
  assert.equal(state.issuedBy, 'auto')
  assert.throws(() => query(q, rule, state, 1), /关闭/)
  const answer = { ...expected, program: 'function solve(){ return -1 }' }
  const result = await gradeExam(q, rule, { answer, evidence: state }, sandbox)
  assert.equal(result.score, 2)
  assert.equal(result.metrics.programPassed, 0)
  assert.equal(result.metrics.programTotal, 8)
  state.log[0].output = 0
  await assert.rejects(gradeExam(q, rule, { answer, evidence: state }, sandbox), /查询结果/)
})

test('程序只能访问沙箱，异常中不回传复测输入', async () => {
  const tests = [{ input: 'private', output: true }]
  assert.deepEqual(
    await checkCode(
      tests,
      "function solve(){return typeof process==='undefined' && typeof fetch==='undefined'}",
    ),
    { passed: 1 },
  )
  const failure = await checkCode(tests, 'function solve(x){throw Error(x)}')
  assert.equal(failure.passed, 0)
  assert.doesNotMatch(failure.error, /private/)
})
