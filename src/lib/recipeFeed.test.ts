// The app shows recipes fetched after it was built, so these guard what it will accept from the feed.
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import example from '../../recipes/tempeh-lentil-power-bowl.json'
import { SUPABASE_URL } from './config'
import { closeTheGap } from './plant'
import { feedFor, findable, findRecipes } from './recipeSearch'
import { LIBRARY } from './veganRecipes'
import { readFeedRow, safeImage, safeReel, type FeedRecipe } from './recipeFeed'

const kv = vi.hoisted(() => new Map<string, unknown>())
vi.mock('./db', () => ({ getKV: async (k: string) => kv.get(k), setKV: async (k: string, v: unknown) => void kv.set(k, v) }))

const row = (over: Record<string, unknown> = {}) => ({
  slug: example.slug, diet: 'vegan', title: example.title, description: example.description, image_url: null, image_alt: null, servings: 1,
  prep_minutes: 5, cook_minutes: 15, nutrition: example.nutrition, ingredients: example.ingredients, steps: example.steps, tips: example.tips,
  tags: example.tags, reel_url: null, updated_at: '2026-12-21T00:00:00Z', ...over,
})
const read = (over?: Record<string, unknown>) => readFeedRow(row(over))!
const BUCKET = `${SUPABASE_URL}/storage/v1/object/public/recipe-images/`

describe('reading a published recipe', () => {
  it('logs exactly the published numbers', () => {
    const r = read()
    expect((r.per100.protein * r.servingGrams) / 100).toBeCloseTo(46)
    expect((r.per100.kcal * r.servingGrams) / 100).toBeCloseTo(605)
    expect(r.minutes).toBe(20)
    expect(r.plantBased).toBe(true)
    expect(r.amino).not.toBeNull()
  })
  it('estimates a believable weight', () => {
    expect(read().servingGrams).toBeGreaterThan(300)
    expect(read().servingGrams).toBeLessThan(700)
    expect(read({ servings: 2 }).servingGrams).toBeLessThan(read().servingGrams)
  })
  it('turns away rows with missing or impossible values', () => {
    for (const bad of [null, 'x', [], {}]) expect(readFeedRow(bad)).toBeUndefined()
    for (const over of [
      { slug: '../../x' }, { slug: 'a),b' }, { title: '' }, { title: { a: 1 } }, { servings: 0 }, { servings: '1' }, { nutrition: null },
      { nutrition: { calories: 1e9, protein: 1, carbs: 1, fat: 1 } }, { nutrition: { calories: 100, protein: -5, carbs: 1, fat: 1 } },
      { ingredients: 'tofu' }, { ingredients: [] }, { steps: [] },
    ]) expect(readFeedRow(row(over)), JSON.stringify(over)).toBeUndefined()
  })
  it('cuts oversized text and lists, and drops anything that is not text', () => {
    const r = read({ title: 'x'.repeat(5000), steps: Array(500).fill('y'.repeat(5000)), tips: [{ html: '<b>' }, 'ok'], ingredients: Array(500).fill({ name: 'tofu', amount: 5, onClick: 'x' }) })
    expect(r.name).toHaveLength(90)
    expect(r.steps).toHaveLength(30)
    expect(r.steps[0]).toHaveLength(800)
    expect(r.tips).toEqual(['ok'])
    expect(r.ingredients).toHaveLength(40)
    expect(r.ingredients[0]).toEqual({ name: 'tofu' })
  })
  it('never shows meat or fish, and does not trust a "vegan" label over the ingredients', () => {
    expect(read({ ingredients: [...example.ingredients, { name: 'chicken breast' }] })).toBeUndefined()
    expect(read({ ingredients: [...example.ingredients, { name: 'feta' }] }).plantBased).toBe(false)
    expect(read({ diet: 'vegetarian' }).plantBased).toBe(false)
  })
})

describe('links', () => {
  it("only loads photos from Gramwell's own storage", () => {
    expect(safeImage(`${BUCKET}a/1.jpg`)).toBe(`${BUCKET}a/1.jpg`)
    for (const bad of ['https://evil.example/a.jpg', `https://evil.example/${BUCKET}a.jpg`, `${SUPABASE_URL}.evil.example/storage/v1/object/public/recipe-images/a.jpg`,
      `${BUCKET}../../../../../auth/v1/logout`, `${SUPABASE_URL}/auth/v1/x`, BUCKET.replace('https:', 'http:'), BUCKET.replace('https://', 'https://a:b@'), 'javascript:alert(1)', 'data:image/svg+xml,<svg/>', 5, null])
      expect(safeImage(bad), String(bad)).toBeUndefined()
  })
  it('only links to Instagram', () => {
    expect(safeReel('https://www.instagram.com/reel/abc/')).toBe('https://www.instagram.com/reel/abc/')
    for (const bad of ['javascript:alert(1)', 'http://www.instagram.com/reel/abc/', 'https://instagram.com.evil.example/', 'https://instagram.com@evil.example/', 'intent://x', 'https://evil.example/?instagram.com', undefined])
      expect(safeReel(bad), String(bad)).toBeUndefined()
  })
  it('nothing in the recipe screens can turn text into a page or script', () => {
    for (const f of ['../components/RecipeFeed.tsx', './recipeFeed.ts']) expect(readFileSync(new URL(f, import.meta.url), 'utf8')).not.toMatch(/dangerouslySetInnerHTML|innerHTML|\beval\b|new Function/)
  })
})

