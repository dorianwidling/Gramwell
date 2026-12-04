import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { SUPABASE_ANON_KEY, SUPABASE_URL } from './config'
import { db, getKV, onLocalChange, setKV, SYNCED_TABLES, type SyncedTable } from './db'
import type { Synced } from './types'

let client: SupabaseClient | null | undefined

export function syncConfigured(): boolean {
  return !!(SUPABASE_URL && SUPABASE_ANON_KEY)
}

export async function getSupabase(): Promise<SupabaseClient | null> {
  if (client !== undefined) return client
  client = syncConfigured()
    ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } })
    : null
  return client
}

export type SyncState = { status: 'off' | 'signed-out' | 'syncing' | 'synced' | 'offline' | 'error'; message?: string; at?: number }
let state: SyncState = { status: syncConfigured() ? 'signed-out' : 'off' }
const listeners = new Set<(s: SyncState) => void>()
export function onSyncState(fn: (s: SyncState) => void) {
  listeners.add(fn)
  fn(state)
  return () => {
    listeners.delete(fn)
  }
}
function setState(s: SyncState) {
  state = s
  listeners.forEach((fn) => fn(s))
}

/** Foods and recipes are shared with your household; logs, presets and targets stay yours. */
export const SHARED_KINDS = ['foods', 'recipes'] as const
/** Personal touches on shared items that shouldn't leak to the rest of the household. */
const LOCAL_FIELDS = ['lastUsedAt', 'favorite'] as const

function stripLocal(r: Synced, shared: boolean): Synced {
  const { dirty: _d, ...data } = r as Synced & Record<string, unknown>
  void _d
  if (shared) for (const f of LOCAL_FIELDS) delete (data as Record<string, unknown>)[f]
  return data as Synced
}
function pickLocal(r: Synced): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const f of LOCAL_FIELDS) if ((r as unknown as Record<string, unknown>)[f] !== undefined) out[f] = (r as unknown as Record<string, unknown>)[f]
  return out
}

let currentHousehold: string | null | undefined = undefined
const householdListeners = new Set<(id: string | null) => void>()
export function onHouseholdChange(fn: (id: string | null) => void) {
  householdListeners.add(fn)
  return () => {
    householdListeners.delete(fn)
  }
}

export interface HouseholdInfo {
  household_id: string
  name: string
  invite_code: string
  member_emails: string[]
}

export async function getHousehold(): Promise<HouseholdInfo | null> {
  const sb = await getSupabase()
  if (!sb) return null
  const { data, error } = await sb.rpc('household_info')
  if (error) throw error
  return ((data as HouseholdInfo[]) ?? [])[0] ?? null
}
export async function createHousehold(name: string): Promise<void> {
  const sb = await getSupabase()
  const { error } = await sb!.rpc('create_household', { p_name: name })
  if (error) throw error
  await syncNow()
}
export async function joinHousehold(code: string): Promise<void> {
  const sb = await getSupabase()
  const { error } = await sb!.rpc('join_household', { p_code: code.trim().toUpperCase() })
  if (error) throw error
  await syncNow()
}
export async function leaveHousehold(): Promise<void> {
  const sb = await getSupabase()
  const { error } = await sb!.rpc('leave_household')
  if (error) throw error
  await syncNow()
}

interface Row {
  kind: string
  id: string
  data: Synced
  updated_at: number
  deleted: boolean
  server_updated_at?: string
}

let running: Promise<void> | null = null
let again = false

export function syncNow(): Promise<void> {
  if (running) {
    again = true
    return running
  }
  running = (async () => {
    try {
      do {
        again = false
        await syncOnce()
      } while (again)
    } finally {
      running = null
    }
  })()
  return running
}

