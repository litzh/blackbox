import { ArrowRight, Dices, Play } from 'lucide-react'
import { Display, Editor, editorValue, type ProbeProps } from 'blackbox/ui'

// The display and ports share one viewBox so the circuit stays connected at every size.
function Machine() {
  return (
    <svg aria-hidden="true" className="machine" viewBox="0 0 250 198" fill="none">
      <defs>
        <linearGradient id="lid" x1="0" x2=".83" y1=".2" y2="1">
          <stop stopColor="#778784" />
          <stop offset=".45" stopColor="#445150" />
          <stop offset="1" stopColor="#354140" />
        </linearGradient>
        <linearGradient id="face" x2="1" y2="1">
          <stop stopColor="#344240" />
          <stop offset="1" stopColor="#141c1b" />
        </linearGradient>
        <linearGradient id="side" x1=".8" y1="0" x2=".2" y2="1">
          <stop stopColor="#25312e" />
          <stop offset=".42" stopColor="#141b1a" />
          <stop offset="1" stopColor="#090f0e" />
        </linearGradient>
        <radialGradient id="shadow">
          <stop stopColor="#0f1816" />
          <stop offset="1" stopColor="#0f1816" stopOpacity="0" />
        </radialGradient>
        <pattern id="holes" width="5" height="5" patternUnits="userSpaceOnUse">
          <circle cx="2.5" cy="2.5" r="1.3" fill="#0a1110" />
        </pattern>
      </defs>
      <path d="M0 102h28l18 18h33M250 102h-28l-18 18h-38" stroke="#879992" strokeWidth="2" />
      <path
        className="flow"
        d="M0 102h28l18 18h33M166 120h38l18-18h28"
        stroke="#ff8b47"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <ellipse cx="125" cy="165" rx="110" ry="25" fill="url(#shadow)" />
      <path
        d="m125 124 86 34-86 34-86-34Z"
        stroke="#97b2a3"
        strokeOpacity=".36"
        strokeDasharray="4 5"
      />
      <g strokeLinejoin="round">
        <path d="M55 48 125 18 195 48 125 79Z" fill="url(#lid)" stroke="#879992" />
        <path d="M55 48 125 79v93l-70-31Z" fill="url(#face)" stroke="#627570" />
        <path d="M195 48 125 79v93l70-31Z" fill="url(#side)" stroke="#475956" />
        <path d="M56 60 125 91l69-31" stroke="#0a0f0e" strokeWidth="5" />
        <path d="M56 60 125 91l69-31" stroke="#ff884d" strokeWidth="2.8" />
        <path
          d="M56 60 125 91l69-31"
          stroke="#ff884d"
          strokeWidth="5"
          style={{ filter: 'blur(5px)' }}
        />
        <path d="M67 48 125 23 183 48 125 73Z" stroke="#9aaca9" strokeOpacity=".55" />
        <g transform="matrix(1 .44 -1 .44 124 30)">
          <rect x="5" y="5" width="32" height="32" rx="3" fill="#33403d" stroke="#768682" />
          <path d="M11 13h20M11 18h20M11 23h20M11 28h20" stroke="#111917" strokeWidth="2.6" />
        </g>
        <g transform="matrix(1 .44 0 1 56 63)">
          <path d="M16 16h36v45H16z" fill="url(#holes)" />
          <path
            d="M24 28c0-13 21-13 21-1 0 8-11 7-11 16"
            stroke="#ffb080"
            strokeWidth="5.5"
            strokeLinecap="round"
          />
          <circle cx="34" cy="54" r="3.5" fill="#ffb080" />
          {[7, 60].map((x) =>
            [8, 68].map((y) => (
              <circle key={x + '-' + y} cx={x} cy={y} r="2" fill="#0d1514" stroke="#53635f" />
            )),
          )}
        </g>
        <g transform="matrix(1 -.44 0 1 126 94)">
          <rect x="9" y="9" width="48" height="29" rx="3" fill="#151e1c" stroke="#303c38" />
          {[14, 20, 26, 32].map((y) => (
            <path key={y} d={'M15 ' + y + 'h36'} stroke="#070c0b" strokeWidth="3" />
          ))}
          <rect x="9" y="52" width="30" height="14" rx="1" fill="#c5c3ad" />
          {[12, 15, 19, 21, 24, 27, 31, 33, 36].map((x) => (
            <path key={x} d={'M' + x + ' 55v8'} stroke="#111815" strokeWidth={x % 3 ? 1 : 2} />
          ))}
          <circle cx="51" cy="59" r="3" fill="#a9e6b7" />
          <circle cx="51" cy="59" r="5" fill="#a9e6b7" style={{ filter: 'blur(5px)' }} />
        </g>
      </g>
    </svg>
  )
}

export function Probe({ p, play, query, remain, mustQuery, requestPaper, setInput }: ProbeProps) {
  const last = play.log.at(-1)
  return (
    <section className="instrument" aria-label="探索黑盒">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          query()
        }}
      >
        <div className="circuit">
          <div className="terminal">
            <div className="pin-label">
              输入 <span>IN</span>
            </div>
            <div className="connector">
              <Editor label="查询输入" value={play.input} json={p.kind === 'json'} set={setInput} />
            </div>
            <button
              type="button"
              title="生成随机输入"
              onClick={() => setInput(editorValue(p, true))}
            >
              <Dices />
              随机输入
            </button>
          </div>
          <div className="device" key={play.log.length} data-live={!!last}>
            <Machine />
          </div>
          <div className="terminal">
            <div className="pin-label">
              输出 <span>OUT</span>
            </div>
            <div className="connector response" aria-live="polite" aria-label="查询输出">
              {last ? <Display value={last.output} /> : <span>?</span>}
            </div>
            <small>{last ? '第 ' + play.log.length + ' 次查询' : '等待运行'}</small>
          </div>
        </div>
        <div className="rack">
          <div className="budget">
            <span>
              剩余查询{' '}
              <b>
                {remain} / {p.limit}
              </b>
            </span>
            <div className="bx-ticks">
              {Array.from({ length: p.limit }, (_, i) => (
                <span key={i} className={i < remain ? 'left' : ''} />
              ))}
            </div>
          </div>
          <button className="primary">
            <Play fill="currentColor" />
            运行黑盒
          </button>
          <button type="button" disabled={mustQuery} onClick={requestPaper}>
            领取试卷
            <ArrowRight />
          </button>
        </div>
      </form>
      {remain === 1 && <small>最后一次查询将自动领取试卷。</small>}
    </section>
  )
}
