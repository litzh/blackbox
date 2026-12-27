import { createRoot } from 'react-dom/client'
import { useState, useRef, useEffect, lazy, Suspense } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Bot,
  Boxes,
  CircleHelp,
  History,
  Download,
  FileUp,
  FlaskConical,
  Grid3X3,
  Hash,
  ListOrdered,
  Puzzle as PuzzleIcon,
  RotateCcw,
  ScanLine,
  Sigma,
  Sparkles,
  Trophy,
  WandSparkles,
} from 'lucide-react'
import { puzzles } from 'blackbox/examples'
import { gradeAnswers } from 'blackbox/record'
import { parseReplay, recordManual, type ReplayFile } from 'blackbox/replay'
import { play as automate, recordGame } from 'blackbox/runner'
import { checkCode } from 'blackbox/sandbox/browser'
import { Dialog, Practice, Replay, Pair, newPlay, type Play } from 'blackbox/ui'
import { read, save } from './files.ts'
import { Probe } from './Machine.tsx'
import type { Opened } from './Workshop.tsx'
import mark from './mark.svg'
import 'blackbox/ui/style.css'
import './style.css'

const Workshop = lazy(async () => ({ default: (await import('./Workshop.tsx')).Workshop }))
const pages = ['解谜台', '出题工坊', '回放'] as const
type Page = (typeof pages)[number]
const icons = [Boxes, Sigma, Grid3X3, ListOrdered, Hash, ScanLine, WandSparkles]