async function syncOnce() {
  const sb = await getSupabase()
  if (!sb) return
  const { data: sess } = await sb.auth.getSession()
  const userId = sess.session?.user.id
  if (!userId) return setState({ status: 'signed-out' })
  if (!navigator.onLine) return setState({ status: 'offline' })
  setState({ status: 'syncing' })
  try {
    // Which household (if any) shares foods and recipes with us?
    const { data: hid, error: hErr } = await sb.rpc('my_household_id')
    if (hErr) throw hErr
    const householdId = (hid as string | null) ?? null
    const prevHousehold = await getKV<string | null>(`household.${userId}`)
    if (prevHousehold !== householdId) {
      // Joined or left: send our foods and recipes to the new place.
      await db.foods.toCollection().modify({ dirty: 1 })
      await db.recipes.toCollection().modify({ dirty: 1 })
      await setKV(`household.${userId}`, householdId)
    }
    if (currentHousehold !== householdId) {
      currentHousehold = householdId
      householdListeners.forEach((fn) => fn(householdId))
    }

    // Push local changes
    for (const kind of SYNCED_TABLES) {
      const table = db[kind]
      const dirty = (await table.where('dirty').equals(1).toArray()) as Synced[]
      if (!dirty.length) continue
      const shared = !!householdId && (SHARED_KINDS as readonly string[]).includes(kind)
      for (let i = 0; i < dirty.length; i += 200) {
        const chunk = dirty.slice(i, i + 200)
        const rows = chunk.map((r) => {
          const data = stripLocal(r, shared)
          return shared
            ? { household_id: householdId, kind, id: r.id, data, updated_at: r.updatedAt, deleted: !!r.deleted }
            : { kind, id: r.id, data, updated_at: r.updatedAt, deleted: !!r.deleted }
        })
        const { error } = shared
          ? await sb.from('shared_records').upsert(rows, { onConflict: 'household_id,kind,id' })
          : await sb.from('records').upsert(rows, { onConflict: 'user_id,kind,id' })
        if (error) throw error
        await db.transaction('rw', table, async () => {
          for (const r of chunk) {
            const cur = (await table.get(r.id)) as Synced | undefined
            if (cur && cur.updatedAt === r.updatedAt) await table.update(r.id, { dirty: 0 })
          }
        })
      }
    }

    // Pull remote changes
    const cursorKey = `sync.cursor.${userId}`
    let cursor = (await getKV<string>(cursorKey)) ?? '1970-01-01T00:00:00Z'
    for (;;) {
      const { data, error } = await sb
        .from('records')
        .select('kind,id,data,updated_at,deleted,server_updated_at')
        .gt('server_updated_at', cursor)
        .order('server_updated_at', { ascending: true })
        .limit(500)
      if (error) throw error
      const rows = (data ?? []) as Row[]
      if (!rows.length) break
      await applyRemote(rows)
      cursor = rows[rows.length - 1].server_updated_at!
      await setKV(cursorKey, cursor)
      if (rows.length < 500) break
    }

    // Pull the household's shared foods and recipes
    if (householdId) {
      const sharedKey = `sync.sharedCursor.${householdId}`
      let sc = (await getKV<string>(sharedKey)) ?? '1970-01-01T00:00:00Z'
      for (;;) {
        const { data, error } = await sb
          .from('shared_records')
          .select('kind,id,data,updated_at,deleted,server_updated_at')
          .eq('household_id', householdId)
          .gt('server_updated_at', sc)
          .order('server_updated_at', { ascending: true })
          .limit(500)
        if (error) throw error
        const rows = (data ?? []) as Row[]
        if (!rows.length) break
        await applyRemote(rows, true)
        sc = rows[rows.length - 1].server_updated_at!
        await setKV(sharedKey, sc)
        if (rows.length < 500) break
      }
    }
    setState({ status: 'synced', at: Date.now() })
  } catch (e) {
    console.error('sync failed', e)
    setState({ status: navigator.onLine ? 'error' : 'offline', message: (e as Error).message })
  }
}

async function applyRemote(rows: Row[], shared = false) {
  const byKind = new Map<SyncedTable, Row[]>()
  for (const r of rows) {
    if (!(SYNCED_TABLES as readonly string[]).includes(r.kind)) continue
    const k = r.kind as SyncedTable
    byKind.set(k, [...(byKind.get(k) ?? []), r])
  }
  for (const [kind, list] of byKind) {
    const table = db[kind]
    await db.transaction('rw', table, async () => {
      for (const r of list) {
        const local = (await table.get(r.id)) as Synced | undefined
        if (local && local.updatedAt > r.updated_at) continue // our newer edit will be pushed
        const keep = shared && local ? pickLocal(local) : {}
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await (table as any).put({ ...r.data, ...keep, id: r.id, updatedAt: r.updated_at, deleted: r.deleted, dirty: 0 })
      }
    })
  }
}

let started = false
/** Start background sync: on launch, on changes, when the app regains focus, and live from other devices. */
export async function startSync() {
  if (started) return
  started = true
  const sb = await getSupabase()
  if (!sb) return
  let timer: ReturnType<typeof setTimeout> | undefined
  const soon = (ms = 1500) => {
    clearTimeout(timer)
    timer = setTimeout(() => void syncNow(), ms)
  }
  onLocalChange(() => soon())
  window.addEventListener('online', () => soon(100))
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && soon(100))
  setInterval(() => soon(0), 5 * 60 * 1000)

  let channel: ReturnType<typeof sb.channel> | undefined
  const subscribe = (userId?: string) => {
    if (channel) void sb.removeChannel(channel)
    channel = undefined
    if (!userId) return
    channel = sb
      .channel('records-' + userId)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'records', filter: `user_id=eq.${userId}` }, () => soon(400))
      .subscribe()
  }
  let sharedChannel: ReturnType<typeof sb.channel> | undefined
  onHouseholdChange((hid) => {
    if (sharedChannel) void sb.removeChannel(sharedChannel)
    sharedChannel = undefined
    if (!hid) return
    sharedChannel = sb
      .channel('shared-' + hid)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shared_records', filter: `household_id=eq.${hid}` }, () => soon(400))
      .subscribe()
  })
  sb.auth.onAuthStateChange((_evt, session) => {
    subscribe(session?.user.id)
    soon(50)
  })
}
