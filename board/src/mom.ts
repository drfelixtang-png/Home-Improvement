// Mom page: a calm money plan for a parent, in Traditional Chinese.
// Every figure lives in the private database (table mom_plan, owner only); nothing personal is in this file.
import { supabase } from '../../src/lib/supabase'

export interface Line { key: string; label: string; amount: number; note?: string }
export type PotKind = 'cash' | 'gic' | 'invest'
export interface Pot { key: string; label: string; kind: PotKind; amount: number; rate?: number; matures?: string; note?: string }
export interface Goal { key: string; label: string; cost: number; saved: number; by: string; note?: string; yearly?: boolean }

/** What a wish needs each month: a yearly trip is its cost spread over 12 months; a one-off is the rest spread to its date. */
export const goalMonthly = (g: Goal, today: Date = new Date()) =>
  g.yearly ? (g.cost || 0) / 12 : Math.max(0, (g.cost || 0) - (g.saved || 0)) / monthsUntil(g.by, today)
export type EstateStatus = 'pending' | 'received' | 'unknown'
// joint: held in joint tenancy, passes straight to her outside the estate.
// estate: goes through the estate and is split by BC law (no will).
export type EstateRoute = 'joint' | 'estate'
export type EstateKind = 'property' | 'cash'
export interface EstateItem {
  key: string; label: string; value: number | null; status: EstateStatus; note?: string
  route?: EstateRoute; kind?: EstateKind
}

/** One thing a jar pays for: a monthly amount, or a yearly cost (a trip) set aside by the month. Leave both empty for "the rest". */
export interface JarItem { key: string; label: string; amount?: number; yearly?: number; note?: string }
export type JarKey = 'need' | 'fun' | 'goal'
export const itemMonthly = (i: JarItem) => (i.yearly ? i.yearly / 12 : i.amount || 0)

// ---- her own estate plan, gifts to grandchildren, and the "just in case" file
// How an asset would pass when she dies: through her will (BC probate fee applies), to a named
// beneficiary (TFSA, RRIF, insurance, segregated fund), or to a joint owner (right of survivorship).
export type PassRoute = 'will' | 'beneficiary' | 'joint'
export type AssetKind = 'home' | 'rental' | 'cash' | 'registered'
export interface MyAsset { key: string; label: string; value: number; kind: AssetKind; route: PassRoute; note?: string }
export type DocStatus = 'todo' | 'doing' | 'done'
export interface Grandchild {
  key: string; name: string
  born?: number               // birth year
  where: 'ca' | 'abroad'      // lives in Canada (RESP, TFSA) or abroad (cash gifts)
  gift: number                // planned gift a year, today's dollars
  until?: number              // last year of the yearly gift (blank: as long as the plan runs)
  resp_in?: number            // RESP money put in so far
}
export interface InfoItem { key: string; what: string; where: string; contact?: string }

export interface MomPlan {
  name?: string               // how the page greets her, for example 媽媽
  helper?: string             // who to call about money, for example a son's name
  income: Line[]              // money in each month
  needs: Line[]               // living costs each month
  yearly: Line[]              // costs paid once a year (property tax, insurance, licences)
  fun: number                 // guilt-free money each month
  savings: Pot[]
  safety_months: number       // months of living costs to keep in the bank
  goals: Goal[]
  estate: EstateItem[]
  ret: number                 // expected return on savings, % a year
  infl: number                // inflation, % a year
  estate_arrives?: string     // YYYY-MM when her estate cash is expected
  same_children?: boolean     // all the children are hers too (BC preferential share $300,000, otherwise $150,000)
  horizon?: number            // plan to this age
  leave?: number              // cash left at the horizon, today's dollars (0: spend it all; property goes to the children)
  split?: { need: number; fun: number; goal: number }   // how the free budget is shared, percent
  jars?: Partial<Record<JarKey, JarItem[]>>               // what each jar pays for
  reserve?: number            // care reserve never spent (today's dollars), kept on top of `leave`
  mine?: MyAsset[]            // what she owns now and how each would pass on
  docs?: Partial<Record<string, DocStatus>>               // will, power of attorney and so on
  kids?: Grandchild[]         // grandchildren and gifts while living
  info?: InfoItem[]           // where things are kept: no account numbers or passwords
}

/** BC probate fee: nothing on the first $25,000, $6 per $1,000 (or part) to $50,000, then $14 per $1,000 (or part). */
export function probateFee(v: number): number {
  if (v <= 25000) return 0
  const mid = Math.ceil((Math.min(v, 50000) - 25000) / 1000) * 6
  const top = v > 50000 ? Math.ceil((v - 50000) / 1000) * 14 : 0
  return mid + top
}

