import type { Food, RecipeIngredient } from './types.ts'
import { ZERO } from './nutrition.ts'

const UNICODE_FRACTIONS: Record<string, string> = {
  '½': ' 1/2', '⅓': ' 1/3', '⅔': ' 2/3', '¼': ' 1/4', '¾': ' 3/4', '⅕': ' 1/5', '⅛': ' 1/8', '⅜': ' 3/8', '⅝': ' 5/8', '⅞': ' 7/8',
}

const MASS: Record<string, number> = {
  g: 1, gram: 1, grams: 1, gr: 1, kg: 1000, kilogram: 1000, kilograms: 1000, mg: 0.001,
  oz: 28.3495, ounce: 28.3495, ounces: 28.3495, lb: 453.592, lbs: 453.592, pound: 453.592, pounds: 453.592,
}
const VOLUME_ML: Record<string, number> = {
  ml: 1, milliliter: 1, milliliters: 1, millilitre: 1, millilitres: 1, l: 1000, liter: 1000, liters: 1000, litre: 1000, litres: 1000,
  cup: 240, cups: 240, c: 240, tbsp: 15, tablespoon: 15, tablespoons: 15, tbs: 15, tbl: 15, T: 15,
  tsp: 5, teaspoon: 5, teaspoons: 5, t: 5, 'fl oz': 29.57, pint: 473, pints: 473, quart: 946, quarts: 946,
  pinch: 0.3, dash: 0.6,
}
const COUNT_WORDS = ['clove', 'cloves', 'slice', 'slices', 'can', 'cans', 'stalk', 'stalks', 'scoop', 'scoops', 'large', 'medium', 'small', 'whole', 'piece', 'pieces', 'fillet', 'fillets', 'breast', 'breasts', 'thigh', 'thighs', 'square', 'squares', 'date', 'dates']

const STOP = new Set(['fresh', 'freshly', 'chopped', 'diced', 'minced', 'sliced', 'large', 'medium', 'small', 'finely', 'roughly', 'to', 'taste', 'of', 'and', 'or', 'the', 'a', 'for', 'about', 'cup', 'cups', 'organic', 'optional', 'packed', 'softened', 'melted', 'cold', 'warm', 'room', 'temperature', 'divided', 'plus', 'more', 'extra', 'ground', 'peeled', 'boneless', 'skinless', 'grated', 'shredded', 'whole'])

function parseNumber(s: string): number | undefined {
  s = s.trim()
  if (!s) return undefined
  // "1 1/2", "1/2", "1.5", "1-2" (use the first of a range)
  const range = s.split(/\s*(?:-|–|to)\s*/)[0]
  const parts = range.split(/\s+/)
  let total = 0
  for (const p of parts) {
    if (/^\d+\/\d+$/.test(p)) {
      const [a, b] = p.split('/').map(Number)
      total += a / b
    } else if (/^\d*[.,]?\d+$/.test(p)) {
      total += parseFloat(p.replace(',', '.'))
    } else return total || undefined
  }
  return total || undefined
}

export interface ParsedLine {
  quantity?: number
  unit?: string
  grams?: number
  name: string
}

export function parseLine(raw: string): ParsedLine {
  let s = raw
  for (const [k, v] of Object.entries(UNICODE_FRACTIONS)) s = s.split(k).join(v)
  s = s.replace(/\s+/g, ' ').trim()

  // Explicit metric weight anywhere wins: "(300g)", "300 grams"
  const explicitG = s.match(/(\d+(?:[.,]\d+)?)\s*(kg|g|grams?|gr)\b/i)
  let grams: number | undefined
  if (explicitG) grams = parseFloat(explicitG[1].replace(',', '.')) * (explicitG[2].toLowerCase() === 'kg' ? 1000 : 1)

  const m = s.match(/^((?:\d+\s+)?\d*[.,]?\d+(?:\/\d+)?(?:\s*(?:-|–|to)\s*\d*[.,]?\d+(?:\/\d+)?)?)\s*(.*)$/)
  let quantity: number | undefined
  let rest = s
  if (m) {
    quantity = parseNumber(m[1])
    rest = m[2]
  }
  let unit: string | undefined
  const unitMatch = rest.match(/^(fl oz|[a-zA-Z]+)\.?\s+(.*)$/)
  if (unitMatch) {
    const u = unitMatch[1]
    const lower = u.toLowerCase()
    if (lower in MASS || u in VOLUME_ML || lower in VOLUME_ML || COUNT_WORDS.includes(lower)) {
      unit = lower in MASS || lower in VOLUME_ML ? lower : u in VOLUME_ML ? u : lower
      rest = unitMatch[2]
    }
  }
  if (grams === undefined && quantity !== undefined && unit && unit.toLowerCase() in MASS) {
    grams = quantity * MASS[unit.toLowerCase()]
  }
  const name = rest
    .replace(/\([^)]*\)/g, ' ')
    .replace(/^of\s+/i, '')
    .split(',')[0]
    .replace(/\s+/g, ' ')
    .trim()
  return { quantity, unit, grams, name: name || raw.trim() }
}

