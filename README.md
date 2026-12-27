# BlackBox · 黑盒解谜

观察样例，给未知函数输入数据，根据返回值推断规律。领卷后停止查询，提交四个预测。自动玩家还可以提交 JavaScript 函数，另用 64 个输入复测。两项成绩分别记录。

## 在本机玩

使用 Node.js 24 或更高版本，在仓库根目录运行以下命令，然后打开 Vite 输出的地址。

```sh
npm ci
npm run dev
```

选择一道题，输入数字、列表或在棋盘上绘图，调用黑盒并观察查询记录。准备好后领卷，也可以等查询次数用尽时自动领卷。想观察策略如何推理，可以运行 AI 演示。

网页无需账号、模型密钥或后端服务。进度仅保留在当前页面，换局或刷新前可导出已交卷记录和工坊草稿。回放按记录展示当时的输入与输出，导入时不会执行其中的程序。草稿含完整解法，分享前请注意。

## 自动解谜与出题

```sh
npm run play -- --puzzle 01 --out replay.json
npm run batch -- --workers 2 --out report.json
npm run play -- --draft my-puzzle.json
```

单局和批量结果均可导入网页回放。内置策略 `infer` 从有限的候选规律中推断答案，遇到新规则可能猜错。通过 `--agent ./agent.mjs` 接入自己的策略或模型。该模块直接在本机运行，请只加载可信代码。

- [Runner 与批量运行](kit/RUNNER.md)介绍决策接口、取消、并发与回放格式。
- [出题工坊](kit/FORGE.md)介绍如何编写、校验和试玩草稿，以及如何对照独立实现和自测结果。

## 作为库使用

```js
import { puzzles } from 'blackbox/examples'
import { play, recordGame } from 'blackbox/runner'
import { checkCode } from 'blackbox/sandbox/node'

const puzzle = puzzles[0]
const trial = await play({ puzzle, agent: 'infer', checkCode })
const replay = await recordGame(puzzle, trial)
console.log(trial.grading?.passed, trial.code?.passed, replay.name)
```

`blackbox/puzzles` 和 `blackbox/protocol` 定义规则、出卷和交互。`blackbox/record` 与 `blackbox/replay` 负责快照、复判和回放。`blackbox/forge` 与 `blackbox/selftest` 提供出题和自测协议。程序复测可选用 Node.js 或浏览器 Worker 中的 QuickJS，也可由宿主注入执行器。

网页宿主可使用 `blackbox/ui` 的 `Playground` 和回放组件，引入 `blackbox/ui/style.css`，并提供 React 19、React DOM 和 lucide-react。纯命令行或引擎用户无需安装这些界面依赖。

本仓库附带六道独立示例。[LLMBench](https://github.com/litzh/llmbench) 管理自己的正式评测集、模型接入、隔离、调度、审核与成绩。示例题号只在本地题库内有效。

## 开发与验证

```sh
npm run check
npm test
npm run test:install
npx playwright install chromium
npm run test:web
npm run build:web
npm pack
```

已有 Chromium 时可以设置 `CHROMIUM_BIN` 指向可执行文件。静态页面输出到 `apps/web/dist/`。修改库源码后执行 `npm run build` 更新 `dist/`。安装源码归档的宿主需提供 TypeScript 5.9 并先调用 `blackbox/build` 的 `ensureBuilt()`。使用 `npm pack` 生成的安装包已包含编译产物。
