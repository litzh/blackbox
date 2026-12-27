// This entry must be mountable on its own alongside QuickJS in a read-only container.
import { QuickJS } from 'quickjs-wasi'
import type { Example, Value } from '../puzzles.ts'

export type WasmSource = BufferSource | WebAssembly.Module
export interface VerifyRequest {
  seed: number
  validate: string
  generate: string
  solve: string
  initial: Value
  samples: Value[]
  tests: Value[]
  checks?: [Value, Value][]
  probeInputs?: Value[]
}
type Failure = { ok: false; error: string; detail?: string }
export type VerifyWorkerResult =
  | {
      ok: true
      initial: Example
      examples: Example[]
      tests: Example[]
      hidden: Example[]
      reserve: Example[]
      probes: Example[]
    }
  | Failure
export type ReimplWorkerResult = { ok: true; outputs: string[] } | Failure
export type QueryWorkerResult = { ok: true; output: Value } | Failure
type Verify = VerifyRequest & { op: 'verify' }
type Reimpl = { op: 'reimpl'; solution: string; inputs: Value[] }
type Query = { op: 'query'; validate: string; solve: string; input: Value }

// Only JSON data crosses this boundary. Even generated programs run in the guest.
// Use JSON.parse so that user-provided "__proto__" remains a plain JSON property.
function literal(value: unknown) {
  return 'JSON.parse(' + JSON.stringify(JSON.stringify(value)) + ')'
}

function read(vm: QuickJS, expr: string, limit = 2048) {
  const handle = vm.evalCode('JSON.stringify(' + expr + ')')
  try {
    const text = handle.toString()
    if (text.length > limit) throw Error('输出过长')
    return text
  } finally {
    handle.dispose()
  }
}

function query(vm: QuickJS, input: Value): QueryWorkerResult {
  if (read(vm, 'Boolean(validate(' + literal(input) + '))') !== 'true')
    return { ok: false, error: 'invalid_input', detail: '输入不符合题目格式要求' }
  return { ok: true, output: JSON.parse(read(vm, 'solve(' + literal(input) + ')')) }
}

export function runForgeJob(req: Verify, wasm: WasmSource): Promise<VerifyWorkerResult>
export function runForgeJob(req: Reimpl, wasm: WasmSource): Promise<ReimplWorkerResult>
export function runForgeJob(req: Query, wasm: WasmSource): Promise<QueryWorkerResult>
export async function runForgeJob(
  req: Verify | Reimpl | Query,
  wasm: WasmSource,
): Promise<VerifyWorkerResult | ReimplWorkerResult | QueryWorkerResult> {
  const memoryLimit = req.op === 'verify' ? 16 * 1024 * 1024 : 8 * 1024 * 1024
  const timeoutMs = req.op === 'verify' ? 3000 : req.op === 'reimpl' ? 2000 : 1000
  const deadline = performance.now() + timeoutMs
  const vm = await QuickJS.create({
    wasm,
    memoryLimit,
    interruptHandler: () => performance.now() > deadline,
  })
  try {
    if (req.op === 'verify') {
      const { validate, generate, solve, op, ...payload } = req
      vm.evalCode(validate + '\n;\n' + generate + '\n;\n' + solve).dispose()
      if (
        read(vm, '[typeof validate, typeof generate, typeof solve]') !==
        '["function","function","function"]'
      )
        return {
          ok: false,
          error: 'missing_functions',
          detail: '必须定义 validate(x)、generate(rand) 和 solve(x) 三个函数',
        }
      vm.evalCode(helper).dispose()
      return JSON.parse(read(vm, '__verifyAll(' + literal(payload) + ')', 8 * 1024 * 1024))
    }
    if (req.op === 'reimpl') {
      vm.evalCode(req.solution).dispose()
      if (read(vm, 'typeof solve') !== '"function"')
        return { ok: false, error: 'missing_solve', detail: '必须定义 solve(x) 函数' }
      const outputs = req.inputs.map((x) => {
        if (performance.now() > deadline) throw Error('timeout')
        return read(vm, 'solve(' + literal(x) + ')')
      })
      return { ok: true, outputs }
    }
    if (req.op === 'query') {
      vm.evalCode(req.validate + '\n;\n' + req.solve).dispose()
      return query(vm, req.input)
    }
    return { ok: false, error: 'unknown_op' }
  } catch (error) {
    if (performance.now() >= deadline) return { ok: false, error: 'timeout' }
    return { ok: false, error: 'runtime_error', detail: String(error).slice(0, 300) }
  } finally {
    vm.dispose()
  }
}

