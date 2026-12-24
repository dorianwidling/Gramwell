// Plant protein helpers: the protein score, the complete-protein (amino acid) check, and the gap closer.
import type { Diet, Food, LogEntry, Macros, Recipe } from './types'
import { BUILTIN_FOODS } from './builtinFoods'
import { canSuggest, eatsEggsAndDairy } from './plantRules'

export { isAnimalFlesh, isPlantBased, canSuggest, eatsEggsAndDairy } from './plantRules'

/* ---------- Protein per 100 kcal ---------- */

/** Grams of protein per 100 kcal. Plant foods worth building a day around score 8 or more. */
export function proteinScore(m: Pick<Macros, 'kcal' | 'protein'>): number | null {
  if (!m.kcal || m.kcal < 5) return null
  return (m.protein * 100) / m.kcal
}

export function scoreLabel(score: number | null): { text: string; tone: 'top' | 'good' | 'none' } {
  if (score === null) return { text: '', tone: 'none' }
  const t = `${score >= 10 ? Math.round(score) : score.toFixed(1)} g/100 kcal`
  return { text: t, tone: score >= 10 ? 'top' : score >= 6 ? 'good' : 'none' }
}

/* ---------- Amino acids ---------- */

/**
 * The two amino acids plant diets run short on, in mg per gram of protein.
 * lys = lysine (low in grains, nuts, seitan); saa = methionine + cysteine (lower in beans and lentils).
 * Values are typical figures from USDA FoodData Central and the protein-quality literature.
 */
export interface Amino {
  lys: number
  saa: number
}
/** Adult requirement pattern (WHO/FAO/UNU 2007), mg per g of protein. */
export const AMINO_NEED: Amino = { lys: 45, saa: 22 }

const SOY: Amino = { lys: 63, saa: 27 }
const BEAN: Amino = { lys: 68, saa: 24 }
const WHEAT: Amino = { lys: 25, saa: 39 }
const DAIRY: Amino = { lys: 83, saa: 35 }
const VEG: Amino = { lys: 55, saa: 28 }

