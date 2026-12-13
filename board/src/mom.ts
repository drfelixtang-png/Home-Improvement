// Mom page: a calm money plan for a parent, in Traditional Chinese.
// Every figure lives in the private database (table mom_plan, owner only); nothing personal is in this file.
import { supabase } from '../../src/lib/supabase'

export interface Line { key: string; label: string; amount: number; note?: string }
export type PotKind = 'cash' | 'gic' | 'invest'
export interface Pot { key: string; label: string; kind: PotKind; amount: number; rate?: number; matures?: string; note?: string }
export interface Goal { key: string; label: string; cost: number; saved: number; by: string; note?: string }
export type EstateStatus = 'pending' | 'received' | 'unknown'
// joint: held in joint tenancy, passes straight to her outside the estate.
// estate: goes through the estate and is split by BC law (no will).
export type EstateRoute = 'joint' | 'estate'
export type EstateKind = 'property' | 'cash'
export interface EstateItem {
  key: string; label: string; value: number | null; status: EstateStatus; note?: string
  route?: EstateRoute; kind?: EstateKind
}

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
}

export const EMPTY_PLAN: MomPlan = {
  name: '媽媽', helper: '', income: [], needs: [], yearly: [], fun: 0, savings: [],
  safety_months: 12, goals: [], estate: [], ret: 4, infl: 2.5,
  estate_arrives: '2027-12', same_children: true, horizon: 120,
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

/** BC intestacy, spouse and children: household furnishings, the preferential share, then half the rest. */
export function spouseShare(estate: number, sameChildren = true): number {
  const pref = sameChildren ? 300000 : 150000
  return estate <= pref ? estate : pref + (estate - pref) / 2
}

export interface YearPoint { age: number; year: number; cash: number; property: number; total: number }

export interface Flow {
  monthIn: number
  needs: number              // monthly living costs plus yearly costs spread by month
  fun: number
  goals: number              // set aside each month for goals
  safe: number               // what is left for the safety jar (negative: taken from savings)
  savings: number
  cash: number               // cash and GIC, quick to reach
  safetyTarget: number
  safetyMonths: number       // months of living costs the cash covers
  estateTotal: number        // what goes through the estate
  estateToHer: number        // her share of it, by BC law
  estateCash: number         // cash she receives from the estate (her share of estate cash)
  propertyToHer: number      // property she owns now or will own
  lastsTo: number | null     // age the cash runs out for good; null means it lasts past the horizon
  bridge: number             // cash short before the estate arrives (family covers it for a while), 0 if none
  horizon: number
  age: number | null
  series: YearPoint[]
  filled: boolean
  costsFilled: boolean
}

// Real return: what savings grow by after rising prices, so every figure stays in today's dollars.
export const realRate = (p: MomPlan) => (1 + p.ret / 100) / (1 + p.infl / 100) - 1

export function flow(p: MomPlan, born?: string, today: Date = new Date()): Flow {
  const monthIn = sum(p.income)
  const needs = sum(p.needs) + sum(p.yearly) / 12
  const goals = p.goals.reduce((s, g) => s + Math.max(0, (g.cost || 0) - (g.saved || 0)) / monthsUntil(g.by, today), 0)
  const fun = Number(p.fun) || 0
  const safe = monthIn - needs - fun - goals
  const savings = sum(p.savings)
  const cash = sum(p.savings.filter((s) => s.kind !== 'invest'))
  const age = ageOn(born, today)
  const horizon = p.horizon || 120

  // Estate: joint items are hers in full; estate items are pooled and split by BC law.
  const val = (e: EstateItem) => e.value ?? 0
  const viaEstate = p.estate.filter((e) => (e.route ?? 'estate') === 'estate')
  const estateTotal = viaEstate.reduce((s, e) => s + val(e), 0)
  const estateToHer = spouseShare(estateTotal, p.same_children !== false)
  const ratio = estateTotal ? estateToHer / estateTotal : 0
  const share = (e: EstateItem) => ((e.route ?? 'estate') === 'joint' ? val(e) : val(e) * ratio)
  const estateCash = p.estate.filter((e) => e.kind === 'cash').reduce((s, e) => s + share(e), 0)
  const propertyToHer = p.estate.filter((e) => e.kind !== 'cash').reduce((s, e) => s + share(e), 0)

  // Year by year in today's dollars: savings grow at the real return, the yearly gap comes out,
  // estate cash arrives in its year. Goals are one-off, so their remaining cost is taken at the start.
  // Property is held at today's value (no real growth assumed).
  const series: YearPoint[] = []
  let lastsTo: number | null = null
  let bridge = 0
  if (age !== null) {
    const r = realRate(p)
    const yearlyGap = (needs + fun - monthIn) * 12
    const arrives = Number((p.estate_arrives || '').slice(0, 4)) || today.getFullYear() + 1
    let b = savings - p.goals.reduce((s, g) => s + Math.max(0, (g.cost || 0) - (g.saved || 0)), 0)
    for (let a = age, y = today.getFullYear(); a <= horizon; a++, y++) {
      if (y === arrives) b += estateCash
      // Short before the estate arrives is a gap to bridge, not running out.
      if (b < 0 && y < arrives) bridge = Math.max(bridge, -b)
      else if (b < 0 && lastsTo === null) lastsTo = a
      else if (b >= 0) lastsTo = null
      series.push({ age: a, year: y, cash: Math.max(0, b), property: propertyToHer, total: Math.max(0, b) + propertyToHer })
      b = b * (1 + r) - yearlyGap
    }
  }
  return {
    monthIn, needs, fun, goals, safe, savings, cash,
    safetyTarget: needs * p.safety_months,
    safetyMonths: needs > 0 ? cash / needs : 0,
    estateTotal, estateToHer, estateCash, propertyToHer,
    lastsTo, bridge, horizon, age, series,
    filled: monthIn > 0 || savings > 0 || estateCash > 0,
    costsFilled: needs > 0,
  }
}

export const money = (n: number) =>
  (n < 0 ? '-' : '') + '$' + Math.round(Math.abs(n)).toLocaleString('en-CA')

/** What $100 today buys after some years of rising prices. */
export const buyingPower = (infl: number, years: number) => 100 / Math.pow(1 + infl / 100, years)
