// Morning Board health intake: receives Android Health Connect data from the "HC Webhook" phone app
// (https://github.com/mcnaveen/health-connect-webhook) and keeps it in the owner's private tables.
//
//   POST  (JSON body from HC Webhook)   header X-Webhook-Token: <secret>  (or Authorization: Bearer <secret>)
//
// Each delivery is kept as it arrived (health_raw), each record is kept once (health_records), and the
// days it touches are worked out again (health_daily). The secret is a function secret (HEALTH_INGEST_TOKEN),
// never in this code; the owner is the single account in board_settings.
import { createClient } from 'npm:@supabase/supabase-js@2'

const TZ = 'America/Vancouver'
const MAX_BYTES = 8 * 1024 * 1024
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

type Rec = Record<string, unknown>
interface Row { key: string; type: string; start_at: string | null; end_at: string | null; origin: string; value: Rec }

const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : typeof x === 'string' && x.trim() !== '' && Number.isFinite(Number(x)) ? Number(x) : null)
const iso = (x: unknown): string | null => { if (typeof x !== 'string' || !x) return null; const d = new Date(x); return Number.isNaN(d.getTime()) ? null : d.toISOString() }
const dayOf = (t: string) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t))
const addDays = (d: string, n: number) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10) }

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false
  let r = 0
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return r === 0
}

const originOf = (r: Rec) => {
  const m = (r.metadata ?? r) as Rec
  const o = (m.data_origin ?? m.dataOrigin ?? r.data_origin) as unknown
  return typeof o === 'string' ? o : (o && typeof o === 'object' && typeof (o as Rec).package_name === 'string' ? String((o as Rec).package_name) : '')
}
const idOf = (r: Rec) => {
  const m = (r.metadata ?? r) as Rec
  return typeof m.id === 'string' && m.id ? m.id : null
}

// Flatten one delivery into records. Every array at the top level is a record type.
function records(payload: Rec): Row[] {
  const out: Row[] = []
  for (const [type, list] of Object.entries(payload)) {
    if (!Array.isArray(list) || type === 'deleted') continue
    for (const item of list) {
      if (!item || typeof item !== 'object') continue
      const r = item as Rec
      let start = iso(r.start_time ?? r.startTime ?? r.time)
      const end = iso(r.end_time ?? r.endTime ?? r.session_end_time ?? r.time)
      if (type === 'sleep' && !start) {
        const stages = Array.isArray(r.stages) ? (r.stages as Rec[]) : []
        start = iso(stages[0]?.start_time) ?? (end && num(r.duration_seconds) ? new Date(new Date(end).getTime() - num(r.duration_seconds)! * 1000).toISOString() : null)
      }
      const id = idOf(r)
      const key = id ? `${type}:${id}` : `${type}:${start ?? ''}:${end ?? ''}:${originOf(r)}`
      out.push({ key, type, start_at: start, end_at: end, origin: originOf(r), value: r })
    }
  }
  return out
}

// Health Connect sleep stage types: 1 awake, 2 sleeping, 3 out of bed, 4 light, 5 deep, 6 REM, 7 awake in bed.
function stageKind(s: unknown): 'deep' | 'rem' | 'light' | 'awake' | null {
  const t = String(s ?? '').toUpperCase()
  if (t === '5' || t.includes('DEEP')) return 'deep'
  if (t === '6' || t.includes('REM')) return 'rem'
  if (t === '4' || t.includes('LIGHT') || t === '2' || t === 'SLEEPING') return 'light'
  if (t === '1' || t === '3' || t === '7' || t.includes('AWAKE') || t.includes('OUT_OF_BED')) return 'awake'
  return null
}

