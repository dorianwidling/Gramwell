// Guards Gramwell's core promise: nothing it suggests is meat, poultry, fish or seafood,
// and nothing has eggs or dairy unless the person chose Vegetarian. Run with `npm test`.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { BUILTIN_FOODS } from './builtinFoods'
import { closeTheGap, dietForAI, fitsDiet, suggestableNames } from './plant'
import { canSuggest, eatsEggsAndDairy, isAnimalFlesh, isPlantBased } from './plantRules'
import { LIBRARY, MISSING } from './veganRecipes'
import type { Diet, Food } from './types'

const root = new URL('../../', import.meta.url)
const read = (path: string) => readFileSync(new URL(path, root), 'utf8')

/** The only built-in foods that aren't plant-based: offered to vegetarians, never to vegans. */
const VEGETARIAN_BUILTINS = [
  'Egg, whole, raw', 'Egg white, raw', 'Egg yolk, raw', 'Greek yogurt, plain, nonfat', 'Greek yogurt, plain, 2%', 'Greek yogurt, plain, whole',
  'Skyr, plain', 'Cottage cheese, 2%', 'Milk, whole', 'Milk, 2%', 'Milk, skim', 'Heavy cream', 'Sour cream', 'Butter', 'Cheddar cheese',
  'Mozzarella, part skim', 'Parmesan, grated', 'Feta', 'Cream cheese', 'Whey protein powder', 'Honey', 'Mayonnaise',
].sort()

const DIETS: { label: string; diet: Diet }[] = [
  { label: 'no answer / Mostly plants', diet: { tags: [] } },
  { label: 'Vegan', diet: { tags: ['Vegan'] } },
  { label: 'Vegetarian', diet: { tags: ['Vegetarian'] } },
  { label: 'Vegetarian, gluten-free', diet: { tags: ['Vegetarian', 'Gluten-free'] } },
]

/** Foods someone might have logged (barcode scans, AI meal photos, data from another app). */
const LOGGED_ANIMAL_FOODS = [
  'Grilled chicken breast', 'Chicken breast, cooked, skinless', 'Ground beef 90% lean, raw', 'Salmon, Atlantic, raw', 'Tuna, canned in water, drained',
  'Shrimp, raw', 'Bacon, raw', 'Turkey slices', 'Pork tenderloin, raw', 'Beef jerky', '≈ Grilled salmon fillet', 'Chicken broth', 'Protein bar (chicken)',
]

function userFood(name: string, protein: number, kcal: number): Food {
  return { id: name, name, per100: { kcal, protein, carbs: 0, fat: 5, fiber: 0 }, source: 'custom', updatedAt: 1, lastUsedAt: Date.now(), favorite: true } as Food
}

describe('plant rules', () => {
  it('the Supabase functions use an exact copy of the app rules', () => {
    expect(read('supabase/functions/_shared/plantRules.ts')).toBe(read('src/lib/plantRules.ts'))
  })

  it.each([
    'Grilled chicken breast', 'Chicken broth', 'Salmon fillet', 'Tuna, canned', 'Ground beef', 'Pork sausage', 'Shrimp', 'Bacon', 'Turkey breast',
    'Lamb chops', 'Anchovies', 'Gelatin', 'Beef stock', '≈ Fish tacos', 'Chicken fried rice', 'Tofu and chicken stir fry with soy sauce',
  ])('%s is animal flesh', (name) => {
    expect(isAnimalFlesh(name)).toBe(true)
    expect(isPlantBased(name)).toBe(false)
    expect(canSuggest(name, ['Vegetarian'])).toBe(false)
  })

  it.each([
    'Chickpeas, dry', 'Vegan chicken nuggets', 'Plant-based burger patty', 'Vegan sausage', 'Beyond Burger', 'Peanut butter', 'Oat milk',
    'Soy yogurt, plain', 'Coconut milk, canned', 'Vegetable broth', 'Eggplant', 'Butternut squash', 'Cream of tartar', 'Butter beans', 'Plant butter',
    'Vegan mayonnaise', 'Tofu, firm', 'Seitan', 'Hummus', 'Seitan steaks', 'Chickpea "tuna" sandwich',
  ])('%s is plant-based', (name) => {
    expect(isAnimalFlesh(name)).toBe(false)
    expect(isPlantBased(name)).toBe(true)
    expect(canSuggest(name, [])).toBe(true)
  })

  it.each(['Egg, whole, raw', 'Greek yogurt, plain, 2%', 'Whey protein powder', 'Honey', 'Cheddar cheese', 'Vegetarian omelette'])(
    '%s is vegetarian, not vegan',
    (name) => {
      expect(isAnimalFlesh(name)).toBe(false)
      expect(isPlantBased(name)).toBe(false)
      expect(canSuggest(name, ['Vegetarian'])).toBe(true)
      expect(canSuggest(name, ['Vegan'])).toBe(false)
      expect(canSuggest(name, [])).toBe(false)
    },
  )

  it('only Vegetarian unlocks eggs and dairy', () => {
    expect(eatsEggsAndDairy(['Vegetarian'])).toBe(true)
    expect(eatsEggsAndDairy('Vegetarian: no meat, poultry, fish or seafood; eggs and dairy are fine')).toBe(true)
    expect(eatsEggsAndDairy([])).toBe(false)
    expect(eatsEggsAndDairy('none given')).toBe(false)
    expect(eatsEggsAndDairy(['Vegan'])).toBe(false)
    expect(eatsEggsAndDairy(dietForAI({ tags: [] }))).toBe(false)
    expect(eatsEggsAndDairy(dietForAI({ tags: ['Vegetarian'] }))).toBe(true)
  })
})

