import { useState } from 'react'
import type { ReactNode } from 'react'
import { EMPTY_PLAN, buyingPower, flow, money, monthsUntil, newKey, saveMomPlan } from './mom'
import type { EstateItem, EstateKind, EstateRoute, EstateStatus, Goal, Line, MomPlan, Pot, PotKind } from './mom'
import { MomChart } from './MomChart'

// A gentle page for a parent: where the money comes from, where it goes, what is set aside for joy,
// and short lessons. Large type, light colours, all in Traditional Chinese.

const KIND: Record<PotKind, string> = { cash: '銀行存款', gic: '定期存款 (GIC)', invest: '投資' }
const STATUS: Record<EstateStatus, string> = { pending: '處理中', received: '已收到', unknown: '待確認' }
const ROUTE: Record<EstateRoute, string> = { joint: '聯名，直接歸媽媽', estate: '經遺產處理，按法例分配' }
const EKIND: Record<EstateKind, string> = { property: '物業', cash: '現金' }
const ym = (s?: string) => (s && s.length >= 7 ? `${s.slice(0, 4)} 年 ${Number(s.slice(5, 7))} 月` : '')

// ----------------------------------------------------------------- small pieces
function Jars({ f }: { f: ReturnType<typeof flow> }) {
  const parts = [
    { k: 'need', label: '生活錢', v: f.needs },
    { k: 'fun', label: '開心錢', v: f.fun },
    { k: 'goal', label: '心願錢', v: f.goals },
    { k: 'safe', label: '安心錢', v: Math.max(0, f.safe) },
  ]
  const total = Math.max(f.monthIn, parts.reduce((s, p) => s + p.v, 0), 1)
  return (
    <div className="mom-jars">
      <div className="mom-bar" role="img" aria-label="每月收入的分配">
        {parts.map((p) => p.v > 0 && <span key={p.k} className={`j-${p.k}`} style={{ width: `${(p.v / total) * 100}%` }} />)}
      </div>
      <ul className="mom-legend">
        {parts.map((p) => (
          <li key={p.k}><i className={`j-${p.k}`} />{p.label}<b>{money(p.v)}</b></li>
        ))}
      </ul>
      {f.safe < 0 && (
        <p className="mom-note">每月支出比收入多 {money(-f.safe)}，差額由儲蓄支付。這是計劃之內的，請看下面「錢可以用到幾歲」。</p>
      )}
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
function lessons(p: MomPlan, f: ReturnType<typeof flow>): { t: string; body: ReactNode }[] {
  const helper = p.helper?.trim() || '家人'
  const ten = Math.round(buyingPower(p.infl, 10))
  return [
    {
      t: '一、三個錢罐：生活、開心、安心',
      body: <>
        <p>每個月收到的錢，先分成三份：</p>
        <ul>
          <li><b>生活錢</b>：食物、水電、保險、地稅，一定要付的。</li>
          <li><b>開心錢</b>：飲茶、買花、探朋友、旅行。這是計劃的一部分，用了不需要內疚。</li>
          <li><b>安心錢</b>：剩下的放入儲蓄，留給將來和意外。</li>
        </ul>
        <p>只要生活錢有着落，安心錢足夠，開心錢就是應該用的。</p>
      </>,
    },
    {
      t: '二、第一年，不作重大決定',
      body: <>
        <p>失去親人後的第一年，心情起伏很大。專家一般建議，這段時間不要急於賣樓、搬屋、借錢給別人，或者做大額投資。</p>
        <p>有人催促你「快啲決定」，就是最需要停一停的時候。先和{helper}商量，慢慢來。</p>
      </>,
    },
    {
      t: '三、防騙五招',
      body: <>
        <ul>
          <li>稅局 (CRA)、銀行、警察，<b>不會</b>打電話要你即時付款、買禮品卡或者講出密碼。</li>
          <li>「孫仔孫女出事，要即刻匯錢」：先掛線，再打去本人的電話核實。</li>
          <li>網上認識的新朋友開口借錢，一定是騙局。</li>
          <li>「保證高回報、零風險」的投資，不存在。</li>
          <li>凡是涉及錢，記住一句：<b>先掛線，再打給{helper}。</b></li>
        </ul>
      </>,
    },
    {
      t: '四、錢放在銀行安全嗎？',
      body: <>
        <p>加拿大有存款保險 (CDIC)。在每一間會員銀行，同一類存款 (例如你個人名下的戶口和 GIC) 最多保障 <b>$100,000</b>，包括利息。</p>
        <p>所以如果存款很多，可以分開幾間大銀行存放，每間不超過 $100,000。股票和基金不在保障範圍之內。</p>
        <p className="mom-src"><a href="https://www.cdic.ca/your-coverage/how-deposit-insurance-works/" target="_blank" rel="noreferrer">CDIC 存款保險說明</a></p>
      </>,
    },
    {
      t: '五、定期存款 (GIC) 是甚麼？',
      body: <>
        <p>GIC 就像香港的定期：把錢存入銀行一段時間 (例如一年)，到期取回本金加利息，本金不會少。</p>
        <p>好方法是「分梯級」：把錢分成幾份，分別一年、兩年、三年到期。每年都有一份到期可以用，其餘繼續收息。</p>
      </>,
    },
    {
      t: '六、為甚麼錢要有少少增長？',
      body: <>
        <p>物價每年都會上升。以每年 {p.infl}% 計算，今日的 $100，十年後只可以買到大約 <b>${ten}</b> 的東西。</p>
        <p>所以一部分不急用的錢，可以放在穩健的地方慢慢增長，抵消物價上升。這個計劃已經把物價上升計算在內。</p>
      </>,
    },
    {
      t: '七、爸爸沒有遺囑，遺產怎樣分？',
      body: <>
        <p>在卑詩省，沒有遺囑時，配偶可以先得到家居用品，再加首 <b>$300,000</b>，餘下的一半歸配偶，另一半由子女平分 (子女都是兩夫婦所生的情況)。</p>
        <p>聯名持有 (joint tenancy) 的物業或戶口，直接歸在世的一方，不經遺產處理，只需到土地註冊處辦理過名。</p>
        <p>只在爸爸一人名下的資產，要經遺產處理，向法院申請，通常需要幾個月至一年以上。{f.estateTotal > 0 ? `你的計劃中，經遺產處理的是 ${money(f.estateTotal)}，媽媽按法例可得 ${money(f.estateToHer)}。` : ''}</p>
        <p className="mom-src">這是一般資料，以律師意見為準。<a href="https://wiki.clicklaw.bc.ca/index.php/When_Someone_Dies_Without_a_Will" target="_blank" rel="noreferrer">Clicklaw 說明</a></p>
      </>,
    },
    {
      t: '八、政府福利，記得申請',
      body: <>
        <ul>
          <li><b>加拿大退休金遺屬金 (CPP Survivor’s Pension)</b>：每月發放，需要申請。65 歲或以上，2026 年最高每月 $904.59；和自己的 CPP 合計有上限。</li>
          <li><b>CPP 身故津貼</b>：一次過 $2,500，付給遺產。</li>
          <li>收入改變後，老人保障金 (OAS) 和保證收入補助 (GIS) 的金額也可能改變，每年報稅就會重新計算。</li>
        </ul>
        <p className="mom-src"><a href="https://www.canada.ca/en/services/benefits/publicpensions/cpp/cpp-survivor-pension.html" target="_blank" rel="noreferrer">Service Canada 遺屬金</a></p>
      </>,
    },
    {
      t: '九、每年報稅很重要',
      body: <>
        <p>每年四月底前報稅。即使沒有收入，也要報，因為政府的福利和退稅都是根據報稅計算。租金收入也要申報。</p>
        <p>爸爸的最後一份報稅表，由處理遺產的家人負責，媽媽不需要擔心。</p>
      </>,
    },
    {
      t: '十、你的計劃，一句話',
      body: f.filled ? (
        <p>每月收入 {money(f.monthIn)}，生活需要 {money(f.needs)}，每月有 {money(f.fun)} 開心錢。
          {f.lastsTo === null ? ` 按現時計劃，錢足夠用到 ${f.horizon} 歲。` : ` 按現時計劃，現金可用到大約 ${f.lastsTo} 歲，之後還有物業，我們會一起調整。`}
          {' '}有任何疑問，隨時問{helper}。</p>
      ) : <p>數字填好之後，這裏會用一句話說出你的計劃。</p>,
    },
  ]
}

// ----------------------------------------------------------------- page
export function MomPage({ plan, born, userId, onReload }: { plan: MomPlan; born?: string; userId: string; onReload: () => void }) {
  const [edit, setEdit] = useState(false)
  const [d, setD] = useState<MomPlan>(plan)
  const [msg, setMsg] = useState<string | null>(null)
  const p = edit ? d : plan
  const f = flow(p, born)
  const set = (patch: Partial<MomPlan>) => setD((x) => ({ ...x, ...patch }))
  const name = p.name || EMPTY_PLAN.name

  const save = async () => {
    setMsg('儲存中…')
    try { await saveMomPlan(userId, d); setMsg('已儲存'); setEdit(false); onReload() } catch (e) { setMsg(`未能儲存：${(e as Error).message}`) }
  }
  const startEdit = () => { setD(plan); setEdit(true); setMsg(null) }

  const verdict = !f.filled
    ? { tone: 'wait', text: '先把收入和儲蓄填好，這裏就會告訴你錢夠不夠用。' }
    : !f.costsFilled
      ? { tone: 'wait', text: '收入和遺產已經填好。再填每月生活開支，計劃就會準確。' }
      : f.lastsTo === null
        ? { tone: 'good', text: `按這個計劃，錢足夠用到 ${f.horizon} 歲。可以放心享受生活。` }
        : { tone: 'care', text: `按現時計劃，現金可用到大約 ${f.lastsTo} 歲，之後還有物業。不用擔心，我們會一起調整開支或投資。` }
  const now = f.series[0]

  return (
    <main className="mom tc-text">
      <header className="mom-hero">
        <div>
          <h1>{name}的安心錢包</h1>
          <p className="mom-lead">錢有計劃，生活就可以安心。這一頁說明每個月的錢從哪裏來、用在哪裏，以及為心願留了多少。</p>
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

      <div className={`mom-verdict ${verdict.tone}`}>{verdict.text}</div>

      <div className="mom-stats">
        <div><b>{money(f.monthIn)}</b><span>每月收入</span></div>
        <div><b>{money(f.needs)}</b><span>每月生活需要</span></div>
        <div><b>{money(f.fun)}</b><span>每月開心錢</span></div>
        <div><b>{money((now?.total ?? f.savings) + (now && now.year < Number((p.estate_arrives || '').slice(0, 4)) ? f.estateCash : 0))}</b><span>淨資產 (連遺產)</span></div>
      </div>

      {edit && (
        <section className="mom-card wide mom-settings">
          <h2>基本設定</h2>
          <div className="mom-edit-grid">
            <label>稱呼<input value={d.name ?? ''} onChange={(e) => set({ name: e.target.value })} /></label>
            <label>有問題找誰<input value={d.helper ?? ''} onChange={(e) => set({ helper: e.target.value })} /></label>
            <label>儲蓄預計回報 (每年 %)<Num value={d.ret} step={0.1} onChange={(n) => set({ ret: n })} /></label>
            <label>物價上升 (每年 %)<Num value={d.infl} step={0.1} onChange={(n) => set({ infl: n })} /></label>
            <label>備用金要夠幾個月<Num value={d.safety_months} onChange={(n) => set({ safety_months: n })} /></label>
            <label>計劃到幾歲<Num value={d.horizon ?? 120} onChange={(n) => set({ horizon: n })} /></label>
            <label>遺產現金預計收到<input type="month" value={d.estate_arrives ?? ''} onChange={(e) => set({ estate_arrives: e.target.value })} /></label>
            <label className="check"><span><input type="checkbox" checked={d.same_children !== false} onChange={(e) => set({ same_children: e.target.checked })} /> 子女全部是兩夫婦所生</span></label>
          </div>
        </section>
      )}

      <div className="mom-grid">
        <Section title="每月的錢怎樣分" sub="三個錢罐" wide>
          <Jars f={f} />
        </Section>

        <Section title="淨資產走勢" sub={`由今日到 ${f.horizon} 歲，每年一點`} wide>
          <MomChart series={f.series} arrivesYear={Number((p.estate_arrives || '').slice(0, 4)) || null} runsOut={f.costsFilled ? f.lastsTo : null} />
        </Section>

        <Section title="錢從哪裏來" sub="每月收入">
          {edit ? <LinesEdit lines={d.income} onChange={(income) => set({ income })} hint="例如租金、利息" /> : <LinesView lines={p.income} per="／月" />}
        </Section>

        <Section title="生活錢" sub="每月必要開支">
          {edit ? <LinesEdit lines={d.needs} onChange={(needs) => set({ needs })} hint="例如食物、水電" /> : <LinesView lines={p.needs} per="／月" />}
          <h3>每年付一次的</h3>
          {edit ? <LinesEdit lines={d.yearly} onChange={(yearly) => set({ yearly })} hint="例如地稅、保險" /> : <LinesView lines={p.yearly} per="／年" />}
          {!edit && p.yearly.length > 0 && <p className="mom-note">每年的開支已平均分到每個月，即每月 {money(p.yearly.reduce((s, l) => s + (l.amount || 0), 0) / 12)}。</p>}
        </Section>

        <Section title="開心錢與心願" sub="用了不需要內疚">
          {edit ? (
            <label className="mom-inline">每月開心錢<Num value={d.fun} onChange={(n) => set({ fun: n })} /></label>
          ) : (
            <p className="mom-fun">每月 <b>{money(p.fun)}</b> 隨意用：飲茶、買花、探朋友、送禮物給孫女。</p>
          )}
          <h3>心願清單</h3>
          {edit ? <GoalsEdit goals={d.goals} onChange={(goals) => set({ goals })} /> : p.goals.length ? (
            <ul className="mom-goals">
              {p.goals.map((g) => {
                const pct = g.cost ? Math.min(100, (g.saved / g.cost) * 100) : 0
                const left = Math.max(0, g.cost - g.saved)
                return (
                  <li key={g.key}>
                    <div className="mom-goal-top"><span>{g.label}</span><b>{money(g.cost)}</b></div>
                    <div className="mom-progress"><span style={{ width: `${pct}%` }} /></div>
                    <small>{left > 0 ? `每月存 ${money(left / monthsUntil(g.by))}，${g.by.replace('-', ' 年 ')} 月就夠` : '已經儲夠，可以出發！'}{g.note ? `，${g.note}` : ''}</small>
                  </li>
                )
              })}
            </ul>
          ) : <p className="mom-empty">想去旅行、回香港探親、學一樣新東西？寫下來，計劃會幫你預留。</p>}
        </Section>

        <Section title="安心錢" sub="儲蓄與備用金">
          {edit ? <PotsEdit pots={d.savings} onChange={(savings) => set({ savings })} /> : p.savings.length ? (
            <ul className="mom-lines">
              {p.savings.map((s) => (
                <li key={s.key}>
                  <span>{s.label}<small>{KIND[s.kind]}{s.rate ? `，年息 ${s.rate}%` : ''}{s.matures ? `，${s.matures} 到期` : ''}{s.note ? `，${s.note}` : ''}</small></span>
                  <b className={s.amount ? '' : 'mom-missing'}>{s.amount ? money(s.amount) : '待填'}</b>
                </li>
              ))}
            </ul>
          ) : <p className="mom-empty">未有資料，按「修改數字」填寫。</p>}
          {f.needs > 0 && (
            <div className="mom-cover">
              <div className="mom-progress big"><span className={f.safetyMonths >= p.safety_months ? 'ok' : ''} style={{ width: `${Math.min(100, (f.safetyMonths / p.safety_months) * 100)}%` }} /></div>
              <small>銀行存款和 GIC 足夠支付 <b>{f.safetyMonths.toFixed(1)}</b> 個月生活，目標是 {p.safety_months} 個月 ({money(f.safetyTarget)})。{f.safetyMonths >= p.safety_months ? '已經足夠。' : ''}</small>
            </div>
          )}
          <h3>錢可以用到幾歲</h3>
          <p>{!f.filled || f.age === null ? '填好數字後會計算。' : !f.costsFilled ? '填好每月生活開支後會計算。' : f.lastsTo === null
            ? `現時 ${f.age} 歲。按每年回報 ${p.ret}%、物價上升 ${p.infl}% 計算，現金足夠用到 ${f.horizon} 歲，物業不需要出售。`
            : `現時 ${f.age} 歲。按每年回報 ${p.ret}%、物價上升 ${p.infl}% 計算，現金可用到大約 ${f.lastsTo} 歲，之後可以考慮用物業 (例如出售或縮細)。`}
          </p>
          {f.bridge > 0 && <p className="mom-note">遺產現金到手之前，現金最多短缺約 {money(f.bridge)}。這段時間由{p.helper?.trim() || '家人'}先墊支，遺產到手後歸還。</p>}
          {f.estateCash > 0 && <p className="mom-note">已計入遺產現金 {money(f.estateCash)}，預計 {ym(p.estate_arrives)} 收到。</p>}
        </Section>

        <Section title="爸爸的遺產" sub="處理需時，不急">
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
              {f.propertyToHer > 0 && <p>聯名物業直接歸媽媽，共 <b>{money(f.propertyToHer)}</b> (今日估值)。</p>}
            </div>
          )}
        </Section>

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
