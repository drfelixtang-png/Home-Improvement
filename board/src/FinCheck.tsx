// Finance, Retire check tab (preview): pass or not yet, spending against the plan, how much income covers, and dates to watch.
import { useEffect, useMemo, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { loadHousehold } from './home'
import { vanDate } from './me'
import type { Finance, Fx } from './finance'
import type { Person } from './finPlan'
import { DEFAULT_PENSION, DEFAULT_RM, DEFAULT_TAX, DEFAULT_UNTIL, checkSettings, homeNet, milestones, retireCheck, saveCheck, spendVsPlan } from './finCheck'
import type { CheckSettings, PensionInput } from './finCheck'

const money = (v: number) => `${v < 0 ? '−' : ''}CA$${Math.abs(Math.round(v)).toLocaleString('en-CA')}`
const pct = (v: number) => `${Math.round(v * 100)}%`
const longDate = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-CA', { year: 'numeric', month: 'short', day: 'numeric' })

function Meter({ value, label, sub }: { value: number; label: ReactNode; sub: string }) {
  const tone = value >= 1 ? 'ok' : value >= 0.75 ? 'warn' : 'crit'
  return (
    <div className="fin-bar">
      <div className="fin-bar-head"><span>{label}</span><b className={`tone-${tone === 'ok' ? 'good' : tone === 'warn' ? 'soon' : 'urgent'}`}>{pct(value)}</b></div>
      <div className={`fin-track ${tone}`}><span style={{ width: `${Math.min(100, value * 100)}%` }} /></div>
      <span className="sub">{sub}</span>
    </div>
  )
}

function MonthsChart({ months, plan, show }: { months: { m: string; spend: number; recorded: boolean }[]; plan: number; show: boolean }) {
  const W = 760, H = 210, L = 56, R = 14, T = 14, B = 28
  const max = Math.max(1, plan, ...months.map((x) => x.spend)) * 1.1
  const step = (W - L - R) / Math.max(1, months.length), bw = step * 0.6
  const Y = (v: number) => H - B - (v / max) * (H - B - T)
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * max)
  return (<>
    <svg className="fin-chart plan" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Spending in each of the last 12 months against the plan">
      {ticks.map((t) => (
        <g key={t}>
          <line x1={L} x2={W - R} y1={Y(t)} y2={Y(t)} className="grid" />
          <text x={L - 6} y={Y(t) + 4} textAnchor="end">{show ? `${(t / 1000).toFixed(t && t < 10000 ? 1 : 0)}k` : '•'}</text>
        </g>
      ))}
      {months.map((x, i) => {
        const left = L + i * step + (step - bw) / 2
        return (
          <g key={x.m}>
            {x.recorded && <rect x={left} y={Y(x.spend)} width={bw} height={H - B - Y(x.spend)} className="bar-out" style={{ fillOpacity: x.spend > plan ? 1 : 0.55 }}><title>{`${x.m}: ${show ? money(x.spend) : ''}${x.spend > plan ? ' (above the plan)' : ''}`}</title></rect>}
            {!x.recorded && <text x={left + bw / 2} y={H - B - 6} textAnchor="middle" className="sub">none</text>}
            <text x={left + bw / 2} y={H - 8} textAnchor="middle">{x.m.slice(5)}</text>
          </g>
        )
      })}
      <line x1={L} x2={W - R} y1={Y(plan)} y2={Y(plan)} className="aline pline s1" strokeDasharray="6 4"><title>{`Plan ${show ? money(plan) : ''} a month`}</title></line>
    </svg>
    <div className="legend sub">
      <span className="leg-item"><span className="key out" /> Spending that month (darker: above the plan; "none": no records)</span>
      <span className="leg-item"><span className="key-line s1" /> The plan&apos;s monthly spending</span>
    </div>
  </>)
}

