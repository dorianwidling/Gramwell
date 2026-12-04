import Dexie, { type Table } from 'dexie'
import type { EnergyDay, Food, LogEntry, Preset, Recipe, SettingsRecord, Synced, WeighIn } from './types'

export interface KV {
  key: string
  value: unknown
}

class TareDB extends Dexie {
  foods!: Table<Food, string>
  recipes!: Table<Recipe, string>
  logs!: Table<LogEntry, string>
  presets!: Table<Preset, string>
  settings!: Table<SettingsRecord, string>
  energy!: Table<EnergyDay, string>
  weights!: Table<WeighIn, string>
  /** device-local values, never synced (API key, sync cursor) */
  kv!: Table<KV, string>

  constructor() {
    super('tare')
    this.version(1).stores({
      foods: 'id, name, barcode, source, updatedAt, dirty, lastUsedAt',
      recipes: 'id, name, updatedAt, dirty, lastUsedAt',
      logs: 'id, date, [date+meal], updatedAt, dirty',
      presets: 'id, meal, updatedAt, dirty',
      settings: 'id, updatedAt, dirty',
      kv: 'key',
    })
    this.version(2).stores({
      energy: 'id, date, source, updatedAt, dirty',
      weights: 'id, date, updatedAt, dirty',
    })
  }
}

export const db = new TareDB()

export const SYNCED_TABLES = ['foods', 'recipes', 'logs', 'presets', 'settings', 'energy', 'weights'] as const
export type SyncedTable = (typeof SYNCED_TABLES)[number]

export function uid(): string {
  return crypto.randomUUID()
}

type TableOf<T extends SyncedTable> = TareDB[T]

/** Save a record, stamping it for sync. */
export async function save<T extends SyncedTable>(
  table: T,
  record: Parameters<TableOf<T>['put']>[0],
): Promise<void> {
  const r = record as Synced
  r.updatedAt = Date.now()
  r.dirty = 1
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await (db[table] as Table<any, string>).put(r)
  notifyChange()
}

/** Soft delete so the deletion syncs to other devices. */
export async function remove(table: SyncedTable, id: string): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const t = db[table] as Table<any, string>
  const existing = await t.get(id)
  if (!existing) return
  await t.put({ ...existing, deleted: true, updatedAt: Date.now(), dirty: 1 })
  notifyChange()
}

export async function getKV<T>(key: string): Promise<T | undefined> {
  return (await db.kv.get(key))?.value as T | undefined
}
export async function setKV(key: string, value: unknown): Promise<void> {
  await db.kv.put({ key, value })
}

const listeners = new Set<() => void>()
export function onLocalChange(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
function notifyChange() {
  listeners.forEach((fn) => fn())
}