// Sum a counted type for one day; when several apps recorded it, use the app with the largest total (no double counting).
function perOrigin(rows: Row[], field: string): number | null {
  const by = new Map<string, number>()
  for (const r of rows) { const v = num(r.value[field]); if (v !== null) by.set(r.origin, (by.get(r.origin) ?? 0) + v) }
  return by.size ? Math.max(...by.values()) : null
}
const avg = (xs: (number | null)[]) => { const v = xs.filter((x): x is number => x !== null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null }
const latest = (rows: Row[], field: string) => { const s = [...rows].sort((a, b) => (b.start_at ?? '').localeCompare(a.start_at ?? '')); for (const r of s) { const v = num(r.value[field]); if (v !== null) return v } return null }
const round = (x: number | null, d = 0) => (x === null ? null : Math.round(x * 10 ** d) / 10 ** d)

function dayRow(day: string, all: Row[]) {
  const on = (type: string) => all.filter((r) => r.type === type && r.start_at && dayOf(r.start_at) === day)
  const sleeps = all.filter((r) => r.type === 'sleep' && r.end_at && dayOf(r.end_at) === day)
  const main = sleeps.sort((a, b) => (num(b.value.duration_seconds) ?? 0) - (num(a.value.duration_seconds) ?? 0))[0]
  const stageMin = { deep: 0, rem: 0, light: 0, awake: 0 }
  let staged = false
  if (main) for (const st of (Array.isArray(main.value.stages) ? main.value.stages : []) as Rec[]) {
    const k = stageKind(st.stage); const sec = num(st.duration_seconds)
    if (k && sec !== null) { stageMin[k] += sec / 60; staged = true }
  }
  const hr = on('heart_rate')
  const ex = on('exercise')
  const workouts = ex.map((r) => ({ type: String(r.value.type ?? 'exercise'), start: r.start_at, end: r.end_at, minutes: Math.round((num(r.value.duration_seconds) ?? 0) / 60), title: r.value.title ?? null, distance_m: num(r.value.distance_meters), avg_hr: num(r.value.avg_heart_rate_bpm) }))
  const known = new Set(['steps', 'sleep', 'heart_rate', 'resting_heart_rate', 'exercise', 'weight', 'oxygen_saturation', 'distance', 'active_calories', 'total_calories', 'body_fat'])
  const extra: Record<string, number> = {}
  for (const r of all.filter((x) => !known.has(x.type) && x.start_at && dayOf(x.start_at) === day)) {
    for (const [k, v] of Object.entries(r.value)) {
      const n = num(v)
      if (n !== null && !/(_time|time|seconds|id)$/i.test(k)) { const key = `${r.type}.${k}`; extra[key] = extra[key] === undefined ? n : (extra[key] + n) / 2 }
    }
  }
  const spo2 = on('oxygen_saturation')
  const sleepMin = main ? Math.round((num(main.value.duration_seconds) ?? 0) / 60) : null
  return {
    day,
    steps: round(perOrigin(on('steps'), 'count')),
    distance_m: round(perOrigin(on('distance'), 'meters')),
    active_kcal: round(perOrigin(on('active_calories'), 'calories')),
    total_kcal: round(perOrigin(on('total_calories'), 'calories')),
    active_min: ex.length ? workouts.reduce((s, w) => s + w.minutes, 0) : null,
    sleep_start: main?.start_at ?? null,
    sleep_end: main?.end_at ?? null,
    sleep_min: sleepMin,
    deep_min: staged ? Math.round(stageMin.deep) : null,
    rem_min: staged ? Math.round(stageMin.rem) : null,
    light_min: staged ? Math.round(stageMin.light) : null,
    awake_min: staged ? Math.round(stageMin.awake) : null,
    resting_hr: latest(on('resting_heart_rate'), 'bpm'),
    avg_hr: round(avg(hr.map((r) => num(r.value.avg ?? r.value.bpm))), 1),
    min_hr: hr.length ? Math.min(...hr.map((r) => num(r.value.min ?? r.value.bpm) ?? Infinity)) : null,
    max_hr: hr.length ? Math.max(...hr.map((r) => num(r.value.max ?? r.value.bpm) ?? -Infinity)) : null,
    spo2: round(avg(spo2.map((r) => num(r.value.avg ?? r.value.percentage))), 1),
    weight_kg: round(latest(on('weight'), 'kilograms'), 1),
    body_fat: round(latest(on('body_fat'), 'percentage'), 1),
    workouts,
    extra,
  }
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)
  const secret = Deno.env.get('HEALTH_INGEST_TOKEN') ?? ''
  if (secret.length < 24) return json({ error: 'Not set up' }, 503)
  const given = req.headers.get('x-webhook-token') ?? (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
  if (!safeEqual(given, secret)) return json({ error: 'Not allowed' }, 401)
  const text = await req.text()
  if (text.length > MAX_BYTES) return json({ error: 'Too large' }, 413)
  let payload: Rec
  try { payload = JSON.parse(text) } catch { return json({ error: 'Not JSON' }, 400) }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return json({ error: 'Not a JSON object' }, 400)

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  // The board has a single owner: the one account with board settings.
  const owner = await db.from('board_settings').select('user_id').limit(2)
  if (owner.error || owner.data?.length !== 1) return json({ error: 'Owner not found' }, 503)
  const userId = owner.data[0].user_id as string
  const source = new URL(req.url).searchParams.get('source') === 'sheet' ? 'sheet' : 'webhook'
  const raw = await db.from('health_raw').insert({ user_id: userId, source, payload })
  if (raw.error) return json({ error: 'Could not save' }, 500)

  const rows = records(payload)
  for (let i = 0; i < rows.length; i += 500) {
    const chunk = rows.slice(i, i + 500).map((r) => ({ ...r, user_id: userId }))
    const up = await db.from('health_records').upsert(chunk, { onConflict: 'user_id,key' })
    if (up.error) return json({ error: 'Could not save records', saved_raw: true }, 500)
  }

  // Work out every day these records touch again, from all records around those days.
  const days = [...new Set(rows.flatMap((r) => [r.start_at, r.end_at]).filter((t): t is string => !!t).map(dayOf))].sort()
  if (days.length) {
    const from = new Date(`${addDays(days[0], -2)}T00:00:00Z`).toISOString()
    const to = new Date(`${addDays(days[days.length - 1], 2)}T00:00:00Z`).toISOString()
    const near: Row[] = []
    for (let off = 0; ; off += 1000) {
      const { data, error } = await db.from('health_records').select('key, type, start_at, end_at, origin, value')
        .eq('user_id', userId).gte('start_at', from).lt('start_at', to).order('start_at').range(off, off + 999)
      if (error) return json({ error: 'Could not read records', saved_raw: true }, 500)
      near.push(...(data as Row[]))
      if (!data || data.length < 1000) break
    }
    const daily = days.map((d) => ({ user_id: userId, source, updated_at: new Date().toISOString(), ...dayRow(d, near) }))
    const up = await db.from('health_daily').upsert(daily, { onConflict: 'user_id,day' })
    if (up.error) return json({ error: 'Could not save days', saved_raw: true }, 500)
  }
  return json({ ok: true, records: rows.length, days })
})
