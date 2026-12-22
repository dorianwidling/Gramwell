// Works out a recipe's numbers exactly the way the recipe editor does (same foods, same maths), and makes the link
// that opens that recipe in the app. Used by the app and by the recipes API, which has its own identical copy
// in supabase/functions/_shared (npm test checks they match).
import type { Food, Macros, RecipeIngredient } from './types.ts'
import { BUILTIN_FOODS } from './builtinFoods.ts'
import { bestMatch, gramsFor, parseLine } from './ingredients.ts'
import { forGrams, scale, sumItems } from './nutrition.ts'

export interface CheckIngredient {
  name: string
  /** the amount as written, like "1 cup": compared with the grams */
  amount?: string
  grams: number
  /** the exact name of a Gramwell food. Left out: matched by name. */
  food?: string
  /** used when Gramwell has no such food */
  per100?: Macros
}
export interface CheckInput {
  name: string
  servings: number
  ingredients: CheckIngredient[]
}
export interface PerServing {
  calories: number
  protein: number
  carbs: number
  fat: number
  fiber: number
}
export interface CheckedIngredient extends PerServing {
  name: string
  amount?: string
  grams: number
  /** gramwell = a food in the database; estimate = the caller's numbers; missing = nothing to go on, counted as zero */
  source: 'gramwell' | 'estimate' | 'missing'
  food?: string
  /** what the written amount weighs, when that's far from the grams */
  amountGrams?: number
}
export interface CheckResult {
  /** true when the numbers can be used without a person looking at them */
  ok: boolean
  servings: number
  perServing: PerServing
  /** for the whole batch */
  ingredients: CheckedIngredient[]
  /** the share (0 to 1) of the calories or protein, whichever is higher, that comes from estimates */
  estimated: number
  warnings: string[]
  /** gramwell.app/app#recipe=... opens the recipe in the app, ready to check and save */
  link: string
}

const APP = 'https://gramwell.app/app'
/** The app's own bar for "clearly the same food" (see recipeImport.ts). */
const SURE = 0.8
const MAX_ESTIMATED = 0.1
const byName = new Map(BUILTIN_FOODS.map((f) => [f.name.toLowerCase(), f]))

const r1 = (n: number) => Math.round(n * 10) / 10
const shape = (m: Macros): PerServing => ({ calories: Math.round(m.kcal), protein: r1(m.protein), carbs: r1(m.carbs), fat: r1(m.fat), fiber: r1(m.fiber ?? 0) })

/** Reads a number field that must be there and be between 0 and max. */
const within = (v: unknown, max: number): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? v : undefined)

function readMacros(v: unknown): Macros | undefined {
  if (!v || typeof v !== 'object') return undefined
  const o = v as Record<string, unknown>
  const [kcal, protein, carbs, fat] = [within(o.kcal, 950), within(o.protein, 100), within(o.carbs, 100), within(o.fat, 100)]
  if (kcal === undefined || protein === undefined || carbs === undefined || fat === undefined) return undefined
  return { kcal, protein, carbs, fat, fiber: within(o.fiber, 100) ?? 0 }
}

/** Checks the caller's JSON. Returns the problems when it can't be used. */
export function readCheckInput(body: Record<string, unknown>): CheckInput | { errors: string[] } {
  const errors: string[] = []
  const servings = within(body.servings, 100)
  if (!servings) errors.push('servings must be a number from 1 to 100.')
  const list = Array.isArray(body.ingredients) ? body.ingredients : []
  if (!list.length || list.length > 60) errors.push('ingredients must be a list of 1 to 60.')
  const ingredients = list.slice(0, 60).map((x, i): CheckIngredient => {
    const g = (x ?? {}) as Record<string, unknown>
    const name = typeof g.name === 'string' ? g.name.trim().slice(0, 120) : ''
    const grams = within(g.grams, 20000)
    if (!name) errors.push(`Ingredient ${i + 1} needs a name.`)
    if (grams === undefined) errors.push(`${name || `Ingredient ${i + 1}`} needs its weight in grams.`)
    const food = typeof g.food === 'string' && g.food.trim() ? g.food.trim() : undefined
    if (food && !byName.has(food.toLowerCase())) errors.push(`"${food}" isn't a Gramwell food. GET /recipes/foods lists them.`)
    const per100 = readMacros(g.per100)
    if (g.per100 && !per100) errors.push(`${name}: per100 needs kcal, protein, carbs and fat per 100 g.`)
    return { name, amount: typeof g.amount === 'string' ? g.amount.trim().slice(0, 60) || undefined : undefined, grams: grams ?? 0, food, per100 }
  })
  if (errors.length) return { errors }
  return { name: (typeof body.name === 'string' && body.name.trim().slice(0, 120)) || 'Recipe', servings: servings!, ingredients }
}

/** What a plain amount like "2 tbsp" or "8 oz" of this food weighs. Counts and package sizes vary too much to compare. */
function weightOf(amount: string | undefined, food: Food): number | undefined {
  if (!amount || !/^[\d\s./½⅓⅔¼¾⅕⅛⅜⅝⅞]+\s*(cups?|tbsp|tablespoons?|tsp|teaspoons?|oz|ounces?|lbs?|pounds?)\.?$/i.test(amount)) return undefined
  const parsed = parseLine(`${amount} food`)
  if (parsed.quantity === undefined || !parsed.unit) return undefined
  const { grams, confident } = gramsFor(parsed, food)
  return confident ? grams : undefined
}