/** Exact profiles for the built-in foods. */
const BY_NAME: Record<string, Amino> = {
  'TVP (textured vegetable protein), dry': SOY, 'Soy protein isolate': { lys: 63, saa: 26 }, 'Pea protein isolate': { lys: 72, saa: 20 },
  'Vital wheat gluten': { lys: 17, saa: 37 }, Seitan: { lys: 17, saa: 37 }, 'Plant-based mince (soy or pea)': { lys: 66, saa: 23 },
  'Tofu, firm': SOY, 'Silken tofu': SOY, 'Smoked tofu': SOY, Tempeh: { lys: 58, saa: 27 }, 'Edamame, shelled': SOY,
  'Soybeans, cooked': SOY, 'Soy milk, unsweetened': SOY, 'Soy yogurt, plain': SOY, 'Pea milk, unsweetened': { lys: 72, saa: 20 },
  'Nutritional yeast': { lys: 76, saa: 25 }, 'Spirulina, dried': { lys: 50, saa: 25 },
  'Lentils, dry': { lys: 70, saa: 21 }, 'Lentils, cooked': { lys: 70, saa: 21 }, 'Red lentils, dry': { lys: 70, saa: 21 },
  'Red lentil pasta, dry': { lys: 70, saa: 21 }, 'Split peas, dry': { lys: 72, saa: 22 }, 'Peas, frozen': { lys: 72, saa: 22 },
  'Chickpeas, canned, drained': { lys: 67, saa: 26 }, 'Chickpeas, dry': { lys: 67, saa: 26 }, 'Chickpea pasta, dry': { lys: 67, saa: 26 },
  Hummus: { lys: 55, saa: 30 }, 'Black beans, canned, drained': BEAN, 'Black beans, dry': BEAN, 'Kidney beans, canned, drained': BEAN,
  'Pinto beans, canned, drained': BEAN, 'White beans, canned, drained': BEAN,
  'Peanut butter': { lys: 36, saa: 25 }, Peanuts: { lys: 36, saa: 25 }, 'Peanut butter powder': { lys: 36, saa: 25 },
  Almonds: { lys: 27, saa: 21 }, 'Almond butter': { lys: 27, saa: 21 }, 'Almond flour': { lys: 27, saa: 21 },
  Cashews: { lys: 47, saa: 40 }, Walnuts: { lys: 27, saa: 33 }, 'Pumpkin seeds': { lys: 41, saa: 38 },
  'Hemp seeds, hulled': { lys: 41, saa: 42 }, 'Chia seeds': { lys: 47, saa: 40 }, 'Flax seeds, ground': { lys: 41, saa: 35 },
  'Sunflower seeds': { lys: 37, saa: 40 }, 'Sesame seeds': { lys: 30, saa: 50 }, Tahini: { lys: 30, saa: 50 },
  'Quinoa, dry': { lys: 54, saa: 36 }, 'Quinoa, cooked': { lys: 54, saa: 36 }, 'Buckwheat groats, dry': { lys: 52, saa: 38 },
  'Rolled oats, dry': { lys: 42, saa: 39 }, Granola: { lys: 40, saa: 38 },
  'Rice, white, dry': { lys: 37, saa: 42 }, 'Rice, white, cooked': { lys: 37, saa: 42 }, 'Rice, brown, dry': { lys: 38, saa: 40 },
  'Rice, brown, cooked': { lys: 38, saa: 40 }, 'Rice noodles, dry': { lys: 37, saa: 42 }, 'Rice cakes': { lys: 37, saa: 42 },
  'Pasta, dry': WHEAT, 'Pasta, cooked': WHEAT, 'Bread, whole wheat': WHEAT, 'Bread, white': WHEAT, 'Sourdough bread': WHEAT,
  'Tortilla, flour': WHEAT, 'Bagel, plain': WHEAT, 'All-purpose flour': WHEAT, 'Whole wheat flour': WHEAT, 'Whole wheat pita': WHEAT,
  'Bulgur, dry': { lys: 28, saa: 38 }, 'Tortilla, corn': { lys: 28, saa: 40 }, 'Corn kernels': { lys: 38, saa: 40 },
  'Corn flakes': { lys: 28, saa: 40 }, 'Popcorn, air popped': { lys: 28, saa: 40 },
  'Potato, raw': { lys: 60, saa: 30 }, 'Sweet potato, raw': { lys: 45, saa: 30 }, Mushrooms: { lys: 50, saa: 25 },
  'Miso paste': SOY, 'Soy sauce': SOY,
  'Egg, whole, raw': { lys: 72, saa: 54 }, 'Egg white, raw': { lys: 68, saa: 60 }, 'Egg yolk, raw': { lys: 74, saa: 45 },
  'Greek yogurt, plain, nonfat': DAIRY, 'Greek yogurt, plain, 2%': DAIRY, 'Greek yogurt, plain, whole': DAIRY, 'Skyr, plain': DAIRY,
  'Cottage cheese, 2%': DAIRY, 'Milk, whole': DAIRY, 'Milk, 2%': DAIRY, 'Milk, skim': DAIRY, 'Cheddar cheese': DAIRY,
  'Mozzarella, part skim': DAIRY, 'Parmesan, grated': DAIRY, Feta: DAIRY, 'Whey protein powder': { lys: 95, saa: 45 },
}

