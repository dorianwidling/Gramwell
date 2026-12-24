// Recipes published after the app was built: the same ones as gramwell.app/recipes (table site_recipes).
// Publishing one puts it on the website and in everyone's app, with no app update. See RECIPES-API.md.
//
// Safety: the feed is only ever data. Every field is checked and cut to size here, shown as plain text by React,
// photos load only from Gramwell's own storage, and the one outside link allowed is to instagram.com. The request
// carries the public key and nothing about the person using the app.
import { useLiveQuery } from 'dexie-react-hooks'
import { BUILTIN_FOODS } from './builtinFoods'
import { SUPABASE_ANON_KEY, SUPABASE_URL } from './config'
import { getKV, setKV } from './db'
import { parseIngredients } from './ingredients'
import { aminoOfIngredients, type Amino } from './plant'
import { isAnimalFlesh, isPlantBased } from './plantRules'
import type { Macros } from './types'

export interface FeedIngredient {
  name: string
  amount?: string
  note?: string
  group?: string
}

export interface FeedRecipe {
  /** "web-<slug>": what a logged serving points to */
  id: string
  slug: string
  updatedAt: string
  name: string
  description: string
  plantBased: boolean
  servings: number
  /** prep + cook, 0 when not given */
  minutes: number
  /** the published numbers, exactly */
  perServing: Macros
  /** estimated from the ingredients, so a logged serving has a weight */
  servingGrams: number
  /** perServing spread over servingGrams */
  per100: Macros
  ingredients: FeedIngredient[]
  steps: string[]
  tips: string[]
  tags: string[]
  image?: string
  imageAlt?: string
  reelUrl?: string
  amino: Amino | null
}

const CACHE = 'recipeFeed.v1'
const SLUG = /^[a-z0-9][a-z0-9-]{1,59}$/
const MAX_RECIPES = 500
const CHUNK = 40
const COLUMNS = 'slug,diet,title,description,image_url,image_alt,servings,prep_minutes,cook_minutes,nutrition,ingredients,steps,tips,tags,reel_url,updated_at'

/* ---------- Checking what comes in ---------- */

const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '')
const number = (v: unknown, max: number): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? v : undefined)
const texts = (v: unknown, max: number, each: number): string[] => (Array.isArray(v) ? v.slice(0, max).map((s) => text(s, each)).filter(Boolean) : [])

function parseUrl(v: unknown): URL | undefined {
  if (typeof v !== 'string' || v.length > 2000) return undefined
  try {
    const u = new URL(v)
    return u.protocol === 'https:' && !u.username && !u.password && !u.port ? u : undefined
  } catch {
    return undefined
  }
}

/** Only photos in Gramwell's own bucket: anywhere else would learn who opened the recipe, and could swap the picture. */
export function safeImage(v: unknown): string | undefined {
  const u = parseUrl(v)
  const ours = u && u.origin === new URL(SUPABASE_URL).origin && u.pathname.startsWith('/storage/v1/object/public/recipe-images/')
  return ours ? u.href : undefined
}

/** Only links to Instagram. */
export function safeReel(v: unknown): string | undefined {
  const u = parseUrl(v)
  return u && (u.hostname === 'instagram.com' || u.hostname === 'www.instagram.com') ? u.href : undefined
}

/** One serving's weight, estimated from the written amounts ("1 handful", "about 40 g"). */
function weigh(ingredients: FeedIngredient[], servings: number, macros: Macros): { grams: number; amino: Amino | null } {
  const items = parseIngredients(ingredients.map((i) => [i.amount, i.name, i.note && `, ${i.note}`].filter(Boolean).join(' ')), BUILTIN_FOODS)
  const total = items.reduce((sum, i) => sum + Math.min(i.grams, 3000), 0)
  // Never lighter than its own protein, carbs and fat.
  const floor = macros.protein + macros.carbs + macros.fat
  return { grams: Math.max(10, Math.ceil(floor), Math.round(total / servings)), amino: aminoOfIngredients(items) }
}

