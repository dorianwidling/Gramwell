import { useLiveQuery } from 'dexie-react-hooks'
import { db, save } from './db'
import { DEFAULT_GOALS, recipePer100, recipeTotalWeight } from './nutrition'
import type { Diet, Food, Goals, LogEntry, Portion, Preset, Recipe } from './types'

export function useGoals(): Goals {
  return useLiveQuery(async () => (await db.settings.get('main'))?.goals, []) ?? DEFAULT_GOALS
}

export async function saveGoals(goals: Goals) {
  const cur = await db.settings.get('main')
  await save('settings', { ...(cur ?? { id: 'main', updatedAt: 0 }), goals })
}

export function useDiet(): Diet {
  return useLiveQuery(async () => (await db.settings.get('main'))?.diet, []) ?? { tags: [] }
}

export async function saveDiet(diet: Diet) {
  const cur = await db.settings.get('main')
  await save('settings', { ...(cur ?? { id: 'main', updatedAt: 0, goals: DEFAULT_GOALS }), diet })
}

export function useFoods(): Food[] {
  return useLiveQuery(() => db.foods.filter((f) => !f.deleted).toArray(), []) ?? []
}

export function useRecipes(): Recipe[] | undefined {
  return useLiveQuery(
    async () => (await db.recipes.filter((r) => !r.deleted).toArray()).sort((a, b) => a.name.localeCompare(b.name)),
    [],
  )
}

export function usePresets(): Preset[] | undefined {
  return useLiveQuery(
    async () =>
      (await db.presets.filter((p) => !p.deleted).toArray()).sort(
        (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.name.localeCompare(b.name),
      ),
    [],
  )
}

export function useLogs(date: string): LogEntry[] | undefined {
  return useLiveQuery(
    async () => (await db.logs.where('date').equals(date).filter((l) => !l.deleted).toArray()).sort((a, b) => a.createdAt - b.createdAt),
    [date],
  )
}

/** Keep foods you've used so they show up in Recent and sync to your other devices. */
export async function rememberFood(food: Food) {
  const existing = await db.foods.get(food.id)
  await save('foods', { ...(existing ?? food), lastUsedAt: Date.now(), deleted: false })
}

export async function touchRecipe(recipe: Recipe) {
  const r = await db.recipes.get(recipe.id)
  if (r) await db.recipes.update(r.id, { lastUsedAt: Date.now() }) // local-only hint, no sync needed
}

/** Turn a recipe into something loggable like a food. */
export function recipeAsFood(r: Recipe): Food & { isRecipe: true; recipe: Recipe } {
  const total = recipeTotalWeight(r)
  const portions: Portion[] = []
  if (r.servings && r.servings > 0 && total > 0) portions.push({ label: '1 serving', grams: Math.round((total / r.servings) * 10) / 10 })
  if (total > 0) portions.push({ label: 'Whole recipe', grams: Math.round(total) })
  return {
    id: r.id,
    name: r.name,
    per100: recipePer100(r),
    portions,
    source: 'custom',
    updatedAt: r.updatedAt,
    lastUsedAt: r.lastUsedAt,
    isRecipe: true,
    recipe: r,
  }
}