/** Best guess for foods we don't have exact data for (your own foods, barcodes), from the name. */
const KEYWORDS: [RegExp, Amino][] = [
  [/seitan|gluten|wheat protein/i, { lys: 17, saa: 37 }],
  [/\b(tofu|tempeh|soy|soya|edamame|tvp|miso|natto)\b/i, SOY],
  [/\bpea protein|\bpea milk|split pea|\bpeas?\b/i, { lys: 72, saa: 21 }],
  [/lentil/i, { lys: 70, saa: 21 }],
  [/chickpea|hummus|garbanzo|falafel/i, { lys: 64, saa: 27 }],
  [/\bbeans?\b|black bean|kidney|pinto|cannellini|borlotti/i, BEAN],
  [/peanut/i, { lys: 36, saa: 25 }],
  [/almond|walnut|pecan|hazelnut|macadamia|pistachio|cashew|\bnuts?\b/i, { lys: 32, saa: 28 }],
  [/hemp|chia|flax|pumpkin seed|sunflower|sesame|tahini|\bseeds?\b/i, { lys: 38, saa: 40 }],
  [/quinoa|buckwheat|amaranth/i, { lys: 53, saa: 37 }],
  [/\boat|porridge|muesli|granola/i, { lys: 42, saa: 39 }],
  [/\brice\b/i, { lys: 37, saa: 42 }],
  [/bread|pasta|spaghetti|noodle|tortilla|wrap|bagel|pita|couscous|bulgur|cracker|cereal|flour/i, WHEAT],
  [/corn|maize|polenta/i, { lys: 28, saa: 40 }],
  [/nutritional yeast|yeast flake/i, { lys: 76, saa: 25 }],
  [/yog(h)?urt|skyr|milk|cheese|whey|casein|quark/i, DAIRY],
  [/\begg/i, { lys: 72, saa: 54 }],
  [/broccoli|spinach|kale|mushroom|potato|vegetable|veg\b|salad/i, VEG],
]

export function aminoFor(name: string): Amino | null {
  return BY_NAME[name] ?? KEYWORDS.find(([re]) => re.test(name))?.[1] ?? null
}

/** Protein-weighted amino profile of a list of ingredients. */
export function aminoOfIngredients(items: { name: string; grams: number; per100: Macros }[]): Amino | null {
  let p = 0
  let lys = 0
  let saa = 0
  for (const it of items) {
    const a = aminoFor(it.name)
    const prot = (it.per100.protein * it.grams) / 100
    if (!a || prot <= 0) continue
    p += prot
    lys += a.lys * prot
    saa += a.saa * prot
  }
  return p > 0 ? { lys: lys / p, saa: saa / p } : null
}

export interface AminoDay {
  /** protein (g) the check could account for */
  known: number
  /** protein (g) from foods with no amino data */
  unknown: number
  /** share of the requirement met, 1 = exactly enough per gram of protein */
  lys: number
  saa: number
  complete: boolean
  limiting?: 'lys' | 'saa'
}

/** Is today's protein "complete"? Compares the day's mix against the WHO pattern. */
export function aminoDay(logs: LogEntry[], recipeById: (id: string) => Recipe | undefined, libraryAmino: (id: string) => Amino | null): AminoDay | null {
  let known = 0
  let unknown = 0
  let lys = 0
  let saa = 0
  for (const l of logs) {
    const prot = (l.per100.protein * l.grams) / 100
    if (prot <= 0) continue
    let a: Amino | null = null
    if (l.refKind === 'recipe' && l.refId) {
      const r = recipeById(l.refId)
      a = r ? aminoOfIngredients(r.ingredients) : libraryAmino(l.refId)
    }
    a ??= aminoFor(l.name.replace(/^≈\s*/, ''))
    if (!a) {
      unknown += prot
      continue
    }
    known += prot
    lys += a.lys * prot
    saa += a.saa * prot
  }
  if (known < 5) return null
  const L = lys / known / AMINO_NEED.lys
  const S = saa / known / AMINO_NEED.saa
  const complete = L >= 1 && S >= 1
  return { known, unknown, lys: L, saa: S, complete, limiting: complete ? undefined : L < S ? 'lys' : 'saa' }
}

export const LIMITING_TIP: Record<'lys' | 'saa', string> = {
  lys: 'Low on lysine. Add beans, lentils, tofu, tempeh, edamame or pea protein.',
  saa: 'Low on methionine. Add whole grains, oats, seeds, nuts or nutritional yeast.',
}

/* ---------- Diet filters ---------- */

