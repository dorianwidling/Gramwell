import { useLiveQuery } from 'dexie-react-hooks'
import { db, getKV, save, setKV } from './db'
import { getSupabase, syncNow } from './sync'
import { forGrams, shiftDate, todayISO } from './nutrition'
import type { EnergyDay, WeighIn } from './types'

export const KCAL_PER_KG = 7700

export interface DayPoint {
  date: string
  intake: number | null // null = nothing logged that day
  burned: number | null
  source?: EnergyDay['source']
  weight: number | null
}

/** Everything the Trends screen needs, for the last `days` days (today included). */
export function useTrendData(days: number): DayPoint[] | undefined {
  return useLiveQuery(async () => {
    const end = todayISO()
    const start = shiftDate(end, -(days - 1))
    const [logs, energy, weights] = await Promise.all([
      db.logs.where('date').between(start, end, true, true).filter((l) => !l.deleted).toArray(),
      db.energy.where('date').between(start, end, true, true).filter((e) => !e.deleted).toArray(),
      db.weights.where('date').between(start, end, true, true).filter((w) => !w.deleted).toArray(),
    ])
    const intake = new Map<string, number>()
    for (const l of logs) intake.set(l.date, (intake.get(l.date) ?? 0) + forGrams(l.per100, l.grams).kcal)
    const burned = new Map<string, EnergyDay>()
    for (const e of energy) {
      const cur = burned.get(e.date)
      // A wearable reading beats a manual entry for the same day.
      if (!cur || (cur.source === 'manual' && e.source !== 'manual')) burned.set(e.date, e)
    }
    const weight = new Map<string, number>()
    for (const w of weights.sort((a, b) => a.updatedAt - b.updatedAt)) weight.set(w.date, w.kg)
    const out: DayPoint[] = []
    for (let d = start; d <= end; d = shiftDate(d, 1)) {
      const b = burned.get(d)
      out.push({
        date: d,
        intake: intake.has(d) ? Math.round(intake.get(d)!) : null,
        burned: b && b.kcal > 0 ? Math.round(b.kcal) : null,
        source: b?.source,
        weight: weight.get(d) ?? null,
      })
    }
    return out
  }, [days])
}

export function useLatestWeight(): WeighIn | undefined {
  return useLiveQuery(async () => {
    const all = await db.weights.orderBy('date').reverse().filter((w) => !w.deleted).limit(1).toArray()
    return all[0]
  }, [])
}

export async function saveWeighIn(date: string, kg: number) {
  // One weigh-in per day: re-entering replaces it.
  await save('weights', { id: `w-${date}`, date, kg: Math.round(kg * 100) / 100, updatedAt: 0 })
}

export async function saveManualBurn(date: string, kcal: number) {
  await save('energy', { id: `manual-${date}`, date, kcal: Math.round(kcal), source: 'manual', updatedAt: 0 })
}

export async function getManualBurn(date: string): Promise<number | undefined> {
  const e = await db.energy.get(`manual-${date}`)
  return e && !e.deleted ? e.kcal : undefined
}

export type WeightUnit = 'kg' | 'lb'
export const LB_PER_KG = 2.20462
export const getWeightUnit = async () => (await getKV<WeightUnit>('weightUnit')) ?? 'kg'
export const setWeightUnit = (u: WeightUnit) => setKV('weightUnit', u)

/* ---------- Oura ---------- */
export interface WearableStatus {
  provider: string
  connected_at: string
  last_synced_at: string | null
}

async function signedIn() {
  const sb = await getSupabase()
  if (!sb) throw new Error('Sync is not set up.')
  const { data } = await sb.auth.getSession()
  if (!data.session) throw new Error('Sign in (Settings) to connect a wearable.')
  return sb
}

async function call<T>(path: string, body?: unknown): Promise<T> {
  const sb = await signedIn()
  const { data, error } = await sb.functions.invoke(path, { method: 'POST', body: body ?? {} })
  if (error) {
    // supabase-js hides the server message inside the response; dig it out.
    const ctx = (error as { context?: Response }).context
    const msg = ctx && typeof ctx.json === 'function' ? ((await ctx.json().catch(() => null)) as { error?: string } | null)?.error : null
    throw new Error(msg || error.message)
  }
  return data as T
}

export async function wearableStatus(): Promise<WearableStatus[]> {
  const sb = await getSupabase()
  if (!sb) return []
  const { data: s } = await sb.auth.getSession()
  if (!s.session) return []
  const { data, error } = await sb.rpc('wearable_status')
  if (error) throw error
  return (data ?? []) as WearableStatus[]
}

export async function connectOura() {
  const { url } = await call<{ url: string }>('oura/start')
  window.location.href = url
}

let lastAutoSync = 0
export async function syncOura(days = 30, auto = false): Promise<number> {
  if (auto && Date.now() - lastAutoSync < 15 * 60_000) return 0
  lastAutoSync = Date.now()
  const { synced } = await call<{ synced: number }>('oura/sync', { days })
  await syncNow() // pull the new rows down into this device
  return synced
}

export async function disconnectOura() {
  await call('oura/disconnect')
}
