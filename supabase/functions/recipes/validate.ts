// Checks and tidies a recipe before it goes on gramwell.app/recipes. No Deno or Supabase imports, so `npm test`
// can run it too. The JSON shape is documented in RECIPES-API.md.
import { isAnimalFlesh, isPlantBased } from '../_shared/plantRules.ts'

export type Ingredient = { name: string; amount?: string; note?: string; group?: string }
export type Nutrition = { calories: number; protein: number; carbs: number; fat: number; fiber?: number }

/** One row of public.site_recipes. */
export type RecipeRow = {
  slug: string
  status: 'published' | 'draft'
  diet: 'vegan' | 'vegetarian'
  title: string
  description: string
  image_url: string | null
  image_alt: string | null
  servings: number
  prep_minutes: number | null
  cook_minutes: number | null
  nutrition: Nutrition
  ingredients: Ingredient[]
  steps: string[]
  tips: string[]
  tags: string[]
  reel_url: string | null
}

export const SLUG = /^[a-z0-9][a-z0-9-]{1,59}$/

export function slugify(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '')
}

/**
 * The two short links for one Instagram Reel, from a name like "tofu-curry" (or "ig-tofu-curry"):
 * `ig-<reel>` for the recipe DM button (to the recipe page) and `ig-<reel>-dm` for the "Try Gramwell" DM button.
 * Null when the name can't make a valid link.
 */
export function reelLinkSlugs(reel: unknown): { recipe: string; app: string } | null {
  if (typeof reel !== 'string') return null
  let base = slugify(reel).replace(/^ig-+/, '')
  base = ('ig-' + base).slice(0, 37).replace(/-+$/g, '')
  if (base.length < 4) return null
  return { recipe: base, app: `${base}-dm` }
}

/** The short link a recipe's Play buttons go through: r-<slug>, at most 40 characters. */
export function linkFor(slug: string): string {
  return ('r-' + slug).slice(0, 40).replace(/-+$/g, '')
}

const text = (v: unknown, max: number): string =>
  typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : typeof v === 'number' ? String(v) : ''

const int = (v: unknown): number | null => {
  const n = typeof v === 'string' ? Number(v) : v
  return typeof n === 'number' && Number.isFinite(n) ? Math.round(n) : null
}
const num = (v: unknown): number | null => {
  const n = typeof v === 'string' ? Number(v) : v
  return typeof n === 'number' && Number.isFinite(n) ? Math.round(n * 10) / 10 : null
}

const https = (v: unknown): string | null => {
  const s = text(v, 2000)
  if (!s) return null
  try {
    return new URL(s).protocol === 'https:' ? s : null
  } catch {
    return null
  }
}

/**
 * Turns what a caller sent into a row, or says what's wrong. `existing` is the stored recipe when updating, so a
 * caller can send only the fields that change. Warnings don't stop publishing (e.g. calories that don't add up).
 */
