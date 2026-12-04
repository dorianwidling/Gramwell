import { db, getKV, save, setKV } from './db'
import { BUILTIN_FOODS } from './builtinFoods'
import type { Macros } from './types'

/** One-time: add sugars and saturated fat to generic foods already saved in foods, recipes and presets. */
export async function backfillDetailNutrients() {
  if (await getKV<boolean>('backfill.detail.v1')) return
  const byId = new Map(BUILTIN_FOODS.map((f) => [f.id, f.per100]))
  const fill = (per100: Macros, id?: string): Macros | undefined => {
    const b = id ? byId.get(id) : undefined
    if (!b || per100.sugar !== undefined) return undefined
    return { ...per100, sugar: b.sugar, satFat: b.satFat }
  }
  for (const f of await db.foods.toArray()) {
    const p = fill(f.per100, f.id)
    if (p) await save('foods', { ...f, per100: p })
  }
  for (const r of await db.recipes.toArray()) {
    let changed = false
    const ingredients = r.ingredients.map((i) => {
      const p = fill(i.per100, i.foodId)
      if (!p) return i
      changed = true
      return { ...i, per100: p }
    })
    if (changed) await save('recipes', { ...r, ingredients })
  }
  for (const pr of await db.presets.toArray()) {
    let changed = false
    const items = pr.items.map((i) => {
      const p = fill(i.per100, i.refId)
      if (!p) return i
      changed = true
      return { ...i, per100: p }
    })
    if (changed) await save('presets', { ...pr, items })
  }
  await setKV('backfill.detail.v1', true)
}
