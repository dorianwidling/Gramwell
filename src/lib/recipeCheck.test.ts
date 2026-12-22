import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { checkRecipe, decodeRecipe, readCheckInput, type CheckInput } from './recipeCheck'
import { scale, sumItems } from './nutrition'

const oats: CheckInput = {
  name: 'Crème oats 🥣',
  servings: 2,
  ingredients: [
    { name: 'old-fashioned oats', amount: '1 cup', grams: 80, food: 'Rolled oats, dry' },
    { name: 'pea protein', amount: '2 scoops', grams: 60, food: 'Pea protein isolate' },
    { name: 'soy milk', amount: '1 cup', grams: 243, food: 'Soy milk, unsweetened' },
  ],
}

describe('recipe number check', () => {
  it.each(['types', 'nutrition', 'ingredients', 'builtinFoods', 'recipeCheck'])('the API uses the same %s.ts as the app', (f) => {
    expect(readFileSync(`supabase/functions/_shared/${f}.ts`, 'utf8')).toBe(readFileSync(`src/lib/${f}.ts`, 'utf8'))
  })
  it('adds up the food list per serving', () => {
    const r = checkRecipe(oats)
    // (379*.8 + 400*.6 + 33*2.43) / 2 and (13.2*.8 + 80*.6 + 2.9*2.43) / 2
    expect(r.perServing).toMatchObject({ calories: 312, protein: 32.8 })
    expect(r).toMatchObject({ ok: true, estimated: 0, warnings: [] })
  })
  it('opens in the app with the same numbers', () => {
    const r = checkRecipe({ ...oats, ingredients: [...oats.ingredients, { name: 'mystery syrup', grams: 5, per100: { kcal: 300, protein: 0, carbs: 75, fat: 0 } }] })
    const opened = decodeRecipe(r.link.split('#recipe=')[1])!
    expect(opened).toMatchObject({ name: 'Crème oats 🥣', servings: 2 })
    expect(opened.ingredients[0]).toMatchObject({ name: 'Rolled oats, dry', original: '1 cup old-fashioned oats', confidence: 'high' })
    expect(opened.ingredients[3]).toMatchObject({ name: 'mystery syrup', confidence: 'low' })
    const per = scale(sumItems(opened.ingredients), 1 / opened.servings)
    expect(Math.round(per.kcal)).toBe(r.perServing.calories)
    expect(per.protein).toBeCloseTo(r.perServing.protein, 1)
  })
  it('asks for a look when estimates matter or a food has no numbers', () => {
    const est = checkRecipe({ ...oats, ingredients: [...oats.ingredients, { name: 'brand bar', grams: 60, per100: { kcal: 400, protein: 33, carbs: 40, fat: 12 } }] })
    expect(est.ok).toBe(false)
    expect(est.warnings[0]).toMatch(/estimates.*brand bar/)
    const none = checkRecipe({ ...oats, ingredients: [...oats.ingredients, { name: 'zzz', grams: 60 }] })
    expect(none.ok).toBe(false)
    expect(none.warnings[0]).toMatch(/zzz.*zero/)
  })
  it('catches an amount that does not fit its grams, only when it matters', () => {
    const off = checkRecipe({ ...oats, ingredients: [{ ...oats.ingredients[0], grams: 160 }, ...oats.ingredients.slice(1)] })
    expect(off.ok).toBe(false)
    expect(off.ingredients[0].amountGrams).toBe(80)
    const spice = checkRecipe({ ...oats, ingredients: [...oats.ingredients, { name: 'cumin', amount: '1 tsp', grams: 6, food: 'Ground cumin' }] })
    expect(spice.ok).toBe(true)
    // Package sizes are left alone.
    expect(checkRecipe({ ...oats, ingredients: [{ name: 'tofu', amount: '1 14-oz block', grams: 396, food: 'Tofu, firm' }] }).ok).toBe(true)
  })
  it('refuses bad input and broken links', () => {
    expect(readCheckInput({ servings: 0, ingredients: [{ name: 'x', grams: -1 }] })).toHaveProperty('errors')
    expect(readCheckInput({ servings: 1, ingredients: [{ name: 'x', grams: 1, food: 'Moon cheese' }] })).toHaveProperty('errors')
    expect(decodeRecipe('not-a-recipe')).toBeUndefined()
    expect(decodeRecipe(btoa(JSON.stringify({ n: 'x', s: 1, i: [['x', 1, 'x', ['<b>', 1, 1, 1]]] })))).toBeUndefined()
  })
})
