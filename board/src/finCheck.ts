// Retire check (preview): the "Retire Tomorrow" test from the calculator, built on the board's own records.
// If both of you stopped work today, is the money counted in the Retirement tab enough to pay for the
// spending, after tax, once rent, Airbnb and government pensions are taken off? Everything is in today's dollars.
import { addMonth, monthly, monthsBack, saveFinSettings } from './finance'
import type { Finance, FinSettings, Fx } from './finance'
import { categoryOf } from './finAnalytics'
import { HOUSING_PAYMENT, pastSpending, plan, realRate } from './finPlan'
import type { Person, PlanSettings } from './finPlan'

export interface PensionInput { cpp: number; cppAge: number; oas: number; oasAge: number }
export interface CheckSettings {
  tax?: number                              // average tax rate in retirement, %
  until?: number                            // plan until the younger of you reaches this age
  pensions?: Record<string, PensionInput>   // by household person key, yearly amounts in today's dollars
  rm_age?: number                           // home as a safety net: age of the younger of you when a reverse mortgage starts
  rm_share?: number                         // share of the home's value borrowed, %
  rm_rate?: number                          // reverse mortgage interest rate a year, %
}
export const DEFAULT_RM = { age: 65, share: 20, rate: 7 }
// Rough starting values for a couple who spent many working years in Hong Kong: CPP below the average,
// and OAS reduced for fewer than 40 years in Canada after age 18. Change them once Service Canada statements are in.
export const DEFAULT_PENSION: PensionInput = { cpp: 8000, cppAge: 65, oas: 6000, oasAge: 65 }
export const DEFAULT_TAX = 15
export const DEFAULT_UNTIL = 95

const ageOn = (born: string, today: string) => {
  const [by, bm, bd] = born.split('-').map(Number)
  const [ty, tm, td] = today.split('-').map(Number)
  return ty - by - (tm < bm || (tm === bm && td < bd) ? 1 : 0)
}
const dateAtAge = (born: string, age: number) => `${Number(born.slice(0, 4)) + age}${born.slice(4)}`

export const checkSettings = (f: Finance): CheckSettings => (f.settings as FinSettings & { retire_check?: CheckSettings }).retire_check ?? {}
export async function saveCheck(userId: string, f: Finance, patch: CheckSettings): Promise<void> {
  await saveFinSettings(userId, f.settings, { retire_check: { ...checkSettings(f), ...patch } } as Partial<FinSettings>)
}

export function retireCheck(f: Finance, fx: Fx, people: Person[], today: string, cs: CheckSettings) {
  // Same spending, other income and money counted as the Retirement tab (its saved values, or the 5-year averages).
  const saved = ((f.settings as FinSettings & { retirement?: PlanSettings }).retirement ?? {})
  const w5 = pastSpending(f, fx, today, false).windows.find((w) => w.years === 5)
  const eff: PlanSettings = { ...saved, monthly: saved.monthly ?? (w5?.recorded ? w5.avg : undefined), income: saved.income ?? (w5?.recorded ? w5.incomeOther : undefined) }
  const p = plan({ ...f, settings: { ...f.settings, retirement: eff } as FinSettings }, fx, people, today)
  const mid = p.scenarios.find((s) => s.key === 'middle') ?? p.scenarios[0]
  const r = mid ? realRate(mid) : 0.02
  const tax = (cs.tax ?? DEFAULT_TAX) / 100
  const until = cs.until ?? DEFAULT_UNTIL
  const years = Math.max(0, until - p.startAge)

  const spendYear = p.monthly * 12
  const needYear = tax < 1 ? spendYear / (1 - tax) : spendYear
  const otherYear = p.income * 12

  // Government pensions for each of you, starting at the chosen ages.
  const pens = p.ages.map((a) => {
    const v = cs.pensions?.[a.key] ?? DEFAULT_PENSION
    return { ...a, ...v, cppIn: v.cppAge - a.age, oasIn: v.oasAge - a.age }
  })
  const incomeIn = (i: number) => otherYear + pens.reduce((t, x) => t + (i >= x.cppIn ? x.cpp : 0) + (i >= x.oasIn ? x.oas : 0), 0)
  const fullIncome = otherYear + pens.reduce((t, x) => t + x.cpp + x.oas, 0)

  // Your number: what the money must hold today to pay each year's gap (start of year) until the age chosen, plus anything to leave.
  let required = 0, bridge = 0
  for (let i = 0; i < years; i++) {
    const gap = Math.max(0, needYear - incomeIn(i))
    const later = Math.max(0, needYear - fullIncome)
    required += gap / Math.pow(1 + r, i)
    bridge += (gap - later) / Math.pow(1 + r, i)
  }
  required += p.leave / Math.pow(1 + r, years)
  const have = p.pot.total
  const surplus = have - required

  // How long the money alone would last if every other income stopped (rent, Airbnb and pensions).
  const k = needYear > 0 ? (have * r) / (needYear * (1 + r)) : Infinity
  const aloneYears = needYear <= 0 || k >= 1 ? Infinity : Math.abs(r) < 1e-9 ? have / needYear : -Math.log(1 - k) / Math.log(1 + r)

  return {
    plan: p, mid, r, tax, until, years, spendYear, needYear, otherYear, fullIncome,
    pens, required, bridge, have, surplus, pass: surplus >= 0,
    incomeNow: incomeIn(0),
    coverNow: needYear > 0 ? incomeIn(0) / needYear : 1,
    coverLater: needYear > 0 ? fullIncome / needYear : 1,
    aloneYears,
    spendingSource: saved.monthly !== undefined ? 'your saved retirement plan' : 'the last 5 years average, mortgage and rent left out',
    incomeSource: saved.income !== undefined ? 'your saved retirement plan' : 'the last 5 years average of rent, Airbnb and pensions',
  }
}

