import type { ReactNode } from 'react'
import { DOCS, defaultMine, flow, money, newKey, probateFee, respGrant } from './mom'
import type { AssetKind, DocStatus, Grandchild, InfoItem, MomPlan, MyAsset, PassRoute } from './mom'

// Four sections for the Mom page, in Traditional Chinese: her own estate plan (what would go through
// probate and what it would cost), gifts to grandchildren while she is alive, spending to the end with
// a care reserve ("die with zero"), and a "just in case" list of where things are kept.
// Every figure and name lives in the private database; nothing personal is in this file.

type F = ReturnType<typeof flow>
const ROUTE: Record<PassRoute, string> = { will: '經遺囑，要遺產認證', beneficiary: '指定受益人，直接給對方', joint: '聯名，直接歸另一位業主' }
const AKIND: Record<AssetKind, string> = { home: '自住物業', rental: '出租物業', cash: '現金或 GIC', registered: 'TFSA 或 RRIF' }
const DSTAT: Record<DocStatus, string> = { todo: '未辦', doing: '進行中', done: '已完成' }
const TIPS: Record<AssetKind, string> = {
  home: '自住物業加子女聯名，可以不經遺產認證；但要承擔子女離婚、欠債等風險，將來分配也容易有爭議。先問律師。',
  rental: '出租物業加子女的名，會被當作即時賣出部分業權，要交增值稅 (capital gains)，亦可能要交物業轉讓稅。只為省下認證費，通常不值得。',
  cash: 'GIC 可以放入 TFSA 並寫上繼承人，或者改買保險公司的保本 GIC 或分隔基金 (segregated fund) 並寫上受益人，都不經遺產認證。',
  registered: '確認每個 TFSA 和 RRIF 都寫上受益人或繼承人。',
}