export const DOCS: { k: string; label: string; why: string }[] = [
  { k: 'will', label: '遺囑', why: '決定誰得到甚麼，例如留給孫女；指定遺囑執行人。手續快得多，律師費也少得多。' },
  { k: 'epa', label: '持久授權書 (Enduring Power of Attorney)', why: '萬一身體不適，指定信任的人代為處理銀行和物業。要趁身體好、頭腦清楚時辦理。' },
  { k: 'rep', label: '代表協議 (Representation Agreement)', why: '萬一不能自己決定，指定信任的人代為作醫療和護理決定。' },
  { k: 'benef', label: 'TFSA、RRIF 和保險都寫上受益人', why: '有受益人的戶口直接給受益人，不經遺產認證，不用付認證費。' },
  { k: 'tfsa', label: '用足 TFSA 額度', why: '利息免稅，可指定繼承人或受益人。從未供款的話，額度超過 $100,000。' },
  { k: 'list', label: '「萬一」資料清單，告訴家人放在哪裏', why: '爸爸的事讓我們知道，找文件很辛苦。見下面清單。' },
]

/** Her assets with a first guess, from the estate items and savings, when none are saved yet. */
export function defaultMine(p: MomPlan, estateCash: number): MyAsset[] {
  const out: MyAsset[] = p.estate.filter((e) => e.kind !== 'cash' && (e.route ?? 'estate') === 'joint').map((e, i) => ({
    key: `p_${e.key}`, label: e.label, value: e.value ?? 0, kind: i === 0 ? 'home' : 'rental', route: 'will',
  }))
  if (estateCash > 0) out.push({ key: 'gic', label: '爸爸遺產給媽媽的現金 (GIC)', value: Math.round(estateCash), kind: 'cash', route: 'will' })
  const own = p.savings.reduce((s, x) => s + (Number(x.amount) || 0), 0)
  out.push({ key: 'own', label: '媽媽自己的戶口', value: own, kind: 'cash', route: 'will' })
  return out
}

/** RESP government grant (CESG): 20% of the first $2,500 a year, at most $7,200 for each child, until the year they turn 17. */
export function respGrant(k: Grandchild, year: number) {
  const age = k.born ? year - k.born : null
  const had = Math.min(7200, (k.resp_in ?? 0) * 0.2)
  const open = k.where === 'ca' && age !== null && age <= 17
  return { age, had, left: 7200 - had, open, yearMax: open ? Math.min(500, 7200 - had) : 0 }
}

export const EMPTY_PLAN: MomPlan = {
  name: '媽媽', helper: '', income: [], needs: [], yearly: [], fun: 0, savings: [],
  safety_months: 12, goals: [], estate: [], ret: 4, infl: 2.5,
  estate_arrives: '2027-12', same_children: true, horizon: 120, leave: 0,
  split: { need: 50, fun: 40, goal: 10 },
}

export async function loadMomPlan(): Promise<MomPlan> {
  const { data, error } = await supabase.from('mom_plan').select('data').maybeSingle()
  if (error) throw error
  return { ...EMPTY_PLAN, ...((data?.data as Partial<MomPlan>) ?? {}) }
}

export async function saveMomPlan(userId: string, plan: MomPlan): Promise<void> {
  const { error } = await supabase.from('mom_plan').upsert({ user_id: userId, data: plan, updated_at: new Date().toISOString() })
  if (error) throw error
}

export const newKey = () => Math.random().toString(36).slice(2, 9)
const sum = (xs: { amount: number }[]) => xs.reduce((s, x) => s + (Number(x.amount) || 0), 0)

/** Months from this month to a YYYY-MM target, at least 1. */
export function monthsUntil(by: string, today: Date = new Date()): number {
  const [y, m] = by.split('-').map(Number)
  if (!y || !m) return 12
  return Math.max(1, (y - today.getFullYear()) * 12 + (m - 1 - today.getMonth()))
}

export function ageOn(born: string | undefined, today: Date = new Date()): number | null {
  if (!born) return null
  const [by, bm, bd] = born.split('-').map(Number)
  const m = today.getMonth() + 1, d = today.getDate()
  return today.getFullYear() - by - (m < bm || (m === bm && d < bd) ? 1 : 0)
}


export interface YearPoint { age: number; year: number; cash: number; property: number; total: number }

export interface Flow {
  monthIn: number            // rent and other income each month
  fixed: number              // property costs each month (strata, plus tax and insurance spread by month)
  budget: number             // the most she can spend each month, today's dollars, so cash ends at `leave`
  draw: number               // budget minus income: what comes out of savings each month
  free: number               // budget minus fixed costs: hers to use
  need: number; fun: number; goal: number   // the free budget, split
  cautious: number           // the budget if returns are 1% a year lower
  savings: number
  estateTotal: number        // what goes through the estate
  estateToHer: number        // her share of it, by BC law
  estateCash: number         // cash she receives from the estate
  propertyToHer: number      // property she owns, kept for the children
  bridge: number             // most cash short before the estate arrives (family covers it), 0 if none
  horizon: number
  gifts: number              // gifts to grandchildren this year
  age: number | null
  series: YearPoint[]
  filled: boolean
}