export function validate(
  input: Record<string, unknown>,
  existing?: RecipeRow | null,
): { row: RecipeRow; warnings: string[] } | { errors: string[] } {
  const errors: string[] = []
  const warnings: string[] = []
  const has = (k: string) => input[k] !== undefined && input[k] !== null
  const pick = <T>(k: string, fallback: T | undefined): unknown => (has(k) ? input[k] : fallback)

  const title = text(pick('title', existing?.title), 90)
  if (title.length < 3) errors.push('title is required (3 to 90 characters).')

  const slug = text(input.slug, 60).toLowerCase() || existing?.slug || slugify(title)
  if (!SLUG.test(slug)) errors.push('slug must be 2 to 60 lowercase letters, numbers and dashes.')

  const description = text(pick('description', existing?.description), 300)
  if (description.length < 10) errors.push('description is required: one or two sentences, 10 to 300 characters.')

  const diet = (text(pick('diet', existing?.diet), 20).toLowerCase() || 'vegan') as RecipeRow['diet']
  if (diet !== 'vegan' && diet !== 'vegetarian') errors.push('diet must be "vegan" or "vegetarian".')

  const status = (text(pick('status', existing?.status), 20).toLowerCase() || 'published') as RecipeRow['status']
  if (status !== 'published' && status !== 'draft') errors.push('status must be "published" or "draft".')

  const servings = int(pick('servings', existing?.servings))
  if (!servings || servings < 1 || servings > 24) errors.push('servings must be a whole number from 1 to 24.')

  const minutes = (k: string, prev: number | null | undefined) => {
    if (!has(k)) return prev ?? null
    const m = int(input[k])
    if (m === null || m < 0 || m > 1440) {
      errors.push(`${k} must be minutes, 0 to 1440.`)
      return null
    }
    return m
  }
  const prep_minutes = minutes('prepMinutes', existing?.prep_minutes)
  const cook_minutes = minutes('cookMinutes', existing?.cook_minutes)

  // Nutrition, per serving
  let nutrition = existing?.nutrition as Nutrition | undefined
  if (has('nutrition')) {
    const n = (input.nutrition ?? {}) as Record<string, unknown>
    const calories = num(n.calories)
    const protein = num(n.protein)
    const carbs = num(n.carbs)
    const fat = num(n.fat)
    const fiber = num(n.fiber)
    if (calories === null || protein === null || carbs === null || fat === null) {
      errors.push('nutrition needs calories, protein, carbs and fat per serving (numbers, grams for the macros).')
    } else if (calories <= 0 || calories > 3000 || protein < 0 || carbs < 0 || fat < 0 || protein > 300) {
      errors.push('nutrition numbers look wrong: calories per serving must be 1 to 3000 and macros 0 or more.')
    } else {
      nutrition = { calories: Math.round(calories), protein, carbs, fat, ...(fiber !== null && fiber >= 0 ? { fiber } : {}) }
      const fromMacros = protein * 4 + carbs * 4 + fat * 9
      if (Math.abs(fromMacros - calories) / calories > 0.2)
        warnings.push(`Calories (${Math.round(calories)}) differ from protein, carbs and fat (${Math.round(fromMacros)} kcal) by more than 20%. Double-check the numbers.`)
    }
  } else if (!nutrition) errors.push('nutrition is required: { calories, protein, carbs, fat, fiber? } per serving.')

  // Ingredients
  let ingredients = existing?.ingredients ?? []
  if (has('ingredients')) {
    ingredients = []
    if (!Array.isArray(input.ingredients)) errors.push('ingredients must be a list.')
    else
      for (const raw of input.ingredients) {
        const i: Ingredient =
          typeof raw === 'string'
            ? { name: text(raw, 160) }
            : {
                name: text((raw as Record<string, unknown>)?.name, 160),
                amount: text((raw as Record<string, unknown>)?.amount, 40) || undefined,
                note: text((raw as Record<string, unknown>)?.note, 120) || undefined,
                group: text((raw as Record<string, unknown>)?.group, 40) || undefined,
              }
        if (!i.name) continue
        ingredients.push(Object.fromEntries(Object.entries(i).filter(([, v]) => v !== undefined)) as Ingredient)
      }
  }
  if (ingredients.length < 2) errors.push('ingredients needs at least 2 items.')
  if (ingredients.length > 40) errors.push('At most 40 ingredients.')

  // Gramwell's plant rules: never meat or fish; eggs, dairy and honey only on vegetarian recipes.
  for (const i of ingredients) {
    const full = `${i.name} ${i.note ?? ''}`.trim()
    if (isAnimalFlesh(i.name)) errors.push(`"${i.name}" is meat or fish. Gramwell recipes are plant-based.`)
    else if (diet === 'vegan' && !isPlantBased(full) && !isPlantBased(i.name))
      errors.push(`"${i.name}" isn't vegan. Say which plant version it is (e.g. "vegan butter", "oat milk") or set diet to "vegetarian".`)
  }

  const list = (k: string, prev: string[] | undefined, max: number, each: number) => {
    if (!has(k)) return prev ?? []
    if (!Array.isArray(input[k])) {
      errors.push(`${k} must be a list of text.`)
      return []
    }
    return (input[k] as unknown[]).map((s) => text(s, each)).filter(Boolean).slice(0, max)
  }
  const steps = list('steps', existing?.steps, 30, 800).map((s) => s.replace(/^(step\s*)?\d+[.):]\s*/i, ''))
  if (steps.length < 1) errors.push('steps needs at least 1 step.')
  const tips = list('tips', existing?.tips, 8, 400)
  const tags = list('tags', existing?.tags, 12, 30).map((t) => t.toLowerCase())

  const image_url = has('image') ? https(input.image) : has('imageUrl') ? https(input.imageUrl) : (existing?.image_url ?? null)
  if ((has('image') || has('imageUrl')) && !image_url) errors.push('image must be an https:// link to a JPEG, PNG or WebP picture.')
  const image_alt = text(pick('imageAlt', existing?.image_alt), 200) || null

  const reel_url = has('reelUrl') ? https(input.reelUrl) : (existing?.reel_url ?? null)
  if (has('reelUrl') && input.reelUrl !== '' && !reel_url) errors.push('reelUrl must be an https:// link.')

  if (errors.length) return { errors }
  return {
    row: {
      slug,
      status,
      diet,
      title,
      description,
      image_url,
      image_alt,
      servings: servings!,
      prep_minutes,
      cook_minutes,
      nutrition: nutrition!,
      ingredients,
      steps,
      tips,
      tags,
      reel_url,
    },
    warnings,
  }
}