describe('refreshing', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
    kv.clear()
  })
  /** A stand-in for the table: answers the index and the row queries, and keeps what was asked. */
  const server = (rows: Record<string, unknown>[]) => {
    const calls: { url: string; init: RequestInit }[] = []
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      calls.push({ url, init })
      const only = url.match(/slug=in\.\((.*)\)/)?.[1].split(',')
      return new Response(JSON.stringify(only ? rows.filter((r) => only.includes(r.slug as string)) : rows.map((r) => ({ slug: r.slug, updated_at: r.updated_at }))))
    })
    return calls
  }
  const saved = () => ([...kv.values()][0] as FeedRecipe[]).map((r) => r.name)

  it('downloads only what changed, and drops what was unpublished', async () => {
    const { refreshFeed } = await import('./recipeFeed')
    const rows = [row({ slug: 'aa', title: 'One' }), row({ slug: 'bb', title: 'Two' })]
    const calls = server(rows)
    await refreshFeed(0)
    expect(saved()).toEqual(['One', 'Two'])
    rows[1] = row({ slug: 'bb', title: 'Two, better', updated_at: '2026-12-25T00:00:00Z' })
    rows.shift()
    calls.length = 0
    await refreshFeed(-1)
    expect(saved()).toEqual(['Two, better'])
    expect(calls).toHaveLength(2)
    expect(calls[1].url).toContain('slug=in.(bb)')
  })
  it('sends nothing about the person', async () => {
    const { refreshFeed } = await import('./recipeFeed')
    const calls = server([row()])
    await refreshFeed(0)
    for (const c of calls) {
      expect(Object.keys(c.init.headers as object)).toEqual(['apikey'])
      expect(c.init.credentials).toBe('omit')
    }
  })
  it('keeps the saved recipes when offline or the answer is wrong', async () => {
    const { refreshFeed } = await import('./recipeFeed')
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    server([row({ title: 'Kept' })])
    await refreshFeed(0)
    vi.stubGlobal('fetch', async () => { throw new TypeError('offline') })
    await refreshFeed(-1)
    vi.stubGlobal('fetch', async () => new Response('{"message":"no"}', { status: 401 }))
    await refreshFeed(-1)
    vi.stubGlobal('fetch', async () => new Response('{"rows":1}'))
    await refreshFeed(-1)
    expect(saved()).toEqual(['Kept'])
  })
})

describe('Close the gap', () => {
  const r = read({ title: 'Mystery bowl', ingredients: [{ name: 'soy sauce or tamari' }, { name: 'peanut butter' }, { name: 'rice' }] })
  const offered = (tags: string[], recipe = r) =>
    closeTheGap({ gap: 45, kcalLeft: 2000, foods: [], diet: { tags }, library: [{ ...recipe, ingredients: recipe.ingredients.map((i) => i.name), per100: { ...recipe.per100, kcal: 1 } }] }).some((o) => o.refId === r.id)
  it('offers published recipes', () => expect(offered([])).toBe(true))
  it.each(['Soy-free', 'Nut allergy', 'Gluten-free'])('checks the ingredients, not just the name: %s', (tag) => expect(offered([tag])).toBe(false))
  it('keeps eggs and dairy to vegetarians', () => {
    const v = { ...r, plantBased: false }
    expect(offered([], v)).toBe(false)
    expect(offered(['Vegetarian'], v)).toBe(true)
    expect(offered(['Vegetarian', 'Dairy-free'], v)).toBe(false)
  })
})

describe('finding a recipe', () => {
  const mine = { id: 'm1', name: 'Mum\u2019s Jalape\u00f1o Chili', ingredients: [{ key: '1', name: 'Kidney beans', grams: 100, per100: { kcal: 120, protein: 8, carbs: 20, fat: 1 } }], updatedAt: 0 }
  const all = findable([read({ tags: ['lunch'] })], LIBRARY, [mine])
  const names = (q: string, f: Parameters<typeof findRecipes>[2] = [], s: Parameters<typeof findRecipes>[3] = 'best') => findRecipes(all, q, f, s).map((r) => r.name)
  it('searches titles, tags and ingredients of published, built-in and own recipes', () => {
    expect(names('lunch')).toEqual([example.title])
    expect(names('tahini')).toContain(example.title)
    expect(names('jalapeno')).toEqual([mine.name])
    expect(names('burritos')).toContain('Tofu breakfast burritos')
    expect(names('tempeh lentil')[0]).toBe(example.title)
    expect(names('zzz')).toEqual([])
  })
  it('puts recipes named after the search first', () => expect(names('chickpeas')[0]).toMatch(/chickpea/i))
  it('filters and sorts', () => {
    const quick = findRecipes(all, '', ['protein', 'quick'], 'protein')
    expect(quick.length).toBeGreaterThan(3)
    for (const [i, r] of quick.entries()) {
      expect(r.minutes).toBeLessThanOrEqual(20)
      expect(Math.round(r.perServing!.protein)).toBeGreaterThanOrEqual(30)
      if (i) expect(r.perServing!.protein).toBeLessThanOrEqual(quick[i - 1].perServing!.protein)
    }
    expect(findRecipes(all, '', ['light'], 'best').every((r) => r.perServing!.kcal < 400)).toBe(true)
    // Own recipes without servings or minutes sort last instead of breaking the order.
    expect(names('', [], 'quick').at(-1)).toBe(mine.name)
  })
  it('hides vegetarian recipes unless the person chose Vegetarian', () => {
    const v = [read({ diet: 'vegetarian' })]
    expect(feedFor(v, { tags: [] })).toEqual([])
    expect(feedFor(v, { tags: ['Vegetarian'] })).toHaveLength(1)
  })
})