// Home as a safety net: a reverse mortgage on the home you live in (from age 55 in Canada), kept out of the main test.
// The amount is borrowed once at the chosen age; the debt grows with interest and is repaid when the home is sold.
// Today's dollars: the home keeps pace with inflation, so the debt grows at the interest rate after inflation.
export function homeNet(c: ReturnType<typeof retireCheck>, cs: CheckSettings) {
  const home = c.plan.pot.home
  const age = cs.rm_age ?? DEFAULT_RM.age
  const share = (cs.rm_share ?? DEFAULT_RM.share) / 100
  const rate = (cs.rm_rate ?? DEFAULT_RM.rate) / 100
  const infl = (c.mid?.infl ?? 2.5) / 100
  const wait = Math.max(0, age - c.plan.startAge)                    // years until it starts
  const loan = home * share                                         // borrowed, today's dollars
  const pv = loan / Math.pow(1 + c.r, wait)                          // its worth today, so it can be added to the money
  const have = c.have + pv
  const surplus = have - c.required
  const k = c.needYear > 0 ? (have * c.r) / (c.needYear * (1 + c.r)) : Infinity
  const aloneYears = c.needYear <= 0 || k >= 1 ? Infinity : Math.abs(c.r) < 1e-9 ? have / c.needYear : -Math.log(1 - k) / Math.log(1 + c.r)
  const realDebt = (1 + rate) / (1 + infl) - 1
  const debtAt = (a: number) => (a < age ? 0 : loan * Math.pow(1 + realDebt, a - age))
  const until = c.until
  const debtEnd = debtAt(until)
  return {
    home, age, share, rate, wait, loan, pv, have, surplus, pass: surplus >= 0, aloneYears, tooYoung: age < 55,
    debtEnd, leftEnd: Math.max(0, home - debtEnd), until,
    // Lenders lend more at older ages; a rough guide to the share available.
    guide: age < 60 ? '20 to 30%' : age < 70 ? '25 to 45%' : '35 to 55%',
  }
}

// Spending against the plan: each of the last 12 months, and each category's last-12-month average against its 5-year average.
export function spendVsPlan(f: Finance, fx: Fx, today: string, planMonthly: number) {
  const last = addMonth(today.slice(0, 7), -1)
  const m12 = monthsBack(last, 12), m60 = monthsBack(last, 60)
  const exp = monthly(f, fx, 'expense', m60)
  const spendOf = (m: string) => [...(exp.get(m) ?? [])].reduce((t, [l, v]) => t + (HOUSING_PAYMENT.test(l) ? 0 : v), 0)
  const has = (m: string) => [...(exp.get(m) ?? [])].some(([l]) => !HOUSING_PAYMENT.test(l))
  const months = m12.map((m) => ({ m, spend: spendOf(m), recorded: has(m) }))
  const rec12 = m12.filter(has), rec60 = m60.filter(has)
  const byCat = (ms: string[]) => {
    const out = new Map<string, number>()
    for (const m of ms) for (const [l, v] of exp.get(m) ?? []) if (!HOUSING_PAYMENT.test(l)) out.set(categoryOf(l), (out.get(categoryOf(l)) ?? 0) + v)
    return out
  }
  const c12 = byCat(rec12), c60 = byCat(rec60)
  const cats = [...new Set([...c12.keys(), ...c60.keys()])].map((c) => ({
    cat: c,
    recent: rec12.length ? (c12.get(c) ?? 0) / rec12.length : 0,
    usual: rec60.length ? (c60.get(c) ?? 0) / rec60.length : 0,
  })).sort((a, b) => b.recent - a.recent)
  const avg12 = rec12.length ? rec12.reduce((t, m) => t + spendOf(m), 0) / rec12.length : 0
  return { months, cats, avg12, recorded: rec12.length, planMonthly, overMonths: months.filter((x) => x.recorded && x.spend > planMonthly).length }
}

// Dates when income or rules change, for each of you, with a reminder a year ahead.
export interface Milestone { date: string; who: string; what: string; decide: string; past: boolean; soon: boolean }
export function milestones(pens: { name: string; born: string; cppAge: number; oasAge: number }[], today: string): Milestone[] {
  const out: Milestone[] = []
  const add = (who: string, born: string, age: number, what: string) => {
    const date = dateAtAge(born, age)
    const decide = dateAtAge(born, age - 1)
    out.push({ date, who, what, decide, past: date < today, soon: decide <= today && date >= today })
  }
  for (const x of pens) {
    add(x.name, x.born, 60, 'Earliest age to start CPP (reduced 0.6% for each month before 65)')
    add(x.name, x.born, x.cppAge, `CPP starts in this plan (age ${x.cppAge})`)
    add(x.name, x.born, x.oasAge, `OAS starts in this plan (age ${x.oasAge}); apply about 6 months before`)
    add(x.name, x.born, 70, 'Latest age to start CPP and OAS (CPP up 42%, OAS up 36% from waiting to 70)')
    add(x.name, x.born, 71, 'RRSP must become a RRIF or annuity by the end of this year')
  }
  return out.filter((m, i, a) => a.findIndex((n) => n.date === m.date && n.who === m.who && n.what === m.what) === i).sort((a, b) => a.date.localeCompare(b.date))
}
export { ageOn }
