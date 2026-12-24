// Finding a recipe: one list of the published recipes, the built-in ones and the person's own,
// with search, quick filters and sorting. Used by the Recipes screen.
import { recipeTotalWeight, scale, sumItems } from './nutrition'
import { eatsEggsAndDairy } from './plant'
import type { FeedRecipe } from './recipeFeed'
import type { Diet, Macros, Recipe } from './types'
import type { LibraryRecipe } from './veganRecipes'

export type Found = {
  id: string
  name: string
  /** undefined for the person's own recipes with no servings set */
  perServing?: Macros
  minutes?: number
  /** everything it can be found by, tidied */
  title: string
  haystack: string
} & ({ kind: 'feed'; recipe: FeedRecipe } | { kind: 'library'; recipe: LibraryRecipe } | { kind: 'mine'; recipe: Recipe })

export const FILTERS = [
  { id: 'protein', label: '30g+ protein', test: (r: Found) => !!r.perServing && Math.round(r.perServing.protein) >= 30 },
  { id: 'quick', label: '20 min or less', test: (r: Found) => !!r.minutes && r.minutes <= 20 },
  { id: 'light', label: 'Under 400 kcal', test: (r: Found) => !!r.perServing && r.perServing.kcal < 400 },
] as const
export type FilterId = (typeof FILTERS)[number]['id']

const density = (r: Found) => (r.perServing?.kcal ? r.perServing.protein / r.perServing.kcal : 0)
export const SORTS = [
  { id: 'best', label: 'Best match' },
  { id: 'protein', label: 'Most protein', by: (r: Found) => -(r.perServing?.protein ?? 0) },
  { id: 'density', label: 'Protein per calorie', by: (r: Found) => -density(r) },
  { id: 'quick', label: 'Quickest', by: (r: Found) => r.minutes || Infinity },
  { id: 'light', label: 'Fewest calories', by: (r: Found) => r.perServing?.kcal ?? Infinity },
] as const
export type SortId = (typeof SORTS)[number]['id']

/** Lowercase words without accents or punctuation, with a space before each so a search can match word starts. */
const tidy = (...parts: string[]) => ' ' + parts.join(' ').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

/** The published recipes this person should see: ones with eggs or dairy only for vegetarians. */
export const feedFor = (feed: FeedRecipe[], diet: Diet) => feed.filter((r) => r.plantBased || eatsEggsAndDairy(diet.tags))

/** Everything searchable, newest published first, then built-in, then their own. */
export function findable(feed: FeedRecipe[], library: LibraryRecipe[], mine: Recipe[]): Found[] {
  return [
    ...feed.map((r): Found => ({ kind: 'feed', recipe: r, id: r.id, name: r.name, perServing: r.perServing, minutes: r.minutes || undefined, title: tidy(r.name), haystack: tidy(r.name, ...r.tags, ...r.ingredients.map((i) => i.name)) })),
    ...library.map((r): Found => ({ kind: 'library', recipe: r, id: r.id, name: r.name, perServing: r.perServing, minutes: r.minutes, title: tidy(r.name), haystack: tidy(r.name, ...r.ingredients.map((i) => i.name)) })),
    ...mine.map((r): Found => ({
      kind: 'mine',
      recipe: r,
      id: r.id,
      name: r.name,
      perServing: r.servings && recipeTotalWeight(r) ? scale(sumItems(r.ingredients), 1 / r.servings) : undefined,
      title: tidy(r.name),
      haystack: tidy(r.name, ...r.ingredients.map((i) => i.name)),
    })),
  ]
}

export function findRecipes(all: Found[], q: string, filters: readonly FilterId[], sort: SortId): Found[] {
  // "chickpeas" also finds "chickpea".
  const words = tidy(q).split(' ').filter(Boolean).map((w) => ' ' + (w.length > 3 ? w.replace(/s$/, '') : w))
  const hits = all.filter((r) => words.every((w) => r.haystack.includes(w)) && FILTERS.every((f) => !filters.includes(f.id) || f.test(r)))
  const by = SORTS.find((s) => s.id === sort)
  // Best match: recipes named after the search come before ones that only contain it.
  const rank = by && 'by' in by ? by.by : (r: Found) => (words.every((w) => r.title.includes(w)) ? 0 : 1)
  return hits
    .map((r) => ({ r, k: rank(r) }))
    .sort((a, b) => (a.k === b.k ? 0 : a.k - b.k))
    .map((x) => x.r)
}
