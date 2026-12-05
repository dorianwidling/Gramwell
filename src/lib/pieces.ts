// Counting instead of weighing: "3 nuggets" rather than "60 g".
import type { Food } from './types'

const NOT_A_PIECE = /^(cup|tbsp|tsp|tablespoon|teaspoon|oz|ounce|lb|g|ml|serving|scoop|can|pack|packet|glass|block|bag|bottle|jar|portion|handful|pinch|whole recipe)\b/i

/** What one piece of this food is, if it's something you'd count: set on the food, or read from a "1 egg"-style portion. */
export function pieceOf(f: Pick<Food, 'piece' | 'portions'>): { grams: number; name: string } | null {
  if (f.piece && f.piece.grams > 0) return { grams: f.piece.grams, name: f.piece.name?.trim() || 'piece' }
  for (const p of f.portions ?? []) {
    const m = p.label.trim().match(/^1 (.+)$/)
    if (m && p.grams > 0 && !NOT_A_PIECE.test(m[1]) && !/\d/.test(m[1])) return { grams: p.grams, name: m[1] }
  }
  return null
}

/** "1 nugget", "3 nuggets", "2.5 dumplings" */
export function countLabel(n: number, name: string): string {
  const num = Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10)
  return `${num} ${n === 1 ? name : plural(name)}`
}

function plural(name: string): string {
  // Pluralise the last word: "medium apple" -> "medium apples", "slice" -> "slices".
  return name.replace(/(\w+)$/, (w) => {
    if (/(s|x|z|ch|sh)$/i.test(w)) return w + 'es'
    if (/[^aeiou]y$/i.test(w)) return w.slice(0, -1) + 'ies'
    return w + 's'
  })
}