function Card({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  return <section className="mom-card wide"><h2>{title}{sub && <small>{sub}</small>}</h2>{children}</section>
}
function Num({ value, onChange }: { value: number | null | undefined; onChange: (n: number) => void }) {
  return <input type="number" inputMode="decimal" value={value ?? ''} onChange={(e) => onChange(Number(e.target.value))} />
}

export function MomLegacy({ p, d, f, edit, set, born, helper }: {
  p: MomPlan; d: MomPlan; f: F; edit: boolean; set: (x: Partial<MomPlan>) => void; born?: string; helper: string
}) {
  const year = new Date().getFullYear()
  const mine = p.mine ?? defaultMine(p, f.estateCash)
  const viaWill = mine.filter((a) => a.route === 'will').reduce((s, a) => s + (a.value || 0), 0)
  const direct = mine.filter((a) => a.route !== 'will').reduce((s, a) => s + (a.value || 0), 0)
  const fee = probateFee(viaWill)
  const kinds = [...new Set(mine.filter((a) => a.route === 'will').map((a) => a.kind))]
  const kids = p.kids ?? []
  const giftsYear = kids.reduce((s, k) => s + (!k.until || year <= k.until ? k.gift || 0 : 0), 0)
  const reserve = p.reserve ?? 0
  const suggest = f.horizon > 105 ? flow({ ...p, horizon: 100, reserve: reserve || 150000 }, born) : null

  return <>
    <Card title="安心用到最後" sub="錢留給自己用，也趁在生時送出心意">
      <p>一個好的計劃，不是留下最多的錢，而是<b>生活得好，到最後剛好用完</b>，同時留一筆備用金應付護理或意外。</p>
      <ul className="mom-lines">
        <li><span>每月安心使用<small>已扣除送給孫女的心意和備用金</small></span><b>{money(f.budget)}<small>／月</small></b></li>
        <li><span>今年送給孫女</span><b>{money(giftsYear)}</b></li>
        <li><span>護理備用金<small>不動用，萬一需要請人照顧或入住護理院</small></span><b>{reserve ? money(reserve) : '未設定'}</b></li>
        <li><span>物業<small>不出售，將來留給家人</small></span><b>{money(f.propertyToHer)}</b></li>
      </ul>
      {suggest && (
        <p className="mom-note">計劃現在算到 {f.horizon} 歲{f.age !== null ? ` (媽媽今年 ${f.age} 歲)` : ''}。如果改為算到 100 歲，並留 {money(reserve || 150000)} 護理備用金，每月可以安心使用約 <b>{money(suggest.budget)}</b>。在「修改數字」的基本設定更改。</p>
      )}
      {edit && (
        <div className="mom-edit-grid">
          <label>計劃到幾歲<Num value={d.horizon ?? 120} onChange={(n) => set({ horizon: n })} /></label>
          <label>護理備用金 (今日的錢)<Num value={d.reserve ?? 0} onChange={(n) => set({ reserve: n })} /></label>
        </div>
      )}
    </Card>

    <Card title="送給孫女的心意" sub="在生時送出，看到她們開心">
      {edit ? <KidsEdit kids={d.kids ?? []} onChange={(x) => set({ kids: x })} /> : kids.length ? (
        <ul className="mom-kids">
          {kids.map((k) => <Kid key={k.key} k={k} year={year} />)}
        </ul>
      ) : <p className="mom-empty">按「修改數字」加入孫女的名字和出生年份。</p>}
      {!edit && giftsYear > 0 && <p className="mom-note">計劃已計入每年送出的 {money(giftsYear)}，每月預算已經相應調整，不會影響媽媽自己的生活。</p>}
      <p className="mom-note">加拿大和香港都沒有贈與稅，送現金很簡單。送股票或物業，會當作賣出，可能要交增值稅。送錢給未滿 18 歲的孫女作投資，利息和股息要由媽媽報稅；放入 RESP 就沒有這個問題。</p>
    </Card>

    <Card title="媽媽的遺產規劃" sub="爸爸的經驗：早一點安排，家人少很多麻煩">
      {edit ? <MineEdit items={d.mine ?? defaultMine(d, f.estateCash)} onChange={(x) => set({ mine: x })} /> : (
        <ul className="mom-lines">
          {mine.map((a) => (
            <li key={a.key}>
              <span>{a.label}<small>{AKIND[a.kind]}，{ROUTE[a.route]}{a.note ? `，${a.note}` : ''}</small></span>
              <b>{money(a.value)}</b>
            </li>
          ))}
        </ul>
      )}
      {!p.mine && !edit && <p className="mom-note">以上是估計，按「修改數字」更正。</p>}
      <div className="mom-split">
        <p><b>經遺囑及遺產認證：{money(viaWill)}</b>，卑詩省認證費約 <b>{money(fee)}</b> (約 1.4%)，律師費另計。</p>
        {direct > 0 && <p>直接給受益人或聯名業主：{money(direct)}，不用認證費。</p>}
        <p>立遺囑不會免除認證費，但可以決定誰得到甚麼 (例如留一部分給孫女)，手續快得多，律師費也少得多。</p>
      </div>
      {kinds.length > 0 && <>
        <h3>可以怎樣減少認證費</h3>
        <ul className="mom-tips">
          {kinds.map((k) => <li key={k}><b>{AKIND[k]}</b>：{TIPS[k]}</li>)}
          <li><b>自我信託 (alter ego trust)</b>：65 歲或以上可以設立，放入信託的資產不經遺產認證。設立和每年報稅都有費用，資產較多時才值得，請問律師。</li>
        </ul>
      </>}
      <h3>要辦的文件</h3>
      <ul className="mom-docs">
        {DOCS.map((x) => {
          const st = (edit ? d.docs : p.docs)?.[x.k] ?? 'todo'
          return (
            <li key={x.k}>
              <div><b>{x.label}</b><small>{x.why}</small></div>
              {edit ? (
                <select aria-label={`${x.label} 狀態`} value={st} onChange={(e) => set({ docs: { ...d.docs, [x.k]: e.target.value as DocStatus } })}>
                  {Object.entries(DSTAT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              ) : <em className={`mom-chip doc-${st}`}>{DSTAT[st]}</em>}
            </li>
          )
        })}
      </ul>
      <p className="mom-note">這是一般資料，不是法律或稅務意見。請和{helper}一起，帶這一頁去見律師和會計師。</p>
    </Card>

    <Card title="「萬一」資料清單" sub="只寫放在哪裏和找誰，不要寫戶口號碼或密碼">
      {edit ? <InfoEdit items={d.info ?? []} onChange={(x) => set({ info: x })} /> : (p.info ?? []).length ? (
        <ul className="mom-lines">
          {(p.info ?? []).map((x) => (
            <li key={x.key}><span>{x.what}{x.contact && <small>{x.contact}</small>}</span><b className={x.where ? '' : 'mom-missing'}>{x.where || '待填'}</b></li>
          ))}
        </ul>
      ) : <p className="mom-empty">按「修改數字」加入，例如遺囑正本、律師、銀行、物業文件、醫生和藥物清單。</p>}
    </Card>
  </>
}

function Kid({ k, year }: { k: Grandchild; year: number }) {
  const g = respGrant(k, year)
  let tip: ReactNode
  if (k.where === 'abroad') tip = <>住在加拿大以外，不能開 RESP 或 TFSA。可以直接送現金，或者為她的教育每年儲一筆。</>
  else if (g.age === null) tip = <>填上出生年份，就會計出 RESP 政府補助。</>
  else if (g.open) tip = <>RESP 教育儲蓄：每年放 $2,500，政府額外加 <b>$500</b> (20%)。還可以拿到約 <b>{money(g.left)}</b> 政府補助。祖母也可以做供款人。</>
  else if (g.age >= 18) tip = <>已滿 18 歲：可以送錢放入她自己的 TFSA (投資增長免稅)，或者首次置業儲蓄戶口 (FHSA)。</>
  else tip = <>RESP 補助只到 17 歲那一年。可以直接送現金，或為她的教育儲一筆。</>
  return (
    <li>
      <div className="mom-goal-top"><span>{k.name}{g.age !== null && <small> {g.age} 歲</small>}<em className="mom-chip">{k.where === 'ca' ? '在加拿大' : '在外地'}</em></span><b>{k.gift ? `${money(k.gift)}／年` : '未定'}</b></div>
      <small>{tip}</small>
    </li>
  )
}

function KidsEdit({ kids, onChange }: { kids: Grandchild[]; onChange: (x: Grandchild[]) => void }) {
  const set = (i: number, patch: Partial<Grandchild>) => onChange(kids.map((x, j) => (j === i ? { ...x, ...patch } : x)))
  return (
    <div className="mom-edit">
      {kids.map((k, i) => (
        <div className="mom-edit-row goal" key={k.key}>
          <input aria-label="名字" placeholder="名字" value={k.name} onChange={(e) => set(i, { name: e.target.value })} />
          <label>出生年份<Num value={k.born} onChange={(n) => set(i, { born: n || undefined })} /></label>
          <label>住在<select value={k.where} onChange={(e) => set(i, { where: e.target.value as Grandchild['where'] })}>
            <option value="ca">加拿大</option><option value="abroad">外地</option>
          </select></label>
          <label>每年送<Num value={k.gift} onChange={(n) => set(i, { gift: n })} /></label>
          <label>送到哪一年<Num value={k.until} onChange={(n) => set(i, { until: n || undefined })} /></label>
          <label>RESP 已供款<Num value={k.resp_in} onChange={(n) => set(i, { resp_in: n })} /></label>
          <button type="button" className="mom-x" aria-label={`刪除 ${k.name}`} onClick={() => onChange(kids.filter((_, j) => j !== i))}>×</button>
        </div>
      ))}
      <button type="button" className="mom-add" onClick={() => onChange([...kids, { key: newKey(), name: '', where: 'ca', gift: 0 }])}>＋ 加一位孫兒</button>
    </div>
  )
}

function MineEdit({ items, onChange }: { items: MyAsset[]; onChange: (x: MyAsset[]) => void }) {
  const set = (i: number, patch: Partial<MyAsset>) => onChange(items.map((x, j) => (j === i ? { ...x, ...patch } : x)))
  return (
    <div className="mom-edit">
      {items.map((a, i) => (
        <div className="mom-edit-row goal" key={a.key}>
          <input aria-label="資產" placeholder="資產" value={a.label} onChange={(e) => set(i, { label: e.target.value })} />
          <label>估值<Num value={a.value} onChange={(n) => set(i, { value: n })} /></label>
          <label>種類<select value={a.kind} onChange={(e) => set(i, { kind: e.target.value as AssetKind })}>
            {Object.entries(AKIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select></label>
          <label>將來怎樣傳下去<select value={a.route} onChange={(e) => set(i, { route: e.target.value as PassRoute })}>
            {Object.entries(ROUTE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select></label>
          <input aria-label="備註" placeholder="備註" value={a.note ?? ''} onChange={(e) => set(i, { note: e.target.value })} />
          <button type="button" className="mom-x" aria-label={`刪除 ${a.label}`} onClick={() => onChange(items.filter((_, j) => j !== i))}>×</button>
        </div>
      ))}
      <button type="button" className="mom-add" onClick={() => onChange([...items, { key: newKey(), label: '', value: 0, kind: 'cash', route: 'will' }])}>＋ 加一項資產</button>
    </div>
  )
}

function InfoEdit({ items, onChange }: { items: InfoItem[]; onChange: (x: InfoItem[]) => void }) {
  const set = (i: number, patch: Partial<InfoItem>) => onChange(items.map((x, j) => (j === i ? { ...x, ...patch } : x)))
  return (
    <div className="mom-edit">
      {items.map((x, i) => (
        <div className="mom-edit-row goal" key={x.key}>
          <input aria-label="項目" placeholder="項目，例如遺囑正本" value={x.what} onChange={(e) => set(i, { what: e.target.value })} />
          <input aria-label="放在哪裏" placeholder="放在哪裏" value={x.where} onChange={(e) => set(i, { where: e.target.value })} />
          <input aria-label="找誰" placeholder="找誰 (名字、公司)" value={x.contact ?? ''} onChange={(e) => set(i, { contact: e.target.value })} />
          <button type="button" className="mom-x" aria-label={`刪除 ${x.what}`} onClick={() => onChange(items.filter((_, j) => j !== i))}>×</button>
        </div>
      ))}
      <button type="button" className="mom-add" onClick={() => onChange([...items, { key: newKey(), what: '', where: '' }])}>＋ 加一項 <span className="sub inline">不要寫戶口號碼或密碼</span></button>
    </div>
  )
}