const GLUTEN = /seitan|gluten|wheat|bread|pasta, |bagel|pita|tortilla, flour|flour|bulgur|couscous|granola|beer/i
const NUTS = /almond|walnut|cashew|peanut|pecan|hazelnut|pistachio/i
const SOY_RE = /tofu|tempeh|soy|edamame|tvp|miso/i

/**
 * Whether Gramwell may suggest this food to the person, given their food preferences (Settings).
 * Meat, poultry, fish and seafood are never suggested. Eggs, dairy and honey only when they chose Vegetarian.
 */
export function fitsDiet(name: string, diet?: Diet, plantBased?: boolean): boolean {
  const tags = diet?.tags ?? []
  // plantBased: known from the ingredients (built-in recipes), which beats guessing from a name like "Seitan steaks".
  if (plantBased === false && !eatsEggsAndDairy(tags)) return false
  if (plantBased !== true && !canSuggest(name, tags)) return false
  if (tags.includes('Gluten-free') && GLUTEN.test(name)) return false
  if (tags.includes('Nut allergy') && NUTS.test(name)) return false
  if (tags.includes('Soy-free') && SOY_RE.test(name)) return false
  return true
}

// Ingredient lists are written freely ("whole wheat spaghetti", "tamari"), so these cast a wider net than the ones above.
// Leaving out a recipe that would have been fine is better than suggesting one that isn't.
const GLUTEN_IN = /seitan|gluten|wheat|bread|toast|pasta|spaghetti|penne|noodle|ramen|udon|orzo|bagel|bun\b|buns\b|pita|naan|tortilla|wrap|flour|bulgur|couscous|barley|\brye\b|\boats?\b|granola|muesli|panko|crumb|cracker|soy sauce|beer|\bmiso\b/i
const NUTS_IN = /almond|walnut|cashew|peanut|pecan|hazelnut|pistachio|macadamia|brazil|\bnuts?\b|praline|marzipan|satay/i
const SOY_IN = /tofu|tempeh|soy|edamame|\btvp\b|textured vegetable|miso|tamari/i

/** Whether every ingredient is all right for the allergies and intolerances set in Settings. */
export function ingredientsFit(names: string[], diet?: Diet): boolean {
  const tags = diet?.tags ?? []
  const has = (re: RegExp) => names.some((n) => re.test(n))
  return !(tags.includes('Gluten-free') && has(GLUTEN_IN)) && !(tags.includes('Nut allergy') && has(NUTS_IN)) && !(tags.includes('Soy-free') && has(SOY_IN))
}

/* ---------- Protein gap closer ---------- */

export interface GapOption {
  key: string
  name: string
  grams: number
  /** how it's shown, e.g. "1 scoop" or "1 serving" */
  amount: string
  per100: Macros
  protein: number
  kcal: number
  refKind: 'food' | 'recipe'
  refId?: string
  /** true when one portion closes the whole gap */
  closes: boolean
}

/** Sensible single-sitting maximums, so suggestions stay realistic. */
function maxPortion(f: Food): number {
  const n = f.name
  if (/protein isolate|whey|spirulina|nutritional yeast|peanut butter powder/i.test(n)) return 40
  if (/seeds|tahini|butter|nuts|almond|walnut|cashew|peanut/i.test(n)) return 40
  if (/dry/i.test(n)) return 100
  if (/milk|yog/i.test(n)) return 350
  return 250
}

function portionText(f: Food, grams: number): string {
  const p = f.portions?.find((x) => Math.abs(x.grams - grams) / x.grams < 0.08)
  return p ? p.label : `${Math.round(grams)} g`
}

/**
 * Plant foods and recipes that close today's protein gap for the fewest calories.
 * Foods you've logged before get a small nudge up so suggestions feel familiar.
 */
