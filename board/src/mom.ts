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
  const leave = p.leave ?? 0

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
      b = b * (1 + r) + (monthIn - spend) * 12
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
    horizon, age, series,
    filled: monthIn > 0 || savings > 0 || estateCash > 0,
  }
}

export const money = (n: number) =>
  (n < 0 ? '-' : '') + '$' + Math.round(Math.abs(n)).toLocaleString('en-CA')

/** What $100 today buys after some years of rising prices. */
export const buyingPower = (infl: number, years: number) => 100 / Math.pow(1 + infl / 100, years)