function tokens(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t && !STOP.has(t))
    .map((t) => (t.length > 3 && t.endsWith('es') && !t.endsWith('ses') ? t.slice(0, -2) : t.length > 3 && t.endsWith('s') ? t.slice(0, -1) : t))
}

export function matchScore(query: string, food: Food): number {
  const q = tokens(query)
  if (!q.length) return 0
  const nameTokens = tokens(food.name + ' ' + (food.brand ?? ''))
  const head = tokens(food.name.split(',')[0])
  let hit = 0
  for (const t of q) if (nameTokens.some((n) => n === t || (t.length > 4 && n.startsWith(t)))) hit++
  let score = hit / q.length
  // prefer foods whose main name is fully covered by the query
  const headHit = head.filter((h) => q.includes(h)).length / Math.max(1, head.length)
  score = score * 0.7 + headHit * 0.3
  // shorter names are usually the generic version
  score -= nameTokens.length * 0.005
  if (food.source === 'custom') score += 0.03
  return score
}

export function bestMatch(query: string, foods: Food[]): { food: Food; score: number } | undefined {
  let best: { food: Food; score: number } | undefined
  for (const f of foods) {
    const s = matchScore(query, f)
    if (!best || s > best.score) best = { food: f, score: s }
  }
  return best && best.score >= 0.45 ? best : undefined
}

export function gramsFor(p: ParsedLine, food?: Food): { grams: number; confident: boolean } {
  if (p.grams !== undefined) return { grams: p.grams, confident: true }
  const q = p.quantity ?? 1
  const unit = p.unit
  if (unit && (unit in VOLUME_ML || unit.toLowerCase() in VOLUME_ML)) {
    const ml = q * (VOLUME_ML[unit] ?? VOLUME_ML[unit.toLowerCase()])
    // portion with matching label is more accurate than density
    const portion = food?.portions?.find((pt) => pt.label.toLowerCase().includes(normUnit(unit)))
    if (portion) {
      // "1/2 cup=40" → 80 g per cup
      const portionQty = parseLine(portion.label).quantity ?? 1
      const perUnitMl = VOLUME_ML[normUnit(unit)] ?? 1
      return { grams: (ml / perUnitMl) * (portion.grams / portionQty), confident: true }
    }
    return { grams: ml * (food?.density ?? 1), confident: !!food?.density }
  }
  // counts: "2 eggs", "3 cloves garlic", "1 medium onion"
  if (food?.portions?.length) {
    const u = unit?.toLowerCase().replace(/s$/, '')
    const portion = (u && food.portions.find((pt) => pt.label.toLowerCase().includes(u))) || food.portions[0]
    const portionQty = parseLine(portion.label).quantity ?? 1
    return { grams: (q * portion.grams) / portionQty, confident: !u || portion.label.toLowerCase().includes(u) }
  }
  return { grams: q * 100, confident: false }
}

function normUnit(u: string): string {
  const l = u === 'T' ? 'tbsp' : u === 't' ? 'tsp' : u.toLowerCase()
  if (l.startsWith('tablespoon') || l === 'tbs' || l === 'tbl') return 'tbsp'
  if (l.startsWith('teaspoon')) return 'tsp'
  if (l === 'cups' || l === 'c') return 'cup'
  return l
}

/** Turn recipe lines into ingredients using the local food list. AI can refine later. */
export function parseIngredients(lines: string[], foods: Food[]): RecipeIngredient[] {
  return lines
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const p = parseLine(line)
      const match = bestMatch(p.name, foods)
      const { grams, confident } = gramsFor(p, match?.food)
      return {
        key: crypto.randomUUID(),
        original: line,
        name: match ? match.food.name : p.name,
        grams: Math.round(grams * 10) / 10,
        per100: match ? match.food.per100 : { ...ZERO },
        foodId: match?.food.id,
        confidence: match && confident && match.score > 0.7 ? 'high' : 'low',
        note: match ? undefined : 'No match yet. Tap to choose a food.',
      }
    })
}