// Real return: what savings grow by after rising prices, so every figure stays in today's dollars.
export const realRate = (p: MomPlan) => (1 + p.ret / 100) / (1 + p.infl / 100) - 1

/** BC intestacy, spouse and children: household furnishings, the preferential share, then half the rest. */
export function spouseShare(estate: number, sameChildren = true): number {
  const pref = sameChildren ? 300000 : 150000
  return estate <= pref ? estate : pref + (estate - pref) / 2
}

export function flow(p: MomPlan, born?: string, today: Date = new Date()): Flow {
  const monthIn = sum(p.income)
  const fixed = sum(p.needs) + sum(p.yearly) / 12
  const savings = sum(p.savings)
  const age = ageOn(born, today)
  const horizon = p.horizon || 120
  const leave = (p.leave ?? 0) + (p.reserve ?? 0)
  const giftIn = (y: number) => (p.kids ?? []).reduce((t, k) => t + (!k.until || y <= k.until ? Number(k.gift) || 0 : 0), 0)

  // Estate: joint items are hers in full; estate items are pooled and split by BC law.
  const val = (e: EstateItem) => e.value ?? 0
  const viaEstate = p.estate.filter((e) => (e.route ?? 'estate') === 'estate')
  const estateTotal = viaEstate.reduce((s, e) => s + val(e), 0)
  const estateToHer = spouseShare(estateTotal, p.same_children !== false)
  const ratio = estateTotal ? estateToHer / estateTotal : 0
  const share = (e: EstateItem) => ((e.route ?? 'estate') === 'joint' ? val(e) : val(e) * ratio)
  const estateCash = p.estate.filter((e) => e.kind === 'cash').reduce((s, e) => s + share(e), 0)
  const propertyToHer = p.estate.filter((e) => e.kind !== 'cash').reduce((s, e) => s + share(e), 0)
  const arrives = Number((p.estate_arrives || '').slice(0, 4)) || today.getFullYear() + 1

  // Year by year in today's dollars: cash grows at the real return, the year's spending beyond income
  // comes out, and estate cash arrives in its year. The cash left after the last year is linear in the
  // monthly spending, so the spending that leaves exactly `leave` is found directly.
  const run = (spend: number, r: number) => {
    const pts: YearPoint[] = []
    let b = savings, short = 0
    if (age === null) return { pts, end: b, short }
    for (let a = age, y = today.getFullYear(); a <= horizon; a++, y++) {
      if (y <= arrives) short = Math.max(short, -b)   // cash short while waiting for the estate
      if (y === arrives) b += estateCash
      pts.push({ age: a, year: y, cash: b, property: propertyToHer, total: b + propertyToHer })
      b = b * (1 + r) + (monthIn - spend) * 12 - giftIn(y)
    }
    return { pts, end: b, short }
  }
  const solve = (r: number) => {
    const at0 = run(0, r).end, at1 = run(1, r).end
    const perDollar = at0 - at1
    return perDollar > 0 ? Math.max(0, (at0 - leave) / perDollar) : monthIn
  }
  const r = realRate(p)
  const budget = age === null ? monthIn : solve(r)
  const cautious = age === null ? monthIn : solve((1 + (p.ret - 1) / 100) / (1 + p.infl / 100) - 1)
  const { pts, short: bridge } = run(budget, r)
  const series = pts.map((d) => ({ ...d, cash: Math.max(0, d.cash), total: Math.max(0, d.cash) + d.property }))

  const free = Math.max(0, budget - fixed)
  const sp = p.split ?? { need: 50, fun: 40, goal: 10 }
  const tot = sp.need + sp.fun + sp.goal || 1
  return {
    monthIn, fixed, budget, draw: budget - monthIn, free,
    need: (free * sp.need) / tot, fun: (free * sp.fun) / tot, goal: (free * sp.goal) / tot,
    cautious, savings, estateTotal, estateToHer, estateCash, propertyToHer, bridge,
    horizon, gifts: giftIn(today.getFullYear()), age, series,
    filled: monthIn > 0 || savings > 0 || estateCash > 0,
  }
}

export const money = (n: number) =>
  (n < 0 ? '-' : '') + '$' + Math.round(Math.abs(n)).toLocaleString('en-CA')

/** What $100 today buys after some years of rising prices. */
export const buyingPower = (infl: number, years: number) => 100 / Math.pow(1 + infl / 100, years)