describe('food database', () => {
  it('has no meat, poultry, fish or seafood', () => {
    expect(BUILTIN_FOODS.filter((f) => isAnimalFlesh(f.name)).map((f) => f.name)).toEqual([])
  })

  it('has no animal products except the known vegetarian staples', () => {
    expect(BUILTIN_FOODS.filter((f) => !isPlantBased(f.name)).map((f) => f.name).sort()).toEqual(VEGETARIAN_BUILTINS)
  })

  it('has no leftover data for foods that are not in it', () => {
    expect(read('src/lib/builtinFoods.ts')).not.toMatch(/chicken|beef|salmon|tuna|turkey|pork|shrimp|bacon|cod,/i)
  })
})

describe('built-in recipes', () => {
  it('every ingredient is in the food database', () => {
    expect(MISSING).toEqual([])
  })

  it.each(LIBRARY.map((r) => [r.name, r] as const))('%s is fully plant-based', (_, r) => {
    expect(isAnimalFlesh(r.name)).toBe(false)
    expect(r.ingredients.filter((i) => !isPlantBased(i.name)).map((i) => i.name)).toEqual([])
    expect(r.plantBased).toBe(true)
  })
})

describe('protein gap closer', () => {
  const library = LIBRARY.map((r) => ({ id: r.id, name: r.name, servingGrams: r.servingGrams, per100: r.per100, plantBased: r.plantBased }))
  // Lean animal foods would win on calories per gram of protein, so they're the hardest test.
  const foods = [...LOGGED_ANIMAL_FOODS.map((n) => userFood(n, 25, 120)), userFood('Greek yogurt, plain, nonfat', 10.3, 59), userFood('Tofu, firm', 17.3, 144)]

  it.each(DIETS)('never suggests animal foods ($label)', ({ diet }) => {
    for (const gap of [5, 15, 30, 60, 120]) {
      for (const kcalLeft of [0, 150, 400, 1200]) {
        const out = closeTheGap({ gap, kcalLeft, foods, library, diet })
        expect(out.length).toBeGreaterThan(0)
        for (const o of out) {
          expect(isAnimalFlesh(o.name), o.name).toBe(false)
          if (!eatsEggsAndDairy(diet.tags)) expect(isPlantBased(o.name), o.name).toBe(true)
        }
      }
    }
  })

  it('still offers eggs and dairy to vegetarians', () => {
    const out = closeTheGap({ gap: 20, kcalLeft: 300, foods: [], library, diet: { tags: ['Vegetarian'] } })
    expect(out.some((o) => !isPlantBased(o.name))).toBe(true)
  })
})

describe('AI ideas and coach', () => {
  it('always tell the AI the diet, even when the person skipped the question', () => {
    expect(dietForAI({ tags: [] })).toMatch(/plant-based/i)
    expect(dietForAI(undefined)).toMatch(/no meat, poultry, fish, seafood, eggs, dairy or honey/)
    expect(dietForAI({ tags: ['Vegetarian', 'Nut allergy'], note: 'no mushrooms' })).toBe(
      'Vegetarian: no meat, poultry, fish or seafood; eggs and dairy are fine; Nut allergy; no mushrooms',
    )
  })

  it('leave animal foods out of the recent foods the AI sees', () => {
    expect(suggestableNames([...LOGGED_ANIMAL_FOODS, 'Tofu, firm', 'Skyr, plain'], { tags: [] })).toEqual(['Tofu, firm'])
    expect(suggestableNames([...LOGGED_ANIMAL_FOODS, 'Tofu, firm', 'Skyr, plain'], { tags: ['Vegetarian'] })).toEqual(['Tofu, firm', 'Skyr, plain'])
  })

  it('filter ideas on screen the same way', () => {
    expect(fitsDiet('Grilled chicken breast', { tags: [] })).toBe(false)
    expect(fitsDiet('Grilled chicken breast', { tags: ['Vegetarian'] })).toBe(false)
  })

  it('prompts never recommend animal foods', () => {
    const fn = read('supabase/functions/import-recipe/index.ts')
    expect(fn).not.toMatch(/lean meat|chicken breast|fish, eggs/i)
    expect(fn).toMatch(/Never suggest meat, poultry, fish, seafood/)
    expect(fn).toMatch(/Never suggest or recommend meat, poultry, fish, seafood/)
    // The server filters the model's ideas through the shared rules too.
    expect(fn).toMatch(/import \{ canSuggest \} from '\.\.\/_shared\/plantRules\.ts'/)
    expect(fn).toMatch(/out\.ideas = \(out\.ideas \?\? \[\]\)\.filter\(\(i\) => canSuggest\(/)
  })
})
