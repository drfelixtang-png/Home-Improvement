import { useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { EMPTY_PLAN, buyingPower, flow, goalMonthly, itemMonthly, money, newKey, saveMomPlan } from './mom'
import type { EstateItem, EstateKind, EstateRoute, EstateStatus, Goal, JarItem, JarKey, Line, MomPlan, Pot, PotKind } from './mom'
import { MomChart } from './MomChart'
import { MomLegacy } from './MomLegacy'

// A gentle budget page for a parent. It works backwards: the most she can spend each month so her
// cash runs down to nothing at the end of the plan, while the property is kept for the children.
// Large type, light colours, all in Traditional Chinese.

type F = ReturnType<typeof flow>
const KIND: Record<PotKind, string> = { cash: '銀行存款', gic: '定期存款 (GIC)', invest: '投資' }
const STATUS: Record<EstateStatus, string> = { pending: '處理中', received: '已收到', unknown: '待確認' }
const ROUTE: Record<EstateRoute, string> = { joint: '聯名，直接歸媽媽', estate: '經遺產處理，按法例分配' }
const EKIND: Record<EstateKind, string> = { property: '物業', cash: '現金' }
const ym = (s?: string) => (s && s.length >= 7 ? `${s.slice(0, 4)} 年 ${Number(s.slice(5, 7))} 月` : '')

// ----------------------------------------------------------------- budget: yearly and monthly
type Split = { need: number; fun: number; goal: number }
const JARS: { k: JarKey; label: string; sub: string }[] = [
  { k: 'need', label: '生活錢', sub: '每日生活所需' },
  { k: 'fun', label: '開心錢', sub: '享受生活，用了不需要內疚' },
  { k: 'goal', label: '心願錢', sub: '特別日子和新心願' },
]
const yearlyOf = (items: JarItem[] = []) => items.filter((i) => i.yearly)
const monthlyOf = (items: JarItem[] = []) => items.filter((i) => !i.yearly)
const sumYearly = (items: JarItem[] = []) => items.reduce((s, i) => s + (i.yearly ?? 0), 0)

/** Change one jar's share; the difference comes from (or goes to) the other jars, wish money first. */
function rebalance(sp: Split, k: JarKey, v: number): Split {
  const order: Record<JarKey, JarKey[]> = { need: ['goal', 'fun'], fun: ['goal', 'need'], goal: ['fun', 'need'] }
  const tot = sp.need + sp.fun + sp.goal || 100
  const next: Split = { need: (sp.need / tot) * 100, fun: (sp.fun / tot) * 100, goal: (sp.goal / tot) * 100 }
  let delta = Math.max(0, Math.min(100, v)) - next[k]
  next[k] += delta
  for (const o of order[k]) {
    const take = delta > 0 ? Math.min(delta, next[o]) : delta
    next[o] -= take
    delta -= take
    if (Math.abs(delta) < 1e-9) break
  }
  next[k] -= delta   // nothing left to take from
  return { need: Math.round(next.need), fun: Math.round(next.fun), goal: 100 - Math.round(next.need) - Math.round(next.fun) }
}

/** What each jar has left for the month once its yearly items are set aside. */
const jarMonth = (p: MomPlan, f: F, k: JarKey) => f[k] - sumYearly(p.jars?.[k]) / 12

function YearBudget({ p, f, edit, d, set }: { p: MomPlan; f: F; edit: boolean; d: MomPlan; set: (x: Partial<MomPlan>) => void }) {
  const year = f.budget * 12
  const propYear = f.fixed * 12
  const trips = JARS.flatMap((j) => yearlyOf(p.jars?.[j.k]).map((i) => ({ ...i, jar: j })))
  const tripYear = trips.reduce((s, i) => s + (i.yearly ?? 0), 0)
  const toMonths = year - propYear - tripYear
  return (
    <div className="mom-year">
      <div className="mom-year-total"><span>全年可以使用</span><b>{money(year)}</b><small>即每月 {money(f.budget)} × 12</small></div>
      <div className="mom-year-cols">
        <div>
          <h3>物業開支 <b>{money(propYear)}</b></h3>
          {edit ? <>
            <LinesEdit lines={d.yearly} onChange={(yearly) => set({ yearly })} hint="每年一次，例如地稅、保險" />
            <h3>每月付的物業開支</h3>
            <LinesEdit lines={d.needs} onChange={(needs) => set({ needs })} hint="例如管理費" />
          </> : (
            <ul className="mom-lines">
              {p.yearly.map((l) => <li key={l.key}><span>{l.label}{l.note && <small>{l.note}</small>}</span><b>{money(l.amount)}</b></li>)}
              {p.needs.map((l) => <li key={l.key}><span>{l.label}<small>每月 {money(l.amount)} × 12</small></span><b>{money(l.amount * 12)}</b></li>)}
            </ul>
          )}
        </div>
        <div>
          <h3>旅行及每年項目 <b>{money(tripYear)}</b></h3>
          {trips.length ? (
            <ul className="mom-lines">
              {trips.map((i) => (
                <li key={i.key}>
                  <span>{i.label}<em className={`mom-chip jarchip-${i.jar.k}`}>{i.jar.label}</em>{i.note && <small>{i.note}</small>}</span>
                  <b>{money(i.yearly ?? 0)}<small>每月預留 {money((i.yearly ?? 0) / 12)}</small></b>
                </li>
              ))}
            </ul>
          ) : <p className="mom-empty">在下面錢罐的項目填「每年」金額，就會出現在這裏。</p>}
        </div>
      </div>
      <div className="mom-year-rest">
        <span>餘下分到十二個月</span><b>{money(Math.max(0, toMonths))}</b><small>即每月 {money(Math.max(0, toMonths) / 12)}，放入下面三個錢罐</small>
      </div>
    </div>
  )
}

function MonthBudget({ p, f, edit, d, set, sp, onSplit }: { p: MomPlan; f: F; edit: boolean; d: MomPlan; set: (x: Partial<MomPlan>) => void; sp: Split; onSplit: (s: Split) => void }) {
  const months = JARS.map((j) => ({ ...j, v: jarMonth(p, f, j.k) }))
  const total = Math.max(1, months.reduce((s, m) => s + Math.max(0, m.v), 0))
  return (
    <div className="mom-month">
      <div className="mom-bar" role="img" aria-label="每月三個錢罐的分配">
        {months.map((m) => m.v > 0 && <span key={m.k} className={`j-${m.k}`} style={{ width: `${(m.v / total) * 100}%` }} />)}
      </div>
      <div className="mom-sliders">
        {JARS.map((j) => (
          <label key={j.k} className={`mom-slider sl-${j.k}`}>
            <span><i className={`j-${j.k}`} />{j.label}<b>{sp[j.k]}%</b></span>
            <input type="range" min={0} max={100} step={1} value={sp[j.k]} style={{ '--pct': `${sp[j.k]}%` } as CSSProperties} aria-label={`${j.label} 佔的百分比`} onChange={(e) => onSplit(rebalance(sp, j.k, Number(e.target.value)))} />
            <small>全年 {money(f[j.k] * 12)}{sumYearly(p.jars?.[j.k]) > 0 ? `，其中每年項目 ${money(sumYearly(p.jars?.[j.k]))}` : ''}</small>
          </label>
        ))}
      </div>
      <div className="mom-jarcards">
        {months.map((j) => {
          const items = (edit ? d : p).jars?.[j.k] ?? []
          const monthly = monthlyOf(items)
          const fixedSum = monthly.reduce((s, i) => s + itemMonthly(i), 0)
          const rest = monthly.find((i) => !i.amount)
          const left = j.v - fixedSum
          return (
            <div key={j.k} className={`mom-jarcard jc-${j.k}`}>
              <h3><i className={`j-${j.k}`} />{j.label}<b>{money(Math.max(0, j.v))}<small>／月</small></b></h3>
              <p className="mom-note">{j.sub}</p>
              {edit ? <JarEdit items={items} onChange={(x) => set({ jars: { ...d.jars, [j.k]: x } })} /> : (
                <ul className="mom-lines">
                  {monthly.map((i) => (
                    <li key={i.key}>
                      <span>{i.label}{i.note && <small>{i.note}</small>}</span>
                      <b>{i === rest ? money(Math.max(0, left)) : money(itemMonthly(i))}</b>
                    </li>
                  ))}
                </ul>
              )}
              {!edit && left < -1 && <p className="mom-note warn">項目合共 {money(fixedSum)}，比這個錢罐多 {money(-left)}。把上面的滑桿向右移一點。</p>}
              {!edit && !rest && left > 1 && <p className="mom-note">還有 {money(left)} 可以自由使用。</p>}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function JarEdit({ items, onChange }: { items: JarItem[]; onChange: (x: JarItem[]) => void }) {
  const set = (i: number, patch: Partial<JarItem>) => onChange(items.map((x, j) => (j === i ? { ...x, ...patch } : x)))
  return (
    <div className="mom-edit">
      {items.map((x, i) => (
        <div className="mom-edit-row goal" key={x.key}>
          <input aria-label="項目" placeholder="項目" value={x.label} onChange={(e) => set(i, { label: e.target.value })} />
          <label>每月<Num value={x.amount ?? null} onChange={(n) => set(i, { amount: n, yearly: undefined })} /></label>
          <label>或每年<Num value={x.yearly ?? null} onChange={(n) => set(i, { yearly: n, amount: undefined })} /></label>
          <input aria-label="備註" placeholder="備註" value={x.note ?? ''} onChange={(e) => set(i, { note: e.target.value })} />
          <button type="button" className="mom-x" aria-label={`刪除 ${x.label}`} onClick={() => onChange(items.filter((_, j) => j !== i))}>×</button>
        </div>
      ))}
      <button type="button" className="mom-add" onClick={() => onChange([...items, { key: newKey(), label: '' }])}>＋ 加一項 <span className="sub inline">每月和每年都留空，就是「其餘」</span></button>
    </div>
  )
}

function Num({ value, onChange, step = 1 }: { value: number | null; onChange: (n: number) => void; step?: number }) {
  return <input type="number" inputMode="decimal" step={step} value={value ?? ''} onChange={(e) => onChange(Number(e.target.value))} />
}

function LinesEdit({ lines, onChange, hint }: { lines: Line[]; onChange: (l: Line[]) => void; hint: string }) {
  const set = (i: number, patch: Partial<Line>) => onChange(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)))
  return (
    <div className="mom-edit">
      {lines.map((l, i) => (
        <div className="mom-edit-row" key={l.key}>
          <input aria-label="項目" value={l.label} onChange={(e) => set(i, { label: e.target.value })} />
          <Num value={l.amount} onChange={(n) => set(i, { amount: n })} />
          <input aria-label="備註" placeholder="備註" value={l.note ?? ''} onChange={(e) => set(i, { note: e.target.value })} />
          <button type="button" className="mom-x" aria-label={`刪除 ${l.label}`} onClick={() => onChange(lines.filter((_, j) => j !== i))}>×</button>
        </div>
      ))}
      <button type="button" className="mom-add" onClick={() => onChange([...lines, { key: newKey(), label: '', amount: 0 }])}>＋ 加一項 <span className="sub inline">{hint}</span></button>
    </div>
  )
}

function LinesView({ lines, per }: { lines: Line[]; per: string }) {
  if (!lines.length) return <p className="mom-empty">未有資料，按右上角「修改數字」填寫。</p>
  return (
    <ul className="mom-lines">
      {lines.map((l) => (
        <li key={l.key}>
          <span>{l.label}{l.note && <small>{l.note}</small>}</span>
          <b className={l.amount ? '' : 'mom-missing'}>{l.amount ? money(l.amount) : '待填'}<small>{per}</small></b>
        </li>
      ))}
    </ul>
  )
}

function Section({ title, sub, children, wide }: { title: string; sub?: string; children: ReactNode; wide?: boolean }) {
  return (
    <section className={`mom-card ${wide ? 'wide' : ''}`}>
      <h2>{title}{sub && <small>{sub}</small>}</h2>
      {children}
    </section>
  )
}

// ----------------------------------------------------------------- lessons
// ----------------------------------------------------------------- lessons
function lessons(p: MomPlan, f: F): { t: string; body: ReactNode }[] {
  const helper = p.helper?.trim() || '家人'
  const ten = Math.round(buyingPower(p.infl, 10))
  return [
    {
      t: '一、錢是用來生活的',
      body: <>
        <p>這個計劃的目標很簡單：媽媽用自己的錢，好好過每一天。現金按計劃慢慢用，到 {f.horizon} 歲才剛好用完；兩個物業不動用，將來留給子女。</p>
        <p>所以每月的預算，不是「最多只可以用這麼多」，而是「應該安心用這麼多」。用不完，反而是浪費了這個計劃。</p>
      </>,
    },
    {
      t: '二、三個錢罐：生活、開心、心願',
      body: <>
        <ul>
          <li><b>生活錢</b>：食物、水電、電話、交通、醫療、衣服。</li>
          <li><b>開心錢</b>：每年回香港和去亞洲旅行、飲茶聚會、興趣、禮物。用了不需要內疚。</li>
          <li><b>心願錢</b>：特別日子 (例如孫女生日、畢業)、家居添置、突然想做的事。</li>
        </ul>
        <p>物業的地稅、保險和管理費，計劃已經先預留，不用另外擔心。</p>
      </>,
    },
    {
      t: '三、第一年，不作重大決定',
      body: <>
        <p>失去親人後的第一年，心情起伏很大。專家一般建議，這段時間不要急於賣樓、搬屋、借錢給別人，或者做大額投資。</p>
        <p>有人催促你快點決定，就是最需要停一停的時候。先和{helper}商量，慢慢來。</p>
      </>,
    },
    {
      t: '四、防騙五招',
      body: <ul>
        <li>稅局 (CRA)、銀行、警察，<b>不會</b>打電話要你即時付款、買禮品卡或者講出密碼。</li>
        <li>「孫兒出事，要即刻匯錢」：先掛線，再打去本人的電話核實。</li>
        <li>網上認識的新朋友開口借錢，一定是騙局。</li>
        <li>「保證高回報、零風險」的投資，不存在。</li>
        <li>凡是涉及錢，記住一句：<b>先掛線，再打給{helper}。</b></li>
      </ul>,
    },
    {
      t: '五、錢放在銀行安全嗎？',
      body: <>
        <p>加拿大有存款保險 (CDIC)。在每一間會員銀行，同一類存款 (例如你個人名下的戶口和 GIC) 最多保障 <b>$100,000</b>，包括利息。</p>
        <p>存款很多時，可以分開幾間大銀行存放，每間不超過 $100,000。股票和基金不在保障範圍之內。</p>
        <p className="mom-src"><a href="https://www.cdic.ca/your-coverage/how-deposit-insurance-works/" target="_blank" rel="noreferrer">CDIC 存款保險說明</a></p>
      </>,
    },
    {
      t: '六、定期存款 (GIC) 是甚麼？',
      body: <>
        <p>GIC 就像香港的定期：把錢存入銀行一段時間 (例如一年)，到期取回本金加利息，本金不會少。</p>
        <p>好方法是「分梯級」：把錢分成幾份，分別一年、兩年、三年到期。每年都有一份到期，正好補充之後一年的預算。</p>
      </>,
    },
    {
      t: '七、預算每年跟物價調高',
      body: <>
        <p>物價每年都會上升。以每年 {p.infl}% 計算，今日的 $100，十年後只可以買到大約 <b>${ten}</b> 的東西。</p>
        <p>這頁的數字全部用「今日的錢」計算。所以每年一月，預算可以跟物價調高約 {p.infl}%，生活水平不會下降。</p>
      </>,
    },
    {
      t: '八、爸爸沒有遺囑，遺產怎樣分？',
      body: <>
        <p>聯名持有 (joint tenancy) 的物業或戶口，直接歸在世的一方，不經遺產處理，只需到土地註冊處辦理過名。</p>
        <p>只在爸爸一人名下的資產，要經遺產處理。在卑詩省，沒有遺囑時，配偶先得家居用品和首 <b>$300,000</b>，餘下的一半歸配偶，另一半由子女平分 (子女都是兩夫婦所生的情況)。手續通常需要幾個月至一年以上。</p>
        <p className="mom-src">這是一般資料，以律師意見為準。<a href="https://wiki.clicklaw.bc.ca/index.php/When_Someone_Dies_Without_a_Will" target="_blank" rel="noreferrer">Clicklaw 說明</a></p>
      </>,
    },
    {
      t: '九、政府福利，記得申請',
      body: <>
        <ul>
          <li><b>加拿大退休金遺屬金 (CPP Survivor’s Pension)</b>：每月發放，需要申請。65 歲或以上，2026 年最高每月 $904.59；和自己的 CPP 合計有上限。</li>
          <li><b>CPP 身故津貼</b>：一次過 $2,500，付給遺產。</li>
          <li>收到的福利會令每月收入增加，預算也會跟着增加。</li>
        </ul>
        <p className="mom-src"><a href="https://www.canada.ca/en/services/benefits/publicpensions/cpp/cpp-survivor-pension.html" target="_blank" rel="noreferrer">Service Canada 遺屬金</a></p>
      </>,
    },
    {
      t: '十、每年報稅很重要',
      body: <>
        <p>每年四月底前報稅。租金收入要申報，政府的福利和退稅也是根據報稅計算。</p>
        <p>爸爸的最後一份報稅表，由處理遺產的家人負責，媽媽不需要擔心。</p>
      </>,
    },
    {
      t: '十一、你的計劃，一句話',
      body: f.filled ? (
        <p>每月可以安心使用 <b>{money(f.budget)}</b>：租金 {money(f.monthIn)}，加上從儲蓄拿出 {money(Math.max(0, f.draw))}。現金到 {f.horizon} 歲剛好用完，物業留給子女。有任何疑問，隨時問{helper}。</p>
      ) : <p>數字填好之後，這裏會用一句話說出你的計劃。</p>,
    },
  ]
}

// ----------------------------------------------------------------- page
export function MomPage({ plan, born, userId, onReload }: { plan: MomPlan; born?: string; userId: string; onReload: () => void }) {
  const [edit, setEdit] = useState(false)
  const [d, setD] = useState<MomPlan>(plan)
  const [msg, setMsg] = useState<string | null>(null)
  const saved = plan.split ?? EMPTY_PLAN.split!
  const [live, setLive] = useState<Split>(saved)
  const splitDirty = !edit && (live.need !== saved.need || live.fun !== saved.fun || live.goal !== saved.goal)
  const p = edit ? d : { ...plan, split: live }
  const f = flow(p, born)
  const set = (patch: Partial<MomPlan>) => setD((x) => ({ ...x, ...patch }))
  const name = p.name || EMPTY_PLAN.name
  const sp = (edit ? d.split : live) ?? EMPTY_PLAN.split!
  const onSplit = (x: Split) => (edit ? set({ split: x }) : setLive(x))
  const saveSplit = async () => {
    setMsg('儲存中…')
    try { await saveMomPlan(userId, { ...plan, split: live }); setMsg('已儲存'); onReload() } catch (e) { setMsg(`未能儲存：${(e as Error).message}`) }
  }
  const helper = p.helper?.trim() || '家人'

  const save = async () => {
    setMsg('儲存中…')
    try { await saveMomPlan(userId, d); setMsg('已儲存'); setEdit(false); onReload() } catch (e) { setMsg(`未能儲存：${(e as Error).message}`) }
  }
  const startEdit = () => { setD(plan); setEdit(true); setMsg(null) }
  const now = f.series[0]
  const goalMonths = p.goals.reduce((s, g) => s + goalMonthly(g), 0)

  return (
    <main className="mom tc-text">
      <header className="mom-hero">
        <div>
          <h1>{name}的安心錢包</h1>
          <p className="mom-lead">錢是用來生活的。這個預算讓你每月安心使用，現金到 {f.horizon} 歲剛好用完，物業留給子女。</p>
        </div>
        <div className="mom-tools">
          {edit ? (<>
            <button type="button" className="mom-btn" onClick={save}>儲存</button>
            <button type="button" className="mom-btn ghost" onClick={() => { setEdit(false); setMsg(null) }}>取消</button>
          </>) : (<>
            <button type="button" className="mom-btn ghost" onClick={startEdit}>修改數字</button>
            <button type="button" className="mom-btn ghost" onClick={() => { document.querySelectorAll('.mom-lessons details').forEach((x) => x.setAttribute('open', '')); window.print() }}>列印</button>
          </>)}
          {msg && <span role="status" className="mom-msg">{msg}</span>}
        </div>
      </header>

      {f.filled ? (
        <div className="mom-verdict good">
          每月可以安心使用 <span className="mom-big">{money(f.budget)}</span>
          <small>租金 {money(f.monthIn)} ＋ 從儲蓄拿出 {money(Math.max(0, f.draw))}。到 {f.horizon} 歲現金剛好用完，兩個物業 ({money(f.propertyToHer)}) 留給子女。{f.fixed === 0 && ' 物業的地稅、保險和管理費未填，填好後預算會相應減少。'}</small>
        </div>
      ) : <div className="mom-verdict wait">先把收入、儲蓄和遺產填好，這裏就會計出每月可以用多少。</div>}

      <div className="mom-stats">
        <div><b>{money(f.need)}</b><span>每月生活錢</span></div>
        <div><b>{money(f.fun)}</b><span>每月開心錢 (包括旅行)</span></div>
        <div><b>{money(f.goal)}</b><span>每月心願錢</span></div>
        <div><b>{money(now?.total ?? 0)}</b><span>今日淨資產</span></div>
      </div>

      {edit && (
        <section className="mom-card wide mom-settings">
          <h2>基本設定</h2>
          <div className="mom-edit-grid">
            <label>稱呼<input value={d.name ?? ''} onChange={(e) => set({ name: e.target.value })} /></label>
            <label>有問題找誰<input value={d.helper ?? ''} onChange={(e) => set({ helper: e.target.value })} /></label>
            <label>計劃到幾歲<Num value={d.horizon ?? 120} onChange={(n) => set({ horizon: n })} /></label>
            <label>到時留下現金 (今日的錢)<Num value={d.leave ?? 0} onChange={(n) => set({ leave: n })} /></label>
            <label>儲蓄預計回報 (每年 %)<Num value={d.ret} step={0.1} onChange={(n) => set({ ret: n })} /></label>
            <label>物價上升 (每年 %)<Num value={d.infl} step={0.1} onChange={(n) => set({ infl: n })} /></label>
            <label>遺產現金預計收到<input type="month" value={d.estate_arrives ?? ''} onChange={(e) => set({ estate_arrives: e.target.value })} /></label>
            <label className="check"><span><input type="checkbox" checked={d.same_children !== false} onChange={(e) => set({ same_children: e.target.checked })} /> 子女全部是兩夫婦所生</span></label>
          </div>
        </section>
      )}

      <div className="mom-grid">
        <Section title="每年預算" sub="一年一次或幾次的開支，先預留" wide>
          <YearBudget p={p} f={f} edit={edit} d={d} set={set} />
        </Section>

        <Section title="每月預算" sub="三個錢罐，移動滑桿調整大小" wide>
          <MonthBudget p={p} f={f} edit={edit} d={d} set={set} sp={sp} onSplit={onSplit} />
          {splitDirty && (
            <div className="mom-dirty">
              <span>錢罐比例已改變。</span>
              <button type="button" className="mom-btn" onClick={saveSplit}>儲存比例</button>
              <button type="button" className="mom-btn ghost" onClick={() => setLive(saved)}>還原</button>
            </div>
          )}
          <p className="mom-note">預算用今日的錢計算，每年一月可以跟物價調高約 {p.infl}%。</p>
        </Section>

        <Section title="現金和物業，每年的變化" sub={`由今日到 ${f.horizon} 歲`} wide>
          <MomChart series={f.series} arrivesYear={Number((p.estate_arrives || '').slice(0, 4)) || null} runsOut={null} />
        </Section>

        <Section title="錢從哪裏來" sub="每月">
          {edit ? <LinesEdit lines={d.income} onChange={(income) => set({ income })} hint="例如租金、CPP 遺屬金" /> : <LinesView lines={p.income} per="／月" />}
          {!edit && f.draw > 0 && (
            <ul className="mom-lines"><li><span>從儲蓄拿出<small>按計劃慢慢用，到 {f.horizon} 歲用完</small></span><b>{money(f.draw)}<small>／月</small></b></li></ul>
          )}
          {!edit && f.bridge > 0 && <p className="mom-note">遺產現金 {ym(p.estate_arrives)} 到手之前，{helper}先墊支，最多約 {money(f.bridge)}，遺產到手後歸還。</p>}
        </Section>

        <Section title="心願清單" sub="一次性的心願，從心願錢儲起">
          {edit ? <GoalsEdit goals={d.goals} onChange={(goals) => set({ goals })} /> : p.goals.length ? (
            <ul className="mom-goals">
              {p.goals.map((g) => {
                const pct = g.cost ? Math.min(100, (g.saved / g.cost) * 100) : 0
                const left = Math.max(0, g.cost - g.saved)
                return (
                  <li key={g.key}>
                    <div className="mom-goal-top"><span>{g.label}{g.yearly && <em className="mom-chip received">每年</em>}</span><b>{money(g.cost)}</b></div>
                    {!g.yearly && <div className="mom-progress"><span style={{ width: `${pct}%` }} /></div>}
                    <small>{g.yearly ? `每月存 ${money(goalMonthly(g))}，每年都去` : left > 0 ? `每月存 ${money(goalMonthly(g))}，${ym(g.by)}就夠` : '已經儲夠！'}</small>
                    {g.note && <small className="mom-goal-note">{g.note}</small>}
                  </li>
                )
              })}
            </ul>
          ) : <p className="mom-empty">每年大約有 {money(f.goal * 12)} 心願錢。想學一樣新東西、添置家具，或者為孫女準備一份大禮物？寫下來吧。</p>}
          {!edit && p.goals.length > 0 && goalMonths > f.goal + 1 && <p className="mom-note">心願需要每月 {money(goalMonths)}，比心願錢 {money(f.goal)} 多，可以把目標月份推遲一點。</p>}
        </Section>

        <Section title="儲蓄" sub="慢慢用，不用全部放在銀行">
          {edit ? <PotsEdit pots={d.savings} onChange={(savings) => set({ savings })} /> : p.savings.length ? (
            <ul className="mom-lines">
              {p.savings.map((s) => (
                <li key={s.key}>
                  <span>{s.label}<small>{KIND[s.kind]}{s.rate ? `，年息 ${s.rate}%` : ''}{s.matures ? `，${ym(s.matures)}到期` : ''}{s.note ? `，${s.note}` : ''}</small></span>
                  <b>{money(s.amount)}</b>
                </li>
              ))}
            </ul>
          ) : <p className="mom-empty">遺產現金到手後，在這裏記下放在哪間銀行。</p>}
          {f.estateCash > 0 && <p>計劃已計入遺產現金 <b>{money(f.estateCash)}</b>，預計 {ym(p.estate_arrives)} 收到。</p>}
          <p className="mom-note">預算假設儲蓄每年回報 {p.ret}%。如果回報只有 {p.ret - 1}%，每月預算約 {money(f.cautious)}。每年檢討一次就可以。</p>
        </Section>

        <Section title="爸爸的遺產" sub="處理需時，不急" wide>
          {edit ? <EstateEdit items={d.estate} onChange={(estate) => set({ estate })} /> : p.estate.length ? (
            <ul className="mom-lines">
              {p.estate.map((e) => (
                <li key={e.key}>
                  <span>{e.label}<small>{EKIND[e.kind ?? 'property']}，{ROUTE[e.route ?? 'estate']}{e.note ? `，${e.note}` : ''}</small></span>
                  <b><em className={`mom-chip ${e.status}`}>{STATUS[e.status]}</em>{e.value ? money(e.value) : ''}</b>
                </li>
              ))}
            </ul>
          ) : <p className="mom-empty">未有資料。</p>}
          {f.estateTotal > 0 && (
            <div className="mom-split">
              <p><b>經遺產處理：{money(f.estateTotal)}</b></p>
              <p>按卑詩省法例 (沒有遺囑)，媽媽先得 {money(Math.min(f.estateTotal, p.same_children !== false ? 300000 : 150000))}，再得餘下的一半 {money(f.estateToHer - Math.min(f.estateTotal, p.same_children !== false ? 300000 : 150000))}，合共 <b>{money(f.estateToHer)}</b>。另一半由子女平分。</p>
              {f.propertyToHer > 0 && <p>聯名物業直接歸媽媽，共 <b>{money(f.propertyToHer)}</b> (今日估值)，計劃中不出售，將來留給子女。</p>}
            </div>
          )}
        </Section>

        <MomLegacy p={p} d={d} f={f} edit={edit} set={set} born={born} helper={helper} />

        <Section title="理財小課堂" sub="每次讀一課就夠" wide>
          <div className="mom-lessons">
            {lessons(p, f).map((l, i) => (
              <details key={i} open={i === 0}>
                <summary>{l.t}</summary>
                <div>{l.body}</div>
              </details>
            ))}
          </div>
        </Section>
      </div>

      <p className="mom-foot">這一頁是家人一起整理的生活計劃，屬一般資料，不是法律、稅務或投資意見。重要決定請先和家人及專業人士商量。</p>
    </main>
  )
}

// ----------------------------------------------------------------- editors
function GoalsEdit({ goals, onChange }: { goals: Goal[]; onChange: (g: Goal[]) => void }) {
  const set = (i: number, patch: Partial<Goal>) => onChange(goals.map((g, j) => (j === i ? { ...g, ...patch } : g)))
  return (
    <div className="mom-edit">
      {goals.map((g, i) => (
        <div className="mom-edit-row goal" key={g.key}>
          <input aria-label="心願" placeholder="心願" value={g.label} onChange={(e) => set(i, { label: e.target.value })} />
          <label>費用<Num value={g.cost} onChange={(n) => set(i, { cost: n })} /></label>
          <label>已儲<Num value={g.saved} onChange={(n) => set(i, { saved: n })} /></label>
          <label>目標月份<input type="month" value={g.by} onChange={(e) => set(i, { by: e.target.value })} /></label>
          <label className="check"><span><input type="checkbox" checked={!!g.yearly} onChange={(e) => set(i, { yearly: e.target.checked })} /> 每年</span></label>
          <button type="button" className="mom-x" aria-label={`刪除 ${g.label}`} onClick={() => onChange(goals.filter((_, j) => j !== i))}>×</button>
        </div>
      ))}
      <button type="button" className="mom-add" onClick={() => {
        const d = new Date(); d.setMonth(d.getMonth() + 12)
        onChange([...goals, { key: newKey(), label: '', cost: 0, saved: 0, by: d.toISOString().slice(0, 7) }])
      }}>＋ 加一個心願</button>
    </div>
  )
}

function PotsEdit({ pots, onChange }: { pots: Pot[]; onChange: (p: Pot[]) => void }) {
  const set = (i: number, patch: Partial<Pot>) => onChange(pots.map((p, j) => (j === i ? { ...p, ...patch } : p)))
  return (
    <div className="mom-edit">
      {pots.map((p, i) => (
        <div className="mom-edit-row goal" key={p.key}>
          <input aria-label="戶口" placeholder="銀行及戶口" value={p.label} onChange={(e) => set(i, { label: e.target.value })} />
          <label>種類<select value={p.kind} onChange={(e) => set(i, { kind: e.target.value as PotKind })}>
            {Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select></label>
          <label>金額<Num value={p.amount} onChange={(n) => set(i, { amount: n })} /></label>
          <label>年息 %<Num value={p.rate ?? null} step={0.01} onChange={(n) => set(i, { rate: n })} /></label>
          <label>到期<input type="month" value={p.matures ?? ''} onChange={(e) => set(i, { matures: e.target.value })} /></label>
          <button type="button" className="mom-x" aria-label={`刪除 ${p.label}`} onClick={() => onChange(pots.filter((_, j) => j !== i))}>×</button>
        </div>
      ))}
      <button type="button" className="mom-add" onClick={() => onChange([...pots, { key: newKey(), label: '', kind: 'cash', amount: 0 }])}>＋ 加一個戶口</button>
    </div>
  )
}

function EstateEdit({ items, onChange }: { items: EstateItem[]; onChange: (e: EstateItem[]) => void }) {
  const set = (i: number, patch: Partial<EstateItem>) => onChange(items.map((x, j) => (j === i ? { ...x, ...patch } : x)))
  return (
    <div className="mom-edit">
      {items.map((x, i) => (
        <div className="mom-edit-row goal" key={x.key}>
          <input aria-label="資產" placeholder="資產" value={x.label} onChange={(e) => set(i, { label: e.target.value })} />
          <label>估值<Num value={x.value} onChange={(n) => set(i, { value: n })} /></label>
          <label>狀態<select value={x.status} onChange={(e) => set(i, { status: e.target.value as EstateStatus })}>
            {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select></label>
          <label>種類<select value={x.kind ?? 'property'} onChange={(e) => set(i, { kind: e.target.value as EstateKind })}>
            {Object.entries(EKIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select></label>
          <label>怎樣傳給媽媽<select value={x.route ?? 'estate'} onChange={(e) => set(i, { route: e.target.value as EstateRoute })}>
            {Object.entries(ROUTE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select></label>
          <input aria-label="備註" placeholder="備註" value={x.note ?? ''} onChange={(e) => set(i, { note: e.target.value })} />
          <button type="button" className="mom-x" aria-label={`刪除 ${x.label}`} onClick={() => onChange(items.filter((_, j) => j !== i))}>×</button>
        </div>
      ))}
      <button type="button" className="mom-add" onClick={() => onChange([...items, { key: newKey(), label: '', value: null, status: 'pending', kind: 'cash', route: 'estate' }])}>＋ 加一項資產</button>
    </div>
  )
}
