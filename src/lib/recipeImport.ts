import type { Food, RecipeIngredient } from './types'
import { bestMatch, parseIngredients } from './ingredients'
import { getSupabase } from './sync'
import { ensureAI, getProState, hasAIConsent } from './pro'
import { ProRequiredError } from './labelScan'

export interface ImportedRecipe {
  name: string
  servings?: number
  sourceUrl?: string
  ingredients: RecipeIngredient[]
  method: 'structured' | 'ai' | 'text'
}

/* ------------------------------------------------------------------ */
/* 2. Claude, via the import-recipe edge function (key stays server-side) */
/* ------------------------------------------------------------------ */

interface AiIngredient {
  original?: string
  name: string
  grams: number
  kcal_per_100g: number
  protein_per_100g: number
  carbs_per_100g: number
  fat_per_100g: number
  fiber_per_100g?: number
  sugar_per_100g?: number
  sat_fat_per_100g?: number
  confident?: boolean
  note?: string
}
interface AiResult {
  name: string
  servings?: number | null
  sourceUrl?: string
  method: 'structured' | 'ai'
  ingredients: AiIngredient[]
  error?: string
}

function fromAi(r: AiResult, foods: Food[]): ImportedRecipe {
  const ingredients: RecipeIngredient[] = r.ingredients.map((ing) => {
    const aiMacros = {
      kcal: ing.kcal_per_100g,
      protein: ing.protein_per_100g,
      carbs: ing.carbs_per_100g,
      fat: ing.fat_per_100g,
      fiber: ing.fiber_per_100g ?? 0,
      sugar: ing.sugar_per_100g ?? 0,
      satFat: ing.sat_fat_per_100g ?? 0,
    }
    // Prefer a food from your own list when it is clearly the same thing.
    const match = bestMatch(ing.name, foods)
    const useLocal = !!match && match.score >= 0.8
    return {
      key: crypto.randomUUID(),
      original: ing.original,
      name: useLocal ? match!.food.name : ing.name,
      grams: Math.round(ing.grams * 10) / 10,
      per100: useLocal ? match!.food.per100 : aiMacros,
      foodId: useLocal ? match!.food.id : undefined,
      confidence: ing.confident === false ? 'low' : 'high',
      note: ing.note || (useLocal ? undefined : 'AI estimate'),
    }
  })
  return { name: r.name, servings: r.servings ?? undefined, sourceUrl: r.sourceUrl, ingredients, method: r.method }
}

async function callImportFunction(body: { url?: string; text?: string }, foods: Food[]): Promise<ImportedRecipe | undefined> {
  const sb = await getSupabase()
  if (!sb) return undefined
  const { data: session } = await sb.auth.getSession()
  if (!session.session) return undefined
  const { data, error } = await sb.functions.invoke('import-recipe', { body })
  if (error) {
    // surface the function's own message when it sent one
    let msg = error.message
    let code: string | undefined
    try {
      const ctx = (error as { context?: Response }).context
      const j = ctx ? await ctx.json() : undefined
      if (j?.error) msg = j.error
      code = j?.code
    } catch {
      /* keep default message */
    }
    if (code === 'pro_required') throw new ProRequiredError(msg)
    throw new Error(msg)
  }
  const r = data as AiResult | LinesResult
  if ('error' in r && r.error) throw new Error(r.error)
  if (r.method === 'lines') {
    // Free tier: the page's own ingredient lines, matched to foods on this device.
    return { name: r.name, servings: r.servings ?? undefined, sourceUrl: r.sourceUrl, ingredients: parseIngredients(r.lines, foods), method: 'text' }
  }
  return fromAi(r, foods)
}

interface LinesResult {
  method: 'lines'
  name: string
  servings?: number | null
  sourceUrl?: string
  lines: string[]
}

/** Pro users get Claude; it needs their one-time OK to send the recipe to Anthropic. */
async function aiAllowed(): Promise<boolean> {
  if (!getProState().pro) return false
  return (await hasAIConsent()) || (await ensureAI('recipe'))
}

/* ------------------------------------------------------------------ */
/* Entry points used by the UI                                           */
/* ------------------------------------------------------------------ */

export async function importFromUrl(url: string, foods: Food[]): Promise<ImportedRecipe> {
  if (getProState().pro && !(await aiAllowed())) throw new Error('AI import needs your OK to send the recipe to Anthropic. You can paste the ingredients instead.')
  const viaCloud = await callImportFunction({ url }, foods)
  if (viaCloud) return viaCloud
  throw new Error('Importing from a link needs sync to be switched on (Settings). You can paste the ingredients instead.')
}

/** Pasted text: Claude for Pro, otherwise the on-device parser. */
export async function importFromText(text: string, foods: Food[]): Promise<ImportedRecipe> {
  if (await aiAllowed()) {
    const viaCloud = await callImportFunction({ text }, foods)
    if (viaCloud) return viaCloud
  }
  const lines = text.split('\n').map((l) => l.replace(/^[-*•\s]+/, '').trim()).filter(Boolean)
  const looksLikeTitle = lines.length > 1 && !/\d/.test(lines[0])
  return {
    name: looksLikeTitle ? lines[0] : 'New recipe',
    ingredients: parseIngredients(looksLikeTitle ? lines.slice(1) : lines, foods),
    method: 'text',
  }
}
