import { describe, expect, it } from 'vitest'
import { esc, indexPage, per100, recipeJsonLd, recipePage, searchText, topTags, type Recipe } from '../../api/recipes'
import { linkFor, reelLinkSlugs, slugify, validate, type RecipeRow } from '../../supabase/functions/recipes/validate'
import example from '../../recipes/tempeh-lentil-power-bowl.json'

const ok = (input: Record<string, unknown>, existing?: RecipeRow) => {
  const out = validate(input, existing)
  if ('errors' in out) throw new Error(out.errors.join('\n'))
  return out
}
const problems = (input: Record<string, unknown>) => {
  const out = validate(input)
  return 'errors' in out ? out.errors.join('\n') : ''
}

describe('recipe validation', () => {
  it('accepts the example recipe', () => {
    const { row, warnings } = ok(example)
    expect(row.slug).toBe('tempeh-lentil-power-bowl')
    expect(row.ingredients[0]).toEqual({ group: 'Sticky tempeh', amount: '100 g', name: 'tempeh', note: 'cut into thin strips' })
    expect(warnings).toEqual([])
  })
  it('makes a slug from the title', () => {
    expect(slugify('Crispy Tofu & Peanut Noodles (35g!)')).toBe('crispy-tofu-and-peanut-noodles-35g')
    expect(ok({ ...example, slug: undefined }).row.slug).toBe('sticky-tempeh-and-lentil-power-bowl')
    expect(linkFor('a'.repeat(60))).toHaveLength(40)
  })
  it('never publishes meat or fish', () => {
    expect(problems({ ...example, ingredients: [...example.ingredients, { name: 'chicken breast', amount: '100 g' }] })).toMatch(/chicken breast.*meat or fish/)
    expect(problems({ ...example, diet: 'vegetarian', ingredients: [...example.ingredients, 'tuna'] })).toMatch(/tuna/)
  })
  it('keeps eggs and dairy to vegetarian recipes', () => {
    const withFeta = { ...example, ingredients: [...example.ingredients, { name: 'feta', amount: '30 g' }] }
    expect(problems(withFeta)).toMatch(/"feta" isn't vegan/)
    expect(problems({ ...withFeta, diet: 'vegetarian' })).toBe('')
    expect(problems({ ...example, ingredients: [...example.ingredients, 'vegan feta', 'oat milk', 'peanut butter'] })).toBe('')
  })
  it('warns when calories and macros disagree, without blocking', () => {
    const { warnings } = ok({ ...example, nutrition: { calories: 300, protein: 46, carbs: 54, fat: 27 } })
    expect(warnings[0]).toMatch(/differ/)
  })
  it('needs the basics', () => {
    const p = problems({ title: 'x' })
    expect(p).toMatch(/title/)
    expect(p).toMatch(/nutrition/)
    expect(p).toMatch(/ingredients/)
    expect(p).toMatch(/steps/)
  })
  it('updates only what is sent', () => {
    const { row } = ok(example)
    const next = ok({ slug: row.slug, title: 'Sticky Tempeh Bowl', status: 'draft' }, row).row
    expect(next.title).toBe('Sticky Tempeh Bowl')
    expect(next.status).toBe('draft')
    expect(next.steps).toEqual(row.steps)
  })
  it('only takes https pictures', () => {
    expect(problems({ ...example, image: 'http://example.com/a.jpg' })).toMatch(/image/)
    expect(ok({ ...example, image: 'https://example.com/a.jpg' }).row.image_url).toBe('https://example.com/a.jpg')
  })
})

describe('reel links', () => {
  it('makes ig-<reel> and ig-<reel>-dm', () => {
    expect(reelLinkSlugs('Tofu Curry')).toEqual({ recipe: 'ig-tofu-curry', app: 'ig-tofu-curry-dm' })
    expect(reelLinkSlugs('ig-tofu-curry')).toEqual({ recipe: 'ig-tofu-curry', app: 'ig-tofu-curry-dm' })
    const long = reelLinkSlugs('x'.repeat(80))!
    expect(long.app.length).toBeLessThanOrEqual(40)
    expect(reelLinkSlugs('!!')).toBeNull()
    expect(reelLinkSlugs(5)).toBeNull()
  })
})

describe('recipe pages', () => {
  const recipe: Recipe = { ...ok(example).row, link: 'r-tempeh-lentil-power-bowl', published_at: '2026-12-21T12:00:00Z', updated_at: '2026-12-21T12:00:00Z' }

  it('escapes text', () => {
    expect(esc('<script>"x"&\'')).toBe('&lt;script&gt;&quot;x&quot;&amp;&#39;')
    const page = recipePage({ ...recipe, title: '<img src=x onerror=alert(1)>' }, [])
    expect(page).not.toContain('<img src=x')
  })
  it('sends Play buttons through the recipe short link', () => {
    const page = recipePage(recipe, [])
    expect(page).toContain('href="/go/r-tempeh-lentil-power-bowl"')
    expect(page).toContain('46g')
    expect(page).toContain('7.6g protein per 100 calories')
  })
  it('gives Google a Recipe with nutrition', () => {
    const ld = recipeJsonLd(recipe)
    expect(ld['@type']).toBe('Recipe')
    expect(ld.nutrition.proteinContent).toBe('46 g')
    expect(ld.totalTime).toBe('PT20M')
    expect(ld.recipeInstructions).toHaveLength(5)
    expect(per100(recipe)).toBeCloseTo(7.6, 1)
  })
  it('lists recipes', () => {
    expect(indexPage([recipe])).toContain('/recipes/tempeh-lentil-power-bowl')
    expect(indexPage([])).toContain('on their way')
  })
  it('makes recipes findable by ingredient and tag, with filters', () => {
    expect(searchText(recipe)).toContain('tempeh')
    expect(searchText(recipe)).toContain('edamame')
    expect(searchText(recipe)).toContain('meal prep')
    expect(topTags([recipe, { ...recipe, tags: ['bowl', 'curry'] }])[0]).toBe('bowl')
    const page = indexPage([recipe])
    expect(page).toContain('id="q"')
    expect(page).toContain('data-f="tag:bowl"')
    expect(page).toContain('data-p="46"')
  })
})
