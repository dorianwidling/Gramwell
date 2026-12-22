import type { Goals, LogItem, Macros, Recipe, RecipeIngredient } from './types.ts'

export const ZERO: Macros = { kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0, satFat: 0 }

export function forGrams(per100: Macros, grams: number): Macros {
  return scale(per100, grams / 100)
}

export function add(a: Macros, b: Macros): Macros {
  return {
    kcal: a.kcal + b.kcal,
    protein: a.protein + b.protein,
    carbs: a.carbs + b.carbs,
    fat: a.fat + b.fat,
    fiber: (a.fiber ?? 0) + (b.fiber ?? 0),
    sugar: (a.sugar ?? 0) + (b.sugar ?? 0),
    satFat: (a.satFat ?? 0) + (b.satFat ?? 0),
  }
}

export function sumItems(items: Pick<LogItem, 'per100' | 'grams'>[]): Macros {
  return items.reduce((acc, it) => add(acc, forGrams(it.per100, it.grams)), { ...ZERO })
}

export function rawWeight(ingredients: RecipeIngredient[]): number {
  return ingredients.reduce((s, i) => s + (i.grams || 0), 0)
}

/** Macros per 100 g of the finished recipe. Uses cooked weight when known. */
export function recipePer100(recipe: Pick<Recipe, 'ingredients' | 'cookedWeight'>): Macros {
  const total = sumItems(recipe.ingredients)
  const weight = recipe.cookedWeight && recipe.cookedWeight > 0 ? recipe.cookedWeight : rawWeight(recipe.ingredients)
  if (!weight) return { ...ZERO }
  return scale(total, 100 / weight)
}

export function recipeTotalWeight(recipe: Pick<Recipe, 'ingredients' | 'cookedWeight'>): number {
  return recipe.cookedWeight && recipe.cookedWeight > 0 ? recipe.cookedWeight : rawWeight(recipe.ingredients)
}

export function scale(m: Macros, f: number): Macros {
  return {
    kcal: m.kcal * f,
    protein: m.protein * f,
    carbs: m.carbs * f,
    fat: m.fat * f,
    fiber: (m.fiber ?? 0) * f,
    sugar: (m.sugar ?? 0) * f,
    satFat: (m.satFat ?? 0) * f,
  }
}

export function round(n: number, dp = 0): number {
  const p = 10 ** dp
  return Math.round(n * p) / p
}

/** Grams shown to the user: whole grams above 10, one decimal below. */
export function fmtG(n: number): string {
  if (!isFinite(n)) return '0'
  return n >= 10 ? String(Math.round(n)) : String(round(n, 1))
}

export function goalsFromMacros(kcal: number, pPct: number, cPct: number, fPct: number): Goals {
  return {
    kcal,
    protein: Math.round((kcal * pPct) / 4),
    carbs: Math.round((kcal * cPct) / 4),
    fat: Math.round((kcal * fPct) / 9),
  }
}

export const DEFAULT_GOALS: Goals = { kcal: 2200, protein: 165, carbs: 220, fat: 73 }

export function todayISO(d = new Date()): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function shiftDate(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  const dt = new Date(y, m - 1, d)
  dt.setDate(dt.getDate() + days)
  return todayISO(dt)
}

export function prettyDate(iso: string): string {
  const today = todayISO()
  if (iso === today) return 'Today'
  if (iso === shiftDate(today, -1)) return 'Yesterday'
  if (iso === shiftDate(today, 1)) return 'Tomorrow'
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })
}

/** Guess the meal for "now" so quick-add lands in the right place. */
export function currentMeal(): 'breakfast' | 'lunch' | 'dinner' | 'snacks' {
  const h = new Date().getHours()
  if (h < 11) return 'breakfast'
  if (h < 15) return 'lunch'
  if (h >= 17 && h < 22) return 'dinner'
  return 'snacks'
}