/** Turns one row into a recipe the app can show, or undefined when anything essential is missing or off. */
export function readFeedRow(raw: unknown): FeedRecipe | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const r = raw as Record<string, unknown>
  const slug = typeof r.slug === 'string' && SLUG.test(r.slug) ? r.slug : undefined
  const name = text(r.title, 90)
  const servings = number(r.servings, 24)
  const n = (r.nutrition ?? {}) as Record<string, unknown>
  const [kcal, protein, carbs, fat] = [number(n.calories, 3000), number(n.protein, 300), number(n.carbs, 750), number(n.fat, 340)]
  const ingredients = (Array.isArray(r.ingredients) ? r.ingredients.slice(0, 40) : [])
    .map((x): FeedIngredient => {
      const i = (x ?? {}) as Record<string, unknown>
      return { name: text(i.name, 160), amount: text(i.amount, 40) || undefined, note: text(i.note, 120) || undefined, group: text(i.group, 40) || undefined }
    })
    .filter((i) => i.name)
  const steps = texts(r.steps, 30, 800)
  if (!slug || !name || !servings || servings < 1 || !kcal || protein === undefined || carbs === undefined || fat === undefined || !ingredients.length || !steps.length) return undefined
  // The API refuses meat and fish already. This is the app's own check.
  if (ingredients.some((i) => isAnimalFlesh(i.name))) return undefined

  const perServing: Macros = { kcal, protein, carbs, fat, fiber: number(n.fiber, 200) ?? 0 }
  const { grams, amino } = weigh(ingredients, servings, perServing)
  const per = 100 / grams
  return {
    id: `web-${slug}`,
    slug,
    updatedAt: text(r.updated_at, 40),
    name,
    description: text(r.description, 300),
    // A vegan recipe has to look vegan too, or it's treated as one with eggs or dairy.
    plantBased: r.diet === 'vegan' && ingredients.every((i) => isPlantBased(i.name) || isPlantBased(`${i.name} ${i.note ?? ''}`)),
    servings,
    minutes: (number(r.prep_minutes, 1440) ?? 0) + (number(r.cook_minutes, 1440) ?? 0),
    perServing,
    servingGrams: grams,
    per100: { kcal: kcal * per, protein: protein * per, carbs: carbs * per, fat: fat * per, fiber: perServing.fiber! * per },
    ingredients,
    steps,
    tips: texts(r.tips, 8, 400),
    tags: texts(r.tags, 12, 30),
    image: safeImage(r.image_url),
    imageAlt: text(r.image_alt, 200) || undefined,
    reelUrl: safeReel(r.reel_url),
    amino,
  }
}

/* ---------- Fetching ---------- */

async function get(query: string): Promise<unknown[]> {
  // Plain fetch, not the signed-in client: the feed is public, so the person's session never goes with it.
  const res = await fetch(`${SUPABASE_URL}/rest/v1/site_recipes?${query}`, {
    headers: { apikey: SUPABASE_ANON_KEY },
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(15_000),
  })
  if (!res.ok) throw new Error(`Recipes: HTTP ${res.status}`)
  const body: unknown = await res.json()
  if (!Array.isArray(body)) throw new Error('Recipes: unexpected answer')
  return body
}

let running: Promise<void> | undefined
let last = 0

/**
 * Brings the saved recipes in line with what's published: new and changed ones are downloaded, unpublished ones go.
 * Quiet when offline, so the last saved recipes stay.
 */
export function refreshFeed(minAgeMs = 60_000): Promise<void> {
  if (running) return running
  if (Date.now() - last < minAgeMs) return Promise.resolve()
  running = (async () => {
    const index = (await get(`select=slug,updated_at&status=eq.published&order=published_at.desc.nullslast,slug&limit=${MAX_RECIPES}`)) as { slug?: unknown; updated_at?: unknown }[]
    const wanted = index.flatMap((r) => (typeof r?.slug === 'string' && SLUG.test(r.slug) ? [{ slug: r.slug, updatedAt: text(r.updated_at, 40) }] : []))
    const saved = new Map(((await getKV<FeedRecipe[]>(CACHE)) ?? []).map((r) => [r.slug, r]))
    const stale = wanted.filter((w) => saved.get(w.slug)?.updatedAt !== w.updatedAt).map((w) => w.slug)
    for (let i = 0; i < stale.length; i += CHUNK) {
      for (const row of await get(`select=${COLUMNS}&status=eq.published&slug=in.(${stale.slice(i, i + CHUNK).join(',')})`)) {
        const r = readFeedRow(row)
        if (r) saved.set(r.slug, r)
        // A recipe that no longer passes the checks goes, rather than staying in its old form.
        else if (typeof (row as { slug?: unknown })?.slug === 'string') saved.delete((row as { slug: string }).slug)
      }
    }
    await setKV(CACHE, wanted.flatMap((w) => saved.get(w.slug) ?? []))
    last = Date.now()
  })()
    .catch((e) => console.warn("Couldn't refresh the recipes", e))
    .finally(() => (running = undefined))
  return running
}

/** The published recipes saved on this device, newest first. */
export function useFeed(): FeedRecipe[] {
  return useLiveQuery(() => getKV<FeedRecipe[]>(CACHE), []) ?? NONE
}
const NONE: FeedRecipe[] = []