export function checkRecipe(input: CheckInput): CheckResult {
  const warnings: string[] = []
  const rows = input.ingredients.map((g) => {
    let food = g.food ? byName.get(g.food.toLowerCase()) : undefined
    if (!food && !g.per100) {
      const m = bestMatch(g.name, BUILTIN_FOODS)
      if (m && m.score >= SURE) food = m.food
    }
    const per100: Macros = food?.per100 ?? g.per100 ?? { kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 }
    const source: CheckedIngredient['source'] = food ? 'gramwell' : g.per100 ? 'estimate' : 'missing'
    return { g, food, per100, source, grams: g.grams, sum: forGrams(per100, g.grams) }
  })
  const total = sumItems(rows)

  let gramsOff = false
  const ingredients = rows.map(({ g, food, per100, source, sum }): CheckedIngredient => {
    const out: CheckedIngredient = { name: g.name, amount: g.amount, grams: g.grams, source, food: food?.name, ...shape(sum) }
    const should = food && weightOf(g.amount, food)
    if (food && should !== undefined && Math.abs(should - g.grams) > 0.35 * Math.max(should, g.grams)) {
      const diff = forGrams(per100, Math.abs(should - g.grams))
      // Cup weights vary with how a food is cut or packed, so only speak up when it changes the recipe's numbers.
      if (diff.kcal > 0.05 * total.kcal || diff.protein > 0.05 * total.protein) {
        gramsOff = true
        out.amountGrams = Math.round(should)
        warnings.push(`${g.name}: ${g.amount} weighs about ${Math.round(should)} g, but the recipe counts ${Math.round(g.grams)} g.`)
      }
    }
    return out
  })
  const missing = rows.filter((r) => r.source === 'missing' && r.grams > 0)
  for (const r of missing) warnings.push(`${r.g.name}: not in Gramwell, so it counts as zero.`)

  const est = sumItems(rows.filter((r) => r.source === 'estimate'))
  const estimated = Math.max(total.kcal ? est.kcal / total.kcal : 0, total.protein ? est.protein / total.protein : 0)
  if (estimated > MAX_ESTIMATED) {
    const names = rows.filter((r) => r.source === 'estimate').map((r) => r.g.name)
    warnings.push(`${Math.round(estimated * 100)}% of the numbers are estimates, because Gramwell's list doesn't have: ${names.join('; ')}.`)
  }
  return {
    ok: !gramsOff && !missing.length && estimated <= MAX_ESTIMATED && total.kcal > 0,
    servings: input.servings,
    perServing: shape(scale(total, 1 / input.servings)),
    ingredients,
    estimated: Math.round(estimated * 1000) / 1000,
    warnings,
    link: `${APP}#recipe=${encodeRecipe(input.name, input.servings, rows.map((r) => ({ name: r.food?.name ?? r.g.name, original: [r.g.amount, r.g.name].filter(Boolean).join(' '), grams: r.grams, food: r.food, per100: r.per100, source: r.source })))}`,
  }
}

/* ---------- the link ---------- */

interface LinkRow {
  name: string
  original: string
  grams: number
  food?: Food
  per100: Macros
  source: CheckedIngredient['source']
}

/** Database foods travel as their name only; anything else carries its own numbers. */
function encodeRecipe(name: string, servings: number, rows: LinkRow[]): string {
  const data = {
    n: name,
    s: servings,
    i: rows.map((r) => (r.food ? [r.name, r.grams, r.original] : [r.name, r.grams, r.original, [r.per100.kcal, r.per100.protein, r.per100.carbs, r.per100.fat, r.per100.fiber ?? 0]])),
  }
  const bytes = new TextEncoder().encode(JSON.stringify(data))
  return btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export interface LinkedRecipe {
  name: string
  servings: number
  ingredients: RecipeIngredient[]
}

/** Reads #recipe=... back. Anyone can write such a link, so everything is checked; undefined when it isn't a recipe. */
export function decodeRecipe(code: string): LinkedRecipe | undefined {
  try {
    if (code.length > 30000) return undefined
    const bytes = Uint8Array.from(atob(code.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
    const data = JSON.parse(new TextDecoder().decode(bytes)) as { n?: unknown; s?: unknown; i?: unknown }
    const body = {
      name: data.n,
      servings: data.s,
      ingredients: (Array.isArray(data.i) ? data.i : []).map((x) => {
        const [name, grams, , m] = Array.isArray(x) ? x : []
        return m ? { name, grams, per100: { kcal: m[0], protein: m[1], carbs: m[2], fat: m[3], fiber: m[4] } } : { name, grams, food: name }
      }),
    }
    const input = readCheckInput(body)
    if ('errors' in input) return undefined
    return {
      name: input.name,
      servings: input.servings,
      ingredients: input.ingredients.map((g, i): RecipeIngredient => {
        const food = g.food ? byName.get(g.food.toLowerCase()) : undefined
        const original = (data.i as unknown[][])[i][2]
        return {
          key: crypto.randomUUID(),
          original: typeof original === 'string' ? original.slice(0, 200) : undefined,
          name: food?.name ?? g.name,
          grams: g.grams,
          per100: food?.per100 ?? g.per100!,
          foodId: food?.id,
          confidence: food ? 'high' : 'low',
          note: food ? undefined : 'Not in the food list, so these numbers are an estimate.',
        }
      }),
    }
  } catch {
    return undefined
  }
}
