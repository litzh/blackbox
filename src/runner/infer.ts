import { canonical } from '../common.ts'
import type { Example, Tiles, Value } from '../puzzles.ts'
import type { Agent, Observation } from './session.ts'

type Guess = {
  rule: string
  predict: (value: Value) => Value
  solution: string
}

// A deliberately small hypothesis space. Each predictor is self-contained
// so the same function can be sent to the independent program checker.
function hypotheses(kind: Observation['kind'], pairs: Example[]) {
  const choices: Guess[] = []
  function add<T extends Value>(rule: string, fn: (x: T) => Value, source = fn.toString()) {
    choices.push({
      rule,
      predict: fn as Guess['predict'],
      solution: 'function solve(input) { return (' + source + ')(input) }',
    })
  }
  if (kind === 'number') {
    const first = pairs[0]
    const second = pairs.find((x) => x.input !== first.input)
    if (second) {
      const x = Number(first.input)
      const y = Number(first.output)
      const a = (Number(second.output) - y) / (Number(second.input) - x)
      const b = y - a * x
      if (Number.isSafeInteger(a) && Number.isSafeInteger(b)) {
        add<number>('输入乘以 ' + a + ' 后加上 ' + b, (n) => a * n + b, 'x => ' + a + ' * x + ' + b)
      }
    }
    add<number>('将十进制各位数字相加', (x) => [...String(x)].reduce((s, d) => s + Number(d), 0))
    add<number>('十进制位数', (x) => String(x).length)
    add<number>('十进制数字逆序', (x) => Number([...String(x)].reverse().join('')))
    add<number>('取最大的一位数字', (x) => Math.max(...String(x).split('').map(Number)))
    add<number>('取平方', (x) => x * x)
  } else if (kind === 'list') {
    add<number[]>('将元素逆序', (xs) => [...xs].reverse())
    add<number[]>('按数字升序排列', (xs) => [...xs].sort((a, b) => a - b))
    add<number[]>('按数字降序排列', (xs) => [...xs].sort((a, b) => b - a))
    add<number[]>('按首次出现的顺序去重', (xs) => [...new Set(xs)])
    add<number[]>('向左轮换一个位置', (xs) => [...xs.slice(1), xs[0]])
    add<number[]>('向右轮换一个位置', (xs) => [xs[xs.length - 1], ...xs.slice(0, -1)])
  } else if (kind === 'digits') {
    add<string>('将字符逆序', (x) => [...x].reverse().join(''))
    add<string>('按数字升序排列', (x) => [...x].sort().join(''))
    add<string>('按数字降序排列', (x) => [...x].sort().reverse().join(''))
    add<string>('按首次出现的顺序去重', (x) => [...new Set(x)].join(''))
  } else if (kind === 'grid') {
    add<string[]>('计算亮起的格子总数', (grid) => grid.join('').split('#').length - 1)
    add<string[]>('计算未亮起的格子总数', (grid) => grid.join('').split('.').length - 1)
    add<string[]>('计算有亮格的行数', (grid) => grid.filter((row) => row.includes('#')).length)
  } else if (kind === 'tiles') {
    add<Tiles>('左右拼接两块图案，再向下镜像', ({ a, b }) => [
      a[0] + b[0],
      a[1] + b[1],
      a[1] + b[1],
      a[0] + b[0],
    ])
    add<Tiles>('左右拼接两块图案，再向下重复', ({ a, b }) => [
      a[0] + b[0],
      a[1] + b[1],
      a[0] + b[0],
      a[1] + b[1],
    ])
    add<Tiles>('上下拼接两块图案，再向右重复', ({ a, b }) => [...a, ...b].map((r) => r + r))
  }
  add<Value>('保持输入不变', (x) => x)
  return choices
}

// Probe only public inputs. The first probe is always a known legal value.
// For bounded integer domains, also try the endpoints and a middle value.
function probes(view: Observation) {
  const inputs = [view.initial]
  if (view.kind === 'number') {
    const properties = view.tools[0].parameters.properties as { input?: Record<string, unknown> }
    const { type, minimum, maximum } = properties.input ?? {}
    if (type === 'integer' && typeof minimum === 'number' && typeof maximum === 'number') {
      inputs.push(minimum, maximum, Math.floor((minimum + maximum) / 2))
    }
  }
  return inputs
}

export function createInferenceAgent(): Agent {
  return (view) => {
    const pairs = [...view.examples, ...view.log]
    const matches = hypotheses(view.kind, pairs).filter(({ predict }) =>
      pairs.every(({ input, output }) => canonical(predict(input)) === canonical(output)),
    )
    if (!view.sealed) {
      const next = probes(view).find(
        (x) => !pairs.some((pair) => canonical(pair.input) === canonical(x)),
      )
      if (next !== undefined && (view.log.length === 0 || matches.length !== 1)) {
        return { name: 'query', input: next }
      }
      if (!view.tools.some((tool) => tool.name === 'get_tests'))
        return { name: 'query', input: view.initial }
      return { name: 'get_tests' }
    }
    const constant = pairs[0].output
    const best = matches[0] ?? {
      rule: '没有候选规律与全部观察一致，暂用第一个样例的输出。',
      predict: () => constant,
      solution: 'function solve(input) { return ' + JSON.stringify(constant) + ' }',
    }
    const { rule, solution, predict } = best
    return {
      name: 'submit',
      text: JSON.stringify({ rule, solution, answers: view.tests!.map(predict) }),
    }
  }
}
