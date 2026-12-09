import type { Food, Macros, Portion } from './types'
import { isAnimalFlesh } from './plantRules'

/** Gramwell's food search is plant-only: products named as meat, poultry, fish or seafood are left out. */
const plantOnly = (foods: Food[]) => foods.filter((f) => !isAnimalFlesh(f.name))

const FIELDS = 'code,product_name,product_name_en,generic_name,brands,nutriments,serving_size,serving_quantity,quantity'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type OffProduct = Record<string, any>

function num(v: unknown): number | undefined {
  const n = typeof v === 'string' ? parseFloat(v) : typeof v === 'number' ? v : NaN
  return isFinite(n) ? n : undefined
}

function macrosFrom(n: OffProduct | undefined): Macros | undefined {
  if (!n) return undefined
  let kcal = num(n['energy-kcal_100g'])
  if (kcal === undefined) {
    const kj = num(n['energy_100g']) ?? num(n['energy-kj_100g'])
    if (kj !== undefined) kcal = kj / 4.184
  }
  const protein = num(n['proteins_100g'])
  const carbs = num(n['carbohydrates_100g'])
  const fat = num(n['fat_100g'])
  if (kcal === undefined && protein === undefined && carbs === undefined && fat === undefined) return undefined
  return {
    kcal: kcal ?? (protein ?? 0) * 4 + (carbs ?? 0) * 4 + (fat ?? 0) * 9,
    protein: protein ?? 0,
    carbs: carbs ?? 0,
    fat: fat ?? 0,
    fiber: num(n['fiber_100g']) ?? 0,
    sugar: num(n['sugars_100g']) ?? 0,
    satFat: num(n['saturated-fat_100g']) ?? 0,
  }
}

export function offToFood(p: OffProduct): Food | undefined {
  const per100 = macrosFrom(p.nutriments)
  const name: string = p.product_name_en || p.product_name || p.generic_name || ''
  if (!per100 || !name.trim()) return undefined
  const brand = Array.isArray(p.brands) ? p.brands[0] : String(p.brands ?? '').split(',')[0]
  const portions: Portion[] = []
  const sq = num(p.serving_quantity)
  if (sq && sq > 0) portions.push({ label: p.serving_size ? `1 serving (${p.serving_size})` : '1 serving', grams: sq })
  const code = String(p.code ?? '')
  return {
    id: code ? `off-${code}` : `off-${crypto.randomUUID()}`,
    name: name.trim(),
    brand: brand?.trim() || undefined,
    barcode: code || undefined,
    per100,
    portions,
    source: 'off',
    updatedAt: Date.now(),
  }
}

export async function lookupBarcode(code: string): Promise<Food | undefined> {
  const clean = code.replace(/\D/g, '')
  const res = await fetch(`https://world.openfoodfacts.org/api/v2/product/${clean}.json?fields=${FIELDS}`)
  if (!res.ok) {
    if (res.status === 404) return undefined
    throw new Error(`Open Food Facts returned ${res.status}`)
  }
  const data = await res.json()
  if (data.status !== 1 && !data.product) return undefined
  return offToFood({ code: clean, ...data.product })
}

export async function searchProducts(query: string, signal?: AbortSignal): Promise<Food[]> {
  const q = encodeURIComponent(query)
  try {
    const res = await fetch(`https://search.openfoodfacts.org/search?q=${q}&page_size=25&fields=${FIELDS}`, { signal })
    if (res.ok) {
      const data = await res.json()
      const hits: OffProduct[] = data.hits ?? []
      const foods = plantOnly(hits.map(offToFood).filter(Boolean) as Food[])
      if (foods.length) return foods
    }
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e
  }
  const res = await fetch(
    `https://world.openfoodfacts.org/cgi/search.pl?search_terms=${q}&search_simple=1&action=process&json=1&page_size=25&fields=${FIELDS}`,
    { signal },
  )
  if (!res.ok) throw new Error(`Open Food Facts returned ${res.status}`)
  const data = await res.json()
  return plantOnly(((data.products ?? []) as OffProduct[]).map(offToFood).filter(Boolean) as Food[])
}
