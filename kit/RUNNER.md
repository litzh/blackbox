# 自动解谜和批量运行

## 直接挑战

用 Node.js 24+ 在仓库根目录运行。内置策略完全离线，无需模型密钥。

```sh
npm ci
npm run play -- --puzzle 01 --out replay.json
npm run batch -- --workers 2 --out report.json
npm run batch -- --puzzle 04 --puzzle 02
npm run play -- --draft my-puzzle.json
```

已安装编译包的项目可用 `npx --no-install blackbox list` 查看题号，使用 `blackbox play` 和 `blackbox batch` 代替上面的 npm 脚本。

- 单局默认挑战第一题，批量默认挑战全部示例。批次可重复指定不同的 `--puzzle`，结果按参数顺序返回。
- 将工坊导出的单题 JSON 文件传给 `--draft`，验证通过后就能挑战。批量支持同时指定最多 12 个草稿文件。草稿和示例题分批运行。
- `--timeout` 设置单题作答时限，单位为秒，默认 60 秒，可选范围 1 到 3600 秒。批量的 `--workers` 控制并发数，命令行默认值为 2。
- 结果以可导入网页的 JSON 回放写入标准输出，进度写入标准错误。`--out` 只创建新文件。协议错误、超时、程序执行失败会记录在结果里，命令行以非零状态退出。正常交卷但没有答对所有题目，仍按完成处理。
- 回放包含规律、试卷、程序、查询记录和复测输入。请勿在解谜途中把回放交给其他参赛者。本地回放只用于查看，独立题库与评测题库各自维护身份信息。

内置的 `infer` 策略根据公开样例和查询结果排除不匹配的候选规律，包括线性函数、数位运算、序列变换和简单图案关系。若多个候选仍成立，取当前第一个。若无法匹配，则用首个样例的输出作为常数猜测。草稿中的新规律未必在候选范围内。

## 用自己的策略或模型

用 `--agent ./agent.mjs` 载入本地 ES 模块。每题调用一次默认导出的工厂，工厂同步返回一个决策函数。函数可异步调用模型，也可完全离线决策。例如，下面的简单策略假设黑盒给输入加上固定常数。

```js
// agent.mjs
export default function createAgent() {
  return (view) => {
    if (!view.log.length) return { name: 'query', input: view.initial }
    if (!view.sealed) return { name: 'get_tests' }
    const { input, output } = view.log[0]
    const delta = output - input
    return {
      name: 'submit',
      text: JSON.stringify({
        answers: view.tests.map((n) => n + delta),
        rule: '加上固定数值 ' + delta,
        solution: 'function solve(x) { return x + ' + delta + ' }',
      }),
    }
  }
}
```

```sh
npm run play -- --agent ./agent.mjs --puzzle 01
```

策略模块在本机以当前用户身份运行，只加载可信模块。提交的 `solution` 由独立的 QuickJS 环境复测。执行不可信策略时，宿主须提供独立隔离环境和策略通信通道。JavaScript 计时器只能中断等待中的异步操作，不能抢占占满主线程的同步代码。

决策函数接收 `(view, signal, usage)`。用 `signal` 取消正在等待的网络或进程操作。可把本次请求的输入、输出 token 数写入 `usage.input` 和 `usage.output`，没有统计时保留 `null`。

- `view.prompt` 是完整的作答提示。另有 `kind`、`initial`、`examples`、`tools` 和已查询的 `log`。每次决策收到独立的副本。
- `sealed` 为假时，每轮只能选择一次查询或领卷。查询结果放在下一轮 `view.result.output`，同一对象还提供剩余次数和时间。工具测试题必须先查一次。用完额度时自动领卷。
- `sealed` 为真时，只允许提交一次。即使模型接口仍需携带工具定义，此轮也必须关闭工具调用。`tests` 仅包含四个试卷输入。程序复测的输入和答案不会发给策略。
- 接入模型时，可用 `parseToolCall` 校验单次标准函数调用，返回值包含 `id` 和 `action`。决策函数返回 `{ ...action, id }`，Runner 会拒绝重复的调用编号。

## 在应用中调用

```js
import { puzzles } from 'blackbox/examples'
import { play, runBatch, recordGame, recordBatch } from 'blackbox/runner'
import { checkCode } from 'blackbox/sandbox/node'

const puzzle = puzzles[0]
const trial = await play({ puzzle, agent: 'infer', checkCode })
const replay = await recordGame(puzzle, trial)
console.log(trial.grading?.passed, trial.code?.passed, replay.name)

const trials = await runBatch({
  puzzles, workers: 2, checkCode,
  onProgress(done, total, result) { console.log(done, total, result.id) },
})
const archive = await recordBatch(puzzles, trials)
```

网页中可换用 `blackbox/sandbox/browser` 的 `checkCode`。省略执行器会保留预测成绩，并将程序复测标记为未配置。自定义策略直接将工厂作为 `agent` 传入。可用 `signal` 取消批次，单题决策错误会保存在当前题的 `error` 中，其他题继续运行。复测和预测独立计分。

`recordGame` 和 `recordBatch` 的最后一个可选参数为 `{ model, timeout }`。使用自定义策略或时限时，请填写相应信息。要复用已有模型传输层或外部判题器，可以直接调用 `runSession({ puzzle, decide, timeout, signal, onProgress })`。它完成交互和交卷校验，将复测与计分交给宿主。`runSession` 的进度回调面向宿主，含完整发卷状态，不能用作策略输入。
