import { useState, type ReactNode } from 'react'
import { ChevronRight, CircleCheck, LoaderCircle, RotateCcw, Clapperboard } from 'lucide-react'
import { hint, puzzleTags, tagLabel, type Puzzle } from '../puzzles.ts'
import type { BoxRecord } from '../record.ts'
import { count, testsFor, type Progress } from '../protocol.ts'
import { Log, Practice, TrialView, newPlay, type Play } from './Practice.tsx'
import { EntryPlayer } from './Replay.tsx'
import { Pair } from './Board.tsx'
import { Dialog } from './Dialog.tsx'

export interface PlaygroundProps {
  puzzles: Puzzle[]
  selected: string
  select: (id: string) => void
  tag: string
  setTag: (tag: string) => void
  record?: Pick<BoxRecord, 'questions' | 'trials'>
  player?: string
  live?: Progress
  checking?: boolean
  elapsed?: number
  sidebar?: ReactNode
  toolbar?: ReactNode
}

export function Playground({
  puzzles,
  selected,
  select,
  tag,
  setTag,
  record,
  player,
  live,
  checking,
  elapsed = 0,
  sidebar,
  toolbar,
}: PlaygroundProps) {
  const [games, gamesSet] = useState<Record<string, Play>>({})
  const [restarting, confirmRestart] = useState(false)
  const [playing, showReplay] = useState(false)
  const allTags = puzzleTags(puzzles)
  const running = !!live
  function pickTag(next: string) {
    setTag(next)
    const filtered = next ? puzzles.filter((q) => q.tags.includes(next)) : puzzles
    if (filtered.length && !filtered.some((q) => q.id === selected)) select(filtered[0].id)
  }

  const list = record?.questions ?? (tag ? puzzles.filter((q) => q.tags.includes(tag)) : puzzles)
  const p = list.find((q) => q.id === selected) ?? list[0]

  if (!p) return <p role="status">暂无可用谜题</p>
  const play = 'evaluate' in p ? (games[p.id] ?? newPlay(p)) : undefined
  const setPlay = (v: Play) => gamesSet((prev) => ({ ...prev, [p.id]: v }))
  const trial = record?.trials.find((t) => t.id === p.id)
  const state = live ?? trial ?? play
  const step = trial || play?.answers ? 2 : state?.sealed ? 1 : 0

  return (
    <>
      <div className="bx-frame">
        <aside>
          <div className="panel bx-nav">
            <div className="row">
              <h3>{record ? '测试题目' : '例题'}</h3>
              <small>{list.length} 题</small>
            </div>
            {!record && allTags.length > 0 && (
              <div className="bx-tags" role="group" aria-label="按标签筛选">
                <button
                  type="button"
                  disabled={running}
                  aria-pressed={tag === ''}
                  onClick={() => pickTag('')}
                >
                  全部 {puzzles.length}
                </button>
                {allTags.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    disabled={running}
                    aria-pressed={tag === t.id}
                    onClick={() => pickTag(t.id)}
                  >
                    {t.label} {t.count}
                  </button>
                ))}
              </div>
            )}
            <div className="bx-list">
              {list.map((q) => {
                const tried = record?.trials.find((t) => t.id === q.id)
                const attempt = !record && 'evaluate' in q ? games[q.id] : undefined
                const passed =
                  tried?.grading?.passed ??
                  (attempt?.answers && 'evaluate' in q
                    ? count(testsFor(q, attempt), attempt.answers)
                    : undefined)
                return (
                  <button
                    key={q.id}
                    disabled={running || (!!record && !tried)}
                    aria-pressed={q.id === p.id}
                    onClick={() => select(q.id)}
                  >
                    <span>{q.id}</span>
                    {q.title}
                    <small className="push">
                      {passed !== undefined ? (
                        <>
                          {passed}/{tried?.grading?.items.length ?? attempt?.answers?.length}
                          <CircleCheck />
                        </>
                      ) : tried?.error ? (
                        '异常'
                      ) : record ? (
                        live && p === q ? (
                          '进行中'
                        ) : (
                          '未测试'
                        )
                      ) : q.group === 'tool' ? (
                        '工具测试'
                      ) : (
                        q.limit + ' 次'
                      )}
                    </small>
                  </button>
                )
              })}
            </div>
          </div>
          {sidebar}
        </aside>
        <div className="panel bx-main">
          <div className="row bx-rail">
            <div className="bx-steps">
              {['探索', '作答', '结果'].map((s, i) => (
                <span key={s} className={step === i ? 'active' : ''}>
                  {i > 0 && <ChevronRight />}
                  {s}
                </span>
              ))}
            </div>
            <div className="actions">
              {toolbar}
              {trial && !live && (
                <button className="text" onClick={() => showReplay(true)}>
                  <Clapperboard />
                  逐步回放
                </button>
              )}
              {!record && (
                <button className="text" onClick={() => confirmRestart(true)}>
                  <RotateCcw />
                  重开
                </button>
              )}
            </div>
          </div>
          <div className="bx-body">
            <div className="bx-heading">
              <h2>
                {p.id}　{p.title}
              </h2>
              <span className="pill">{p.group === 'tool' ? '工具测试' : '难度 ' + p.level}</span>
              {(p.tags ?? []).map((t) => (
                <span className="pill" key={t}>
                  {tagLabel(t)}
                </span>
              ))}
              {p.author && (
                <span
                  className="pill"
                  title={[
                    '出题模型：' + p.author.model,
                    p.author.date ? '收录日期：' + p.author.date : '',
                    p.author.selfTest
                      ? '自测：' +
                        (p.author.selfTest.solved ? '通过' : '未通过') +
                        ' · ' +
                        p.author.selfTest.queries +
                        ' 次查询'
                      : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                >
                  出题 {p.author.model}
                </span>
              )}
              <span className="pill teal">{record ? player : '手动试玩'}</span>
            </div>
            <p>{p.description}</p>
            <div className="bx-examples">
              {p.examples.map((pair, i) => (
                <Pair pair={pair} key={i} />
              ))}
            </div>
            {live ? (
              <>
                <div className="bx-sealed" role="status">
                  <LoaderCircle className="bx-loader" />
                  {checking ? '程序复测中' : live.sealed ? '已领卷 · 正在作答' : '正在探索'} ·
                  已查询 {live.log.length}/{p.limit} 次 · 请求 {live.requests} · {elapsed} 秒
                </div>
                {live.paper && (
                  <details>
                    <summary>已发放的试卷</summary>
                    <pre>{JSON.stringify(live.paper.tests, null, 2)}</pre>
                  </details>
                )}
                <Log state={live} />
              </>
            ) : trial ? (
              <TrialView p={p} trial={trial} />
            ) : (
              !record &&
              play &&
              'evaluate' in p && (
                <Practice
                  key={p.id}
                  p={p}
                  play={play}
                  set={setPlay}
                  next={() =>
                    select(list[(list.findIndex((q) => q.id === p.id) + 1) % list.length].id)
                  }
                />
              )
            )}
          </div>
        </div>
      </div>
      {!record && <div className="bx-hint">{hint}</div>}

      {playing && trial && (
        <Dialog title={p.title + ' · 回放'} close={() => showReplay(false)}>
          <EntryPlayer
            autoPlay
            entry={{
              question: p,
              log: trial.log,
              tests: trial.paper?.tests,
              answers: trial.submission?.answers,
              grading: trial.grading,
              trial,
            }}
          />
        </Dialog>
      )}
      {restarting && 'evaluate' in p && (
        <Dialog title="重开这一题" close={() => confirmRestart(false)}>
          <p>将清空本题的手动查询和作答记录，重新开始一局。</p>
          <div className="bottomActions row">
            <button onClick={() => confirmRestart(false)}>取消</button>
            <button
              className="primary"
              onClick={() => {
                setPlay(newPlay(p))
                confirmRestart(false)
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
