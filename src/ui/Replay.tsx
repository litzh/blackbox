import { useEffect, useState } from 'react'
import { Pause, Play, SkipBack, SkipForward, StepBack, StepForward } from 'lucide-react'
import { replayEntries, type ReplayEntry, type ReplayFile } from '../replay.ts'
import { Display, Pair } from './Board.tsx'
import { Result } from './Practice.tsx'

export function EntryPlayer({
  entry,
  autoPlay = false,
}: {
  entry: ReplayEntry
  autoPlay?: boolean
}) {
  // Queries, optionally the issued paper, then a final answer or failure.
  const last = entry.log.length + Number(!!entry.tests)
  const [step, seek] = useState(0)
  const [playing, play] = useState(autoPlay)
  const [speed, setSpeed] = useState(1)
  const end = step === last
  const current = entry.log[step]
  function jump(to: number) {
    play(false)
    seek(to)
  }
  useEffect(() => {
    if (!playing || end) return
    const timer = window.setTimeout(() => seek(step + 1), 1100 / speed)
    return () => window.clearTimeout(timer)
  }, [step, speed, playing, end])
  return (
    <div className="bx-player">
      <div className="bx-transport">
        <button aria-label="第一步" disabled={!step} onClick={() => jump(0)}>
          <SkipBack />
        </button>
        <button aria-label="上一步" disabled={!step} onClick={() => jump(step - 1)}>
          <StepBack />
        </button>
        <button
          className="primary"
          aria-label={playing && !end ? '暂停' : '播放'}
          onClick={() => {
            if (end) seek(0)
            play(end || !playing)
          }}
        >
          {playing && !end ? <Pause /> : <Play />}
        </button>
        <button aria-label="下一步" disabled={end} onClick={() => jump(step + 1)}>
          <StepForward />
        </button>
        <button aria-label="最后一步" disabled={end} onClick={() => jump(last)}>
          <SkipForward />
        </button>
        <input
          aria-label="回放进度"
          type="range"
          min={1}
          max={last + 1}
          value={step + 1}
          onChange={(e) => jump(Number(e.currentTarget.value) - 1)}
        />
        <small>
          {step + 1} / {last + 1}
        </small>
        <select
          aria-label="播放速度"
          value={speed}
          onChange={(e) => setSpeed(Number(e.currentTarget.value))}
        >
          {[0.5, 1, 2, 4].map((s) => (
            <option value={s} key={s}>
              {s}×
            </option>
          ))}
        </select>
      </div>
      <div className="bx-replay-frame" aria-live="polite">
        {current ? (
          <>
            <h3>第 {step + 1} 次查询</h3>
            <Pair pair={current} />
          </>
        ) : !end && entry.tests ? (
          <>
            <h3>领取试卷 · 关闭查询</h3>
            <div className="bx-examples">
              {entry.tests.map((input, i) => (
                <Display key={i} value={input} />
              ))}
            </div>
          </>
        ) : entry.tests && entry.answers && entry.grading ? (
          <Result
            rule={entry.question.rule}
            answers={entry.answers}
            paper={{ tests: entry.tests, hidden: entry.trial?.paper?.hidden }}
            grading={entry.grading}
            trial={entry.trial}
          />
        ) : (
          <p role="alert">{entry.trial?.error ?? '未收到完整答案'}</p>
        )}
      </div>
    </div>
  )
}

export function Replay({ data, autoPlay }: { data: ReplayFile; autoPlay?: boolean }) {
  const entries = replayEntries(data)
  const [selection, setSelection] = useState(0)
  const entry = entries[selection] ?? entries[0]
  const { question } = entry
  return (
    <div className="bx bx-replay">
      {entries.length > 1 && (
        <select
          aria-label="回放题目"
          value={selection}
          onChange={(e) => setSelection(Number(e.currentTarget.value))}
        >
          {entries.map(({ question: q }, i) => (
            <option key={q.id} value={i}>
              {q.id} · {q.title}
            </option>
          ))}
        </select>
      )}
      <h2>{question.title}</h2>
      <p>{question.description}</p>
      <div className="bx-examples">
        {question.examples.map((pair, i) => (
          <Pair key={i} pair={pair} />
        ))}
      </div>
      <EntryPlayer key={question.id} entry={entry} autoPlay={autoPlay} />
    </div>
  )
}