function App() {
  const [page, go] = useState<Page>('解谜台')
  const [modal, open] = useState<'rules' | 'restart'>()
  const [visitedWorkshop, showWorkshop] = useState(false)
  const [custom, setCustom] = useState<Opened>()
  const [working, wait] = useState(false)
  const [selected, select] = useState(puzzles[0].id)
  const [games, store] = useState<Record<string, Play>>({})
  const [error, fail] = useState('')
  const file = useRef<HTMLInputElement>(null)
  const [record, view] = useState<{ file: ReplayFile; key: number; auto: boolean }>()
  useEffect(() => () => custom?.dispose(), [custom])
  const list = custom ? [...puzzles, custom.puzzle] : puzzles
  const index = list.findIndex((q) => q.id === selected)
  const p = list[index]
  const state = games[p.id] ?? newPlay(p)
  const score = (i: number) => {
    const q = list[i]
    const s = games[q.id]
    return s?.answers && gradeAnswers(q, s, s.answers).passed
  }
  const cleared = list.filter((_, i) => score(i) === 4).length
  function setCurrent(v: Play) {
    store((prev) => ({ ...prev, [p.id]: v }))
  }
  function choose(id: string) {
    fail('')
    select(id)
    go('解谜台')
  }
  function replay(data: ReplayFile, auto = false) {
    view({ file: data, key: Date.now(), auto })
    fail('')
    go('回放')
  }
  async function demo() {
    wait(true)
    fail('')
    try {
      const trial = await automate({ puzzle: p, checkCode, agent: 'infer' })
      replay(await recordGame(p, trial), true)
    } catch (e) {
      fail(e instanceof Error ? e.message : '演示未能完成')
    } finally {
      wait(false)
    }
  }
  return (
    <>
      <header className="mast">
        <div className="wrap">
          <div className="brand">
            <img alt="" src={mark} />
            BlackBox
          </div>
          <nav aria-label="功能">
            {pages.map((name, i) => {
              const Icon = [PuzzleIcon, FlaskConical, History][i]
              return (
                <button
                  key={name}
                  disabled={working}
                  aria-current={page === name ? 'page' : undefined}
                  onClick={() => {
                    if (name === '出题工坊') showWorkshop(true)
                    fail('')
                    go(name)
                  }}
                >
                  <Icon />
                  {name}
                </button>
              )
            })}
          </nav>
          <button className="text" onClick={() => open('rules')}>
            <CircleHelp />
            玩法
          </button>
        </div>
      </header>
      <main className="wrap bx">
        {error && <p role="alert">{error}</p>}
        {page === '解谜台' && (
          <div className="desk">
            <aside className="drawer">
              <div className="row">
                <h2>谜题目录</h2>
                <small>
                  {cleared} / {list.length} 已破解
                </small>
              </div>
              <select
                aria-label="切换谜题"
                value={p.id}
                onChange={(e) => choose(e.target.value)}
                disabled={working}
              >
                {list.map((q) => (
                  <option key={q.id} value={q.id}>
                    {q.id} · {q.title}
                  </option>
                ))}
              </select>
              <div className="puzzles">
                {list.map((q, i) => {
                  const Icon = icons[i] ?? Boxes
                  const passed = score(i)
                  return (
                    <button
                      key={q.id}
                      disabled={working}
                      aria-pressed={selected === q.id}
                      onClick={() => choose(q.id)}
                    >
                      <Icon />
                      <span>{q.title}</span>
                      {passed === 4 ? (
                        <Trophy aria-label="已破解" />
                      ) : passed != null ? (
                        <small>{passed} / 4</small>
                      ) : (
                        <small>{q.id}</small>
                      )}
                    </button>
                  )
                })}
              </div>
              <p>
                观察样例，自由试验。
                <br />
                预测 4 个输出，全对即破解。
              </p>
            </aside>
            <article>
              <div className="page-head">
                <div className="title">
                  <div className="serial">
                    谜题 {p.id}{' '}
                    <span aria-label={'难度 ' + p.level}>
                      {[1, 2, 3, 4, 5].map((i) => (
                        <i key={i} className={i <= p.level ? 'lit' : ''} />
                      ))}
                    </span>
                  </div>
                  <h1>{p.title}</h1>
                </div>
                <div className="actions">
                  <button disabled={working} onClick={() => void demo()}>
                    <Bot />
                    {working ? '探索中…' : 'AI 演示'}
                  </button>
                  <button disabled={working} onClick={() => open('restart')}>
                    <RotateCcw />
                    重开
                  </button>
                </div>
              </div>
              <p>{p.description}</p>
              <div className="samples">
                <h3>已知样例</h3>
                <div className="bx-examples">
                  {p.examples.map((pair, i) => (
                    <Pair key={i} pair={pair} />
                  ))}
                </div>
              </div>
              <Practice
                key={p.id}
                p={p}
                play={state}
                set={setCurrent}
                Probe={Probe}
                next={() => choose(list[(index + 1) % list.length].id)}
              />
              {state.answers && (
                <div className="actions postgame">
                  <button onClick={() => replay(recordManual(p, state))}>
                    <History />
                    回看本局
                  </button>
                  <button onClick={() => save('blackbox-' + p.id, recordManual(p, state))}>
                    <Download />
                    导出本局
                  </button>
                </div>
              )}
              {!state.log.length && !state.sealed && (
                <div className="empty">
                  <History />
                  查询记录会出现在这里
                </div>
              )}
            </article>
          </div>
        )}
        <div hidden={page !== '出题工坊'}>
          {visitedWorkshop && (
            <Suspense fallback={<p>准备工坊…</p>}>
              <Workshop
                active={custom}
                install={(next) => {
                  setCustom(next)
                  store((prev) => ({ ...prev, [next.puzzle.id]: newPlay(next.puzzle) }))
                }}
                enter={() => {
                  if (custom) choose(custom.puzzle.id)
                }}
              />
            </Suspense>
          )}
        </div>
        {page === '回放' && (
          <section className="archive">
            <div className="page-head">
              <h2>解谜回放</h2>
              <div className="actions">
                <button onClick={() => file.current?.click()}>
                  <FileUp />
                  导入回放
                </button>
                {record && (
                  <button onClick={() => save('blackbox-replay', record.file)}>
                    <Download />
                    导出回放
                  </button>
                )}
              </div>
            </div>
            {record ? (
              <>
                <p>
                  {record.file.kind === 'blackbox' ? record.file.model + ' · 模型记录' : '手动解谜'}{' '}
                  · 仅回看已保存的过程和结果
                </p>
                <Replay key={record.key} data={record.file} autoPlay={record.auto} />
              </>
            ) : (
              <div className="placeholder">
                <Sparkles />
                <h2>想看看自动玩家怎么解谜？</h2>
                <p>用内置推理策略挑战「{p.title}」，或导入一份 JSON 回放。</p>
                <button className="primary" disabled={working} onClick={() => void demo()}>
                  <Bot />
                  {working ? '探索中…' : 'AI 演示'}
                  <ArrowRight />
                </button>
              </div>
            )}
            <button className="text" onClick={() => choose(p.id)}>
              <ArrowLeft />
              返回解谜台
            </button>
          </section>
        )}
        <input
          hidden
          ref={file}
          type="file"
          accept=".json"
          aria-label="选择回放文件"
          onChange={async (e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (!f) return
            try {
              replay(await parseReplay(await read(f)))
            } catch {
              fail('无法读取回放。请选择有效的 BlackBox 回放 JSON，文件不超过 8 MiB。')
            }
          }}
        />
      </main>
      {modal === 'rules' && (
        <Dialog title="怎么玩？" close={() => open(undefined)}>
          <ol>
            <li>每题的黑盒藏着一个确定的规则。观察已知样例，试着猜猜输入如何变为输出。</li>
            <li>
              自己输入，或点击「随机输入」，再运行黑盒。每次查询扣一次机会，记录会一直保留到本局结束。
            </li>
            <li>
              有把握时领取试卷。查询用尽时会自动领卷，此后不能再查询。预测四个新输入的输出，提交后揭晓规律。
            </li>
            <li>AI 演示使用本地推理策略，独立开局，不消耗你的查询次数。回放会展示答案。</li>
          </ol>
          <p>进度只保留到刷新页面。请在离开前导出需要的回放和题目。</p>
        </Dialog>
      )}
      {modal === 'restart' && (
        <Dialog title="重开这一题？" close={() => open(undefined)}>
          <p>本题的记录和答案将被清空，其他题目保持不变。</p>
          <div className="bottomActions">
            <button onClick={() => open(undefined)}>取消</button>
            <button
              className="primary"
              onClick={() => {
                setCurrent(newPlay(p))
                open(undefined)
              }}
            >
              重新开始
            </button>
          </div>
        </Dialog>
      )}
    </>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
