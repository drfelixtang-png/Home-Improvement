import { useState } from 'react'
import type { PointerEvent } from 'react'
import { money } from './mom'
import type { YearPoint } from './mom'

// Net worth year by year, stacked: property at the bottom, cash and investments on top.
// Colours validated for colour-blind readers on the white card (dataviz validator, light mode).
const W = 760, H = 310, L = 64, R = 92, T = 30, B = 34

const short = (n: number) => (n >= 1e6 ? `$${+(n / 1e6).toFixed(2)}M` : n >= 1000 ? `$${Math.round(n / 1000)}K` : `$${Math.round(n)}`)

// Round steps (1, 2 or 5 times a power of ten) so the axis reads $500K, $1M, $1.5M and not $1.3M.
function axis(v: number): { max: number; step: number } {
  const raw = Math.max(v, 1) / 4
  const p = Math.pow(10, Math.floor(Math.log10(raw)))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((x) => x >= raw) ?? 10 * p
  return { max: Math.ceil(v / step) * step || step, step }
}

export function MomChart({ series: all, arrivesYear, runsOut }: { series: YearPoint[]; arrivesYear: number | null; runsOut: number | null }) {
  const [hover, setHover] = useState<number | null>(null)
  // Cash only shows the spending plan clearly; net worth adds the property, which stays the same.
  const [view, setView] = useState<'cash' | 'all'>('cash')
  if (all.length < 2) return <p className="mom-empty">填好數字後，這裏會畫出每年的變化。</p>
  const series = view === 'cash' ? all.map((d) => ({ ...d, property: 0, total: d.cash })) : all
  const { max, step } = axis(Math.max(...series.map((d) => d.total)))
  const a0 = series[0].age, a1 = series[series.length - 1].age
  const x = (age: number) => L + ((age - a0) / Math.max(1, a1 - a0)) * (W - L - R)
  const y = (v: number) => T + (1 - v / max) * (H - T - B)
  const line = (f: (d: YearPoint) => number) => series.map((d) => `${x(d.age).toFixed(1)},${y(f(d)).toFixed(1)}`).join(' ')
  const area = (top: (d: YearPoint) => number, bottom: (d: YearPoint) => number) =>
    `${line(top)} ${[...series].reverse().map((d) => `${x(d.age).toFixed(1)},${y(bottom(d)).toFixed(1)}`).join(' ')}`
  const ticks = Array.from({ length: Math.round(max / step) + 1 }, (_, i) => i * step)
  const ageTicks = series.filter((d) => d.age % 10 === 0).map((d) => d.age)
  const last = series[series.length - 1]
  const h = hover === null ? null : series[hover]
  const arrive = arrivesYear === null ? null : series.find((d) => d.year === arrivesYear)

  const move = (e: PointerEvent<SVGRectElement>) => {
    const box = e.currentTarget.ownerSVGElement!.getBoundingClientRect()
    const px = ((e.clientX - box.left) / box.width) * W
    const age = Math.round(a0 + ((px - L) / (W - L - R)) * (a1 - a0))
    setHover(Math.min(series.length - 1, Math.max(0, age - a0)))
  }

  return (
    <div className="mom-chart">
      <div className="mom-chart-head">
        <ul className="mom-chart-legend">
          <li><i className="c-cash" />現金及投資</li>
          {view === 'all' && <li><i className="c-prop" />物業</li>}
        </ul>
        <div className="mom-switch" role="group" aria-label="圖表顯示">
          <button type="button" aria-pressed={view === 'cash'} className={view === 'cash' ? 'on' : ''} onClick={() => setView('cash')}>只看現金</button>
          <button type="button" aria-pressed={view === 'all'} className={view === 'all' ? 'on' : ''} onClick={() => setView('all')}>淨資產 (連物業)</button>
        </div>
      </div>
      <div className="mom-chart-box">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`淨資產由 ${a0} 歲到 ${a1} 歲，${a1} 歲時約 ${money(last.total)}`}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} className="grid" />
              <text x={L - 8} y={y(t) + 4} textAnchor="end" className="ax">{short(t)}</text>
            </g>
          ))}
          {ageTicks.map((a) => <text key={a} x={x(a)} y={H - 10} textAnchor="middle" className="ax">{a} 歲</text>)}
          <polygon points={area((d) => d.property, () => 0)} className="a-prop" />
          <polygon points={area((d) => d.total, (d) => d.property)} className="a-cash" />
          <polyline points={line((d) => d.property)} className="l-sep" />
          <polyline points={line((d) => d.total)} className="l-top" />
          {arrive && (
            <g>
              <line x1={x(arrive.age)} x2={x(arrive.age)} y1={T} y2={H - B} className="mark" />
              <text x={x(arrive.age) + 6} y={T - 10} className="ax">遺產現金到手</text>
            </g>
          )}
          {runsOut !== null && runsOut <= a1 && (
            <g>
              <line x1={x(runsOut)} x2={x(runsOut)} y1={T} y2={H - B} className="mark warn" />
              <text x={x(runsOut) + 6} y={T - 10} className="ax">現金用完</text>
            </g>
          )}
          {last.property > 0 && <text x={W - R + 8} y={y(last.property / 2) + 4} className="lbl-end">物業<tspan x={W - R + 8} dy="18">留給子女</tspan></text>}
          {last.cash > max * 0.06 && <text x={W - R + 8} y={y(last.property + last.cash / 2) + 4} className="lbl-end">現金及投資</text>}
          {h && (
            <g>
              <line x1={x(h.age)} x2={x(h.age)} y1={T} y2={H - B} className="cross" />
              <circle cx={x(h.age)} cy={y(h.total)} r="5" className="dot-top" />
            </g>
          )}
          <rect x={L} y={T} width={W - L - R} height={H - T - B} fill="transparent" onPointerMove={move} onPointerDown={move} onPointerLeave={() => setHover(null)} />
        </svg>
        {h && (
          <div className="mom-tip" style={{ left: `${Math.min(84, Math.max(16, (x(h.age) / W) * 100))}%` }}>
            <b>{h.age} 歲 ({h.year})</b>
            <span><i className="c-cash" />現金及投資 {money(h.cash)}</span>
            {view === 'all' && <span><i className="c-prop" />物業 {money(h.property)}</span>}
            {view === 'all' && <span>淨資產 <b>{money(h.total)}</b></span>}
          </div>
        )}
      </div>
      <p className="mom-note">以今日的錢計算 (已扣除物價上升)。{view === 'cash' ? `物業 ${money(all[0].property)} 不動用，留給子女。` : '物業按今日價值計算，假設不出售。'}把滑鼠或手指放在圖上，可看每一年的數字。</p>
      <details className="mom-table">
        <summary>查看每五年的數字</summary>
        <table>
          <thead><tr><th>歲數</th><th>年份</th><th>現金及投資</th><th>物業</th><th>淨資產</th></tr></thead>
          <tbody>
            {all.filter((d, i) => i === 0 || d.age % 5 === 0 || i === series.length - 1).map((d) => (
              <tr key={d.age}><td>{d.age}</td><td>{d.year}</td><td>{money(d.cash)}</td><td>{money(d.property)}</td><td>{money(d.total)}</td></tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  )
}