// Interactive play needs synchronous Puzzle.evaluate. A prepared VM is valid
// only for this puzzle; the deadline is renewed for each individual input.
export async function openEvaluator(validate: string, solve: string, wasm: WasmSource) {
  let deadline = performance.now() + 1000
  const vm = await QuickJS.create({
    wasm,
    memoryLimit: 8 * 1024 * 1024,
    interruptHandler: () => performance.now() > deadline,
  })
  let disposed = false
  function dispose() {
    if (!disposed) vm.dispose()
    disposed = true
  }
  try {
    vm.evalCode(validate + '\n;\n' + solve).dispose()
    return {
      evaluate(input: Value) {
        if (disposed) throw Error('试玩已结束')
        deadline = performance.now() + 100
        const result = query(vm, input)
        if (!result.ok) throw Error(result.detail ?? result.error)
        return result.output
      },
      dispose,
    }
  } catch (e) {
    dispose()
    throw e
  }
}

const helper = `
  function __canon(v) {
    if (Array.isArray(v)) return '[' + v.map(__canon).join(',') + ']';
    if (v && typeof v === 'object') {
      return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + __canon(v[k])).join(',') + '}';
    }
    return JSON.stringify(v);
  }
  function __clone(v) { return JSON.parse(JSON.stringify(v)); }
  function __checkValid(x) {
    const orig = __canon(x);
    const copy = __clone(x);
    const ok = Boolean(validate(copy));
    if (__canon(copy) !== orig) throw new Error('validate 不可修改输入');
    return ok;
  }
  function __runSolve(x) {
    const orig = __canon(x);
    const c1 = __clone(x);
    const o1 = solve(c1);
    if (__canon(c1) !== orig) throw new Error('solve 不可修改输入');
    const j1 = JSON.stringify(o1);
    if (typeof j1 !== 'string' || j1.length > 2048) throw new Error('solve 输出不可序列化或超过 2048 字节');
    const c2 = __clone(x);
    const o2 = solve(c2);
    if (__canon(c2) !== orig || __canon(JSON.parse(j1)) !== __canon(o2)) throw new Error('solve 结果不确定（两次调用输出不同）');
    return JSON.parse(j1);
  }
  function __verifyAll(payload) {
    let seed = (payload.seed >>> 0);
    function rand(max) {
      if (!Number.isSafeInteger(max) || max <= 0) throw new Error('rand 上界须为正整数');
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return Math.floor((seed * max) / 4294967296);
    }
    if (!__checkValid(payload.initial)) throw new Error('initial 未通过 validate 校验');
    const initialOut = __runSolve(payload.initial);

    for (const pair of payload.checks || []) {
      if (!__checkValid(pair[0])) throw new Error('checks 存在未通过 validate 的输入');
      const out = __runSolve(pair[0]);
      if (__canon(out) !== __canon(pair[1])) {
        throw new Error('checks 断言失败，输入 ' + JSON.stringify(pair[0]) + ' 实际输出 ' + JSON.stringify(out));
      }
    }

    const seen = new Set();
    function add(x, label) {
      if (!__checkValid(x)) throw new Error(label + ' 未通过 validate 校验：' + JSON.stringify(x));
      const key = __canon(x);
      if (seen.has(key)) throw new Error(label + ' 存在重复输入：' + JSON.stringify(x));
      seen.add(key);
      return { input: __clone(x), output: __runSolve(x) };
    }
    const examples = payload.samples.map(x => add(x, 'samples'));
    const tests = payload.tests.map(x => add(x, 'tests'));
    const hidden = [];
    const reserve = [];
    function fill(arr, target) {
      for (let i = 0; arr.length < target; i++) {
        if (i >= 4096) throw new Error('generate 无法在 4096 次内生成足够的不重复合法输入（已生成 ' + arr.length + '/' + target + '）');
        const x = generate(rand);
        if (x === undefined || !__checkValid(x)) throw new Error('generate 生成了未通过 validate 的输入');
        const key = __canon(x);
        if (!seen.has(key)) {
          seen.add(key);
          arr.push({ input: __clone(x), output: __runSolve(x) });
        }
      }
    }
    fill(hidden, 64);
    fill(reserve, 60);

    const probes = [];
    for (const p of payload.probeInputs || []) {
      try {
        if (__checkValid(p)) probes.push({ input: p, output: __runSolve(p) });
      } catch {}
    }
    return {
      ok: true,
      initial: { input: payload.initial, output: initialOut },
      examples,
      tests,
      hidden,
      reserve,
      probes,
    };
  }
`
