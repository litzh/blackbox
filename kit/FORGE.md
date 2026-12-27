# BlackBox 出题工坊

先打开网页的工坊，用示例修改一处规则或一个样例，运行校验后再试玩。保存草稿时导出单题 JSON。草稿包含完整解法，适合自己调试和备份。给别人解题时只展示题面、公开样例和查询入口。

也可以从命令行读取网页导出的草稿，让自动玩家解题，并把回放导入网页查看查询过程。

```sh
npm run play -- --draft puzzle.json --out replay.json
```

## 草稿格式

在游戏仓库中执行 `npm run build`，再运行下面的命令即可打印一份可导入的示例。

```sh
node --input-type=module -e "import { forgeExampleBatch } from 'blackbox/forge'; console.log(JSON.stringify(forgeExampleBatch()[0], null, 2))"
```

| 字段 | 含义 |
| --- | --- |
| `slug`、`title` | 使用小写字母开头的短名和中性标题，避免透露答案 |
| `kind` | 编辑器可选 `number`、`digits`、`list`、`grid`、`tiles`、`json` |
| `level`、`limit` | 难度 1～5，每局查询 1～60 次 |
| `description`、`rule` | 前者说明输入输出格式，后者写出完整规律和边界条件 |
| `initial`、`samples`、`tests` | 初始输入、1～12 个公开样例输入、4 个试题输入。样例与试题不能重复 |
| `checks` | 可选的断言数组，每个元素为 `[输入, 输出]` |
| `validate`、`generate`、`solve` | 字符串形式的三个 JavaScript 函数，分别校验输入、生成随机输入和计算答案 |

`generate(rand)` 用 `rand(max)` 生成 0 到 max−1 的整数。题目需要在样例之外提供 128 个互不相同的合法输入，用于试题、程序复测和备用池。`validate(x)` 与 `solve(x)` 不应修改输入或依赖任何全局状态。详细格式可用 `forgeAuthorGuide()` 查看。

## 校验与试玩

```js
import { readFileSync } from 'node:fs'
import { forgeExampleBatch } from 'blackbox/forge'
import { openForgePuzzle } from 'blackbox/forge/play'
import { fresh, advance } from 'blackbox/protocol'

const wasm = await WebAssembly.compile(
  readFileSync(new URL(import.meta.resolve('quickjs-wasi/quickjs.wasm'))),
)
const draft = forgeExampleBatch()[0]
const opened = await openForgePuzzle(draft, wasm)
try {
  console.log(opened.verified.metrics)
  const turn = advance(opened.puzzle, fresh(), { name: 'query', input: [4, 2, 1] })
  console.log(turn.log[0])
  const check = await opened.compare(draft.solve)
  console.log(check.matched, check.total)
} finally {
  opened.dispose()
}
```

浏览器可从打包工具提供的本地 WASM URL 获取字节并用 `WebAssembly.compile` 编译。草稿中的函数只在有时间和内存限制的 QuickJS 中运行。页面切换草稿或结束试玩时释放旧实例。

`openForgePuzzle(draft, wasm, { id: '99', existing: puzzles })` 可指定未占用的题号和用于查重的现有题库。校验会检查样例、试题、备用输入和程序复测输入，并复算断言。与已有题目至少有 4 条可比探测且输出完全相同，就会提示行为重复。

## 复现与自测

盲写复现时只给复现者输入输出格式、公开样例和文字规则。收到其 `function solve(x) { ... }` 字符串后交给 `opened.compare`。原答案留在调用方，复现程序只接收输入。结果包含匹配数量和最多 5 个反例。全部匹配说明通过所选用例，还应人工检查描述与边界条件。

需要模拟新玩家解题时，`blackbox/selftest` 提供 `selftestQuery`、`selftestPaper` 和 `scoreSelftest`。从 `{ log: [], sealed: false }` 开始，用新状态继续下一次查询。至少查询 3 个不同的新输入，最多查询 60 次。领卷后不能继续查询。4 道预测和 64 道程序复测全部正确才算解出。仓库中的 `tests/forge.test.mjs` 展示了调用方法。

`renderPuzzleTs` 供作者审阅和维护题目源码。生成文件包含草稿中的函数，导入前应审核完整源码。接收他人草稿时用 JSON 和 `openForgePuzzle`。