export function closeTheGap(opts: {
  gap: number
  kcalLeft: number
  foods: Food[]
  library: { id: string; name: string; servingGrams: number; per100: Macros; plantBased?: boolean; ingredients?: string[] }[]
  diet?: Diet
}): GapOption[] {
  const { gap, kcalLeft, foods, library, diet } = opts
  if (gap < 3) return []
  const seen = new Set<string>()
  const candidates: GapOption[] = []

  const pool = [...foods.filter((f) => f.lastUsedAt || f.favorite), ...BUILTIN_FOODS]
  for (const f of pool) {
    if (seen.has(f.name) || f.per100.protein < 8 || !fitsDiet(f.name, diet)) continue
    seen.add(f.name)
    // Round to a friendly amount: a listed portion when it's close, else 5 g steps.
    let grams = Math.min(maxPortion(f), (gap * 100) / f.per100.protein)
    const portion = f.portions?.find((p) => p.grams >= grams * 0.85 && p.grams <= grams * 1.15)
    grams = portion ? portion.grams : Math.max(10, Math.round(grams / 5) * 5)
    const protein = (f.per100.protein * grams) / 100
    const kcal = (f.per100.kcal * grams) / 100
    candidates.push({
      key: `f-${f.id}`,
      name: f.name,
      grams,
      amount: portionText(f, grams),
      per100: f.per100,
      protein,
      kcal,
      refKind: 'food',
      refId: f.source === 'builtin' ? undefined : f.id,
      closes: protein >= gap - 2,
    })
  }
  for (const r of library) {
    if (!fitsDiet(r.name, diet, r.plantBased) || !ingredientsFit(r.ingredients ?? [], diet)) continue
    if (r.plantBased === false && diet?.tags.includes('Dairy-free')) continue
    const protein = (r.per100.protein * r.servingGrams) / 100
    const kcal = (r.per100.kcal * r.servingGrams) / 100
    if (protein < 10) continue
    candidates.push({ key: `r-${r.id}`, name: r.name, grams: r.servingGrams, amount: '1 serving', per100: r.per100, protein, kcal, refKind: 'recipe', refId: r.id, closes: protein >= gap - 2 })
  }

  const familiar = new Set(foods.filter((f) => f.lastUsedAt).map((f) => f.name))
  const room = kcalLeft > 0 ? kcalLeft : 0
  // Cost = calories per gram of protein delivered toward the gap.
  const cost = (o: GapOption) => {
    const useful = Math.min(o.protein, gap)
    let c = o.kcal / Math.max(1, useful)
    if (o.kcal > room + 50) c *= 1.6 // goes over your calories
    if (!o.closes) c *= 1.15 // only part of the way
    if (familiar.has(o.name)) c *= 0.9
    return c
  }
  candidates.sort((a, b) => cost(a) - cost(b))

  // Keep the list varied: no more than one protein powder.
  const out: GapOption[] = []
  let powders = 0
  for (const c of candidates) {
    const powder = /isolate|whey|powder/i.test(c.name)
    if (powder && powders >= 1) continue
    if (powder) powders++
    out.push(c)
    if (out.length === 5) break
  }
  return out
}

/* ---------- What the AI is told ---------- */

/**
 * The diet line sent to the AI ideas and coach. Always spelled out, so the AI never falls back to meat or fish
 * when someone skipped the question ("Mostly plants" and no answer both mean plant-based only).
 */
export function dietForAI(diet?: Diet): string {
  const tags = diet?.tags ?? []
  const base = eatsEggsAndDairy(tags)
    ? 'Vegetarian: no meat, poultry, fish or seafood; eggs and dairy are fine'
    : 'Plant-based (vegan): no meat, poultry, fish, seafood, eggs, dairy or honey'
  const rest = tags.filter((t) => t !== 'Vegan' && t !== 'Vegetarian')
  return [base, ...rest, diet?.note?.trim()].filter(Boolean).join('; ')
}

/** Recent foods worth mentioning to the AI: only ones Gramwell would suggest, so it isn't steered toward anything else. */
export function suggestableNames(names: string[], diet?: Diet): string[] {
  return names.filter((n) => fitsDiet(n, diet))
}
