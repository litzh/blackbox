import { useRef, useState } from 'react'
import { ArrowRight, CheckCheck, Download, FileUp, FlaskConical } from 'lucide-react'
import { forgeExampleBatch, forgePuzzleSchema } from 'blackbox/forge'
import { openForgePuzzle } from 'blackbox/forge/play'
import { puzzles } from 'blackbox/examples'
import wasmUrl from 'quickjs-wasi/quickjs.wasm?url'
import { read, save } from './files.ts'

export type Opened = Awaited<ReturnType<typeof openForgePuzzle>>

const format = (value: unknown) => JSON.stringify(value, null, 2)

export function Workshop({
  active,
  install,
  enter,
}: {
  active?: Opened
  install: (p: Opened) => void
  enter: () => void
}) {
  const field = useRef<HTMLInputElement>(null)
  const [draft, edit] = useState(() => format(forgeExampleBatch()[0]))
  const [validated, remember] = useState('')
  const [busy, wait] = useState(false)
  const [message, report] = useState('')
  const [result, show] = useState('')
  const [code, setCode] = useState('function solve(input) {\n  return input\n}')
  const verified = active && validated === draft ? active : undefined
  function change(text: string) {
    edit(text)
    report('')
    show('')
  }
  async function attempt(fn: () => unknown) {
    wait(true)
    report('')
    try {
      await fn()
    } catch (e) {
      report(
        e instanceof SyntaxError
          ? '请检查 JSON 格式。'
          : e instanceof Error
            ? e.message.slice(0, 240)
            : '无法处理文件',
      )
    } finally {
      wait(false)
    }
  }
  function verify() {
    void attempt(async () => {
      const raw = JSON.parse(draft)
      const wasm = await WebAssembly.compile(await (await fetch(wasmUrl)).arrayBuffer())
      const opened = await openForgePuzzle(raw, wasm, { existing: puzzles })
      install(opened)
      remember(draft)
      show('')
    })
  }
  return (
    <div className="workshop">
      <section>
        <div className="page-head">
          <h2>出题工坊</h2>
          <div className="actions">
            <button disabled={busy} onClick={() => field.current?.click()}>
              <FileUp />
              导入题目
            </button>
            <button
              disabled={busy}
              onClick={() => {
                void attempt(() => {
                  const data = forgePuzzleSchema.parse(JSON.parse(draft))
                  save(data.slug, data)
                })
              }}
            >
              <Download />
              导出题目
            </button>
            <input
              hidden
              type="file"
              accept=".json"
              aria-label="选择题目文件"
              ref={field}
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (file) void attempt(async () => change(format(await read(file))))
              }}
            />
          </div>
        </div>
        <p>从示例开始修改，或导入一份 JSON 题目。切换页面会保留草稿，刷新前请导出。</p>
        <textarea
          className="source"
          aria-label="题目草稿"
          readOnly={busy}
          spellCheck={false}
          value={draft}
          onChange={(e) => change(e.target.value)}
        />
      </section>
      <aside>
        <strong>
          <FlaskConical />
          题目自测
        </strong>
        <p>
          用 validate 限制输入，generate 生成用例，solve 给出正确输出。修改规则后，记得更新题面和
          checks 里的自测答案。
        </p>
        <button className="primary" disabled={busy} onClick={verify}>
          <CheckCheck />
          {busy ? '处理中…' : '验证题目'}
        </button>
        {message && <p role="alert">{message}</p>}
        {verified && (
          <>
            <p role="status">{verified.puzzle.title} · 已通过验证</p>
            <button disabled={busy} onClick={enter}>
              试玩此题 <ArrowRight />
            </button>
            <h3>验证另一种解法</h3>
            <p>用同一批用例比对两个 solve 函数。</p>
            <textarea
              aria-label="自测解法"
              className="source"
              value={code}
              spellCheck={false}
              readOnly={busy}
              onChange={(e) => {
                show('')
                setCode(e.target.value)
              }}
            />
            <button
              disabled={busy}
              onClick={() => {
                void attempt(async () => {
                  const r = await verified.compare(code)
                  show(
                    r.error ??
                      '通过 ' +
                        r.matched +
                        ' / ' +
                        r.total +
                        (r.exact ? ' · 全部一致' : ' · 有差异'),
                  )
                })
              }}
            >
              对比解法
            </button>
            {result && <p role="status">{result}</p>}
          </>
        )}
      </aside>
    </div>
  )
}