export function FinCheck({ f, fx, show, userId, onDone }: { f: Finance; fx: Fx; show: boolean; userId: string; onDone: () => void }) {
  const [people, setPeople] = useState<Person[]>([])
  useEffect(() => {
    loadHousehold().then((h) => {
      const ps = (h?.people ?? []) as { key: string; name: string; relation: string; born?: string }[]
      setPeople(ps.filter((p) => ['self', 'wife', 'husband', 'spouse', 'partner'].includes(p.relation) && p.born).map((p) => ({ key: p.key, name: p.name, born: p.born! })))
    }).catch(() => setPeople([]))
  }, [])
  const today = vanDate()
  const [draft, setDraft] = useState<CheckSettings>(() => checkSettings(f))
  const [msg, setMsg] = useState<string | null>(null)
  const c = useMemo(() => retireCheck(f, fx, people, today, draft), [f, fx, people, today, draft])
  const sv = useMemo(() => spendVsPlan(f, fx, today, c.plan.monthly), [f, fx, today, c.plan.monthly])
  const dates = useMemo(() => milestones(c.pens, today), [c.pens, today])
  const hn = useMemo(() => homeNet(c, draft), [c, draft])
  const M = (v: number) => (show ? money(v) : '••••')
  const num = (v: string) => (v === '' ? undefined : Number(v.replace(/[^0-9.]/g, '')))
  const setPension = (key: string, patch: Partial<PensionInput>) => {
    const cur = draft.pensions?.[key] ?? DEFAULT_PENSION
    setDraft({ ...draft, pensions: { ...(draft.pensions ?? {}), [key]: { ...cur, ...patch } } })
  }
  const save = async (e: FormEvent) => {
    e.preventDefault()
    setMsg('Saving…')
    try { await saveCheck(userId, f, draft); setMsg('Saved.'); onDone() } catch (err) { setMsg(`Could not save: ${(err as Error).message}`) }
  }
  const upcoming = dates.filter((d) => !d.past)
  const next = upcoming[0]
  const alone = Number.isFinite(c.aloneYears) ? `${Math.floor(c.aloneYears)} years` : 'For good'

  return (
    <div className="detail-grid">
      <section className="sub-panel span-2">
        <h3>Retire tomorrow test 明天退休測試 <span className="pill lvl-watch">Preview 試用</span> <span className="sub inline">if both of you stopped work today</span></h3>
        <div className="stats wide fin-stats">
          <div className="stat"><b className={c.pass ? 'up' : 'crit'}>{c.pass ? 'PASS' : 'NOT YET'}</b><span>{c.pass ? `${M(c.surplus)} above your number` : `${M(-c.surplus)} short of your number`}</span></div>
          <div className="stat"><b>{M(c.have)}</b><span>Money to live on (as in Retirement)</span></div>
          <div className="stat"><b>{M(c.required)}</b><span>Your number: what the money must hold</span></div>
          <div className="stat"><b>{M(c.needYear / 12)}</b><span>Needed a month, including {pct(c.tax)} tax</span></div>
        </div>
        <p className="sub">
          Spending {M(c.plan.monthly)} a month from {c.spendingSource}. Rent, Airbnb and other income {M(c.otherYear / 12)} a month from {c.incomeSource}, assumed to keep pace with inflation. Government pensions start at the ages below.
          Planned until the younger of you{c.plan.youngest ? ` (${c.plan.youngest.name}, now ${c.plan.startAge})` : ''} reaches {c.until}, at the Middle scenario&apos;s {(c.r * 100).toFixed(1)}% a year after inflation.
          {c.bridge > 1 ? ` ${M(c.bridge)} of your number is the bridge: extra money needed only until CPP and OAS start.` : ''}
        </p>
      </section>

      <section className="sub-panel">
        <h3>How safe it is 穩健程度</h3>
        <Meter value={c.coverNow} label={<>Covered by income today 現時收入覆蓋</>} sub={`${M(c.incomeNow)} a year of rent, Airbnb, other income and any pension already started, against ${M(c.needYear)} needed`} />
        <Meter value={c.coverLater} label={<>Covered once CPP and OAS start 領取退休金後</>} sub={`${M(c.fullIncome)} a year once all pensions have started`} />
        <div className="stats fin-stats">
          <div className="stat"><b className={Number.isFinite(c.aloneYears) && c.aloneYears < 30 ? 'warn' : 'up'}>{alone}</b><span>Money alone lasts, if all other income stopped</span></div>
        </div>
        <p className="sub">Income that does not depend on markets is the safest part of a plan. Over 100% means the income pays for everything and the money is never touched.</p>
      </section>

      <section className="sub-panel">
        <h3>Dates to watch 重要日子 {next?.soon && <span className="pill lvl-decide">Decide now</span>}</h3>
        {upcoming.length === 0 ? <p className="empty">Add birth dates on the Home page to see the dates.</p> : (
          <ul className="plain">
            {upcoming.slice(0, 8).map((d) => (
              <li key={d.who + d.date + d.what}>
                <b>{longDate(d.date)}</b> · {d.who}: {d.what}
                <span className="sub">{d.soon ? 'Decide in the coming year' : `Reminder from ${longDate(d.decide)}`}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="sub-panel span-2">
        <h3>Home as a safety net 以自住物業作後備 <span className="sub inline">a reverse mortgage, kept out of the main test</span></h3>
        {hn.home <= 0 ? <p className="empty">Mark your home as the primary home on the Property tab to see this.</p> : (<>
          <div className="stats wide fin-stats">
            <div className="stat"><b className={hn.pass ? 'up' : 'crit'}>{hn.pass ? 'PASS' : 'NOT YET'}</b><span>With the home as a backup ({hn.pass ? `${M(hn.surplus)} above` : `${M(-hn.surplus)} short of`} your number)</span></div>
            <div className="stat"><b>{M(hn.home)}</b><span>Home value, no mortgage counted</span></div>
            <div className="stat"><b>{M(hn.loan)}</b><span>Borrowed at age {hn.age}: {Math.round(hn.share * 100)}% of the home</span></div>
            <div className="stat"><b>{Number.isFinite(hn.aloneYears) ? `${Math.floor(hn.aloneYears)} years` : 'For good'}</b><span>Money alone lasts with the loan added (now {alone})</span></div>
          </div>
          <p className="sub">
            A reverse mortgage lets homeowners aged 55 or older borrow against the home with no monthly payments; the loan is repaid when the home is sold or both of you have moved out.
            At {hn.age}, lenders usually offer about {hn.guide} of the home&apos;s value.
            At {(hn.rate * 100).toFixed(1)}% a year the debt grows to about {M(hn.debtEnd)} by age {hn.until} (in today&apos;s dollars), leaving about {M(hn.leftEnd)} of the home for your family.
            {hn.tooYoung ? ' The start age is below 55, the minimum age in Canada: change it in the settings below.' : ''}
            {hn.wait > 0 ? ` It starts in ${hn.wait} years, so it is counted today at ${M(hn.pv)}.` : ''}
          </p>
          <p className="sub">Costs to weigh: higher interest than an ordinary mortgage, set-up and legal fees, and a smaller inheritance. Best kept as a backup for a bad market or a long life, not part of the main plan. An educational estimate: ask a lender and an independent adviser for real figures.</p>
        </>)}
      </section>

      <section className="sub-panel span-2">
        <h3>Spending against the plan 支出對比計劃 <span className="sub inline">last 12 months, mortgage and rent left out</span></h3>
        <div className="stats wide fin-stats">
          <div className="stat"><b>{M(sv.planMonthly)}</b><span>Plan a month</span></div>
          <div className="stat"><b className={sv.avg12 > sv.planMonthly ? 'warn' : 'up'}>{sv.recorded ? M(sv.avg12) : '-'}</b><span>Actual a month, {sv.recorded} months with records</span></div>
          <div className="stat"><b className={sv.overMonths ? 'warn' : 'up'}>{sv.overMonths}</b><span>Months above the plan</span></div>
        </div>
        <MonthsChart months={sv.months} plan={sv.planMonthly} show={show} />
        <div className="tbl-wrap"><table className="tbl">
          <thead><tr><th>Category</th><th className="n">Last 12 months, a month</th><th className="n">Last 5 years, a month</th><th className="n">Change</th></tr></thead>
          <tbody>{sv.cats.filter((x) => x.recent > 0.5 || x.usual > 0.5).map((x) => {
            const ch = x.usual > 0 ? x.recent / x.usual - 1 : null
            return (
              <tr key={x.cat}>
                <td>{x.cat}</td>
                <td className="n">{M(x.recent)}</td>
                <td className="n">{M(x.usual)}</td>
                <td className={`n ${ch !== null && ch > 0.2 ? 'warn' : ''}`}>{ch === null ? 'new' : `${ch >= 0 ? '+' : '−'}${Math.abs(Math.round(ch * 100))}%`}</td>
              </tr>
            )
          })}</tbody>
        </table></div>
        <p className="sub">The plan is only as good as the records: a month with missing statements looks cheaper than it was. Categories that rose more than 20% are marked.</p>
      </section>

      <section className="sub-panel span-2">
        <h3>Test settings 測試設定</h3>
        <form className="hi-edit" onSubmit={save}>
          <label>Average tax rate in retirement (%)<input inputMode="decimal" value={draft.tax ?? DEFAULT_TAX} onChange={(e) => setDraft({ ...draft, tax: num(e.target.value) })} /></label>
          <label>Plan until the younger of you is<input inputMode="numeric" value={draft.until ?? DEFAULT_UNTIL} onChange={(e) => setDraft({ ...draft, until: num(e.target.value) })} /></label>
          <label>Reverse mortgage from age (younger of you)<input inputMode="numeric" value={draft.rm_age ?? DEFAULT_RM.age} onChange={(e) => setDraft({ ...draft, rm_age: num(e.target.value) })} /></label>
          <label>Share of the home borrowed (%)<input inputMode="decimal" value={draft.rm_share ?? DEFAULT_RM.share} onChange={(e) => setDraft({ ...draft, rm_share: num(e.target.value) })} /></label>
          <label>Reverse mortgage interest a year (%)<input inputMode="decimal" value={draft.rm_rate ?? DEFAULT_RM.rate} onChange={(e) => setDraft({ ...draft, rm_rate: num(e.target.value) })} /></label>
          {c.pens.map((x) => (
            <fieldset key={x.key} className="fin-scen">
              <legend>{x.name}, now {x.age}</legend>
              <label>CPP a year (CA$)<input inputMode="decimal" value={x.cpp} onChange={(e) => setPension(x.key, { cpp: num(e.target.value) ?? 0 })} /></label>
              <label>CPP from age<input inputMode="numeric" value={x.cppAge} onChange={(e) => setPension(x.key, { cppAge: num(e.target.value) ?? 65 })} /></label>
              <label>OAS a year (CA$)<input inputMode="decimal" value={x.oas} onChange={(e) => setPension(x.key, { oas: num(e.target.value) ?? 0 })} /></label>
              <label>OAS from age<input inputMode="numeric" value={x.oasAge} onChange={(e) => setPension(x.key, { oasAge: num(e.target.value) ?? 65 })} /></label>
            </fieldset>
          ))}
          <div className="form-row"><button type="submit" className="btn">Save 儲存</button>{msg && <span className="sub" role="status">{msg}</span>}</div>
        </form>
        <ul className="plain sub">
          <li>Spending, other income, the money counted and the return come from the Retirement tab, so changing them there changes this test too.</li>
          <li>CPP and OAS start at CA${DEFAULT_PENSION.cpp.toLocaleString('en-CA')} and CA${DEFAULT_PENSION.oas.toLocaleString('en-CA')} a year each, a rough guess for years worked in Hong Kong. Your My Service Canada account shows your real CPP estimate; OAS depends on years lived in Canada after 18.</li>
          <li>One average tax rate on all income. Rent and Airbnb income is taken as the past average, so a vacancy or a change in bookings changes the result.</li>
          <li>An educational estimate, not financial advice.</li>
        </ul>
      </section>
    </div>
  )
}
