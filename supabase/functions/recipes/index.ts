// Publishes recipes to gramwell.app/recipes/<slug>. For Claude, the "Publish a recipe" GitHub Action and Dorian's
// Reels app. Auth: "x-api-key: <key>" (or "Authorization: Bearer <key>"), where the key is one of the
// comma-separated RECIPES_API_KEYS function secrets (set from the GitHub secret of the same name).
//
//   POST   /functions/v1/recipes              create, or update the recipe with the same slug (send only what changes)
//   GET    /functions/v1/recipes              list every recipe, drafts too
//   GET    /functions/v1/recipes?slug=<slug>  one recipe, as stored
//   DELETE /functions/v1/recipes?slug=<slug>  take it off the site for good (use status "draft" to hide it instead)
//   GET    /functions/v1/recipes/foods        the food list a recipe is worked out from, per 100 g
//   POST   /functions/v1/recipes/nutrition    a recipe's numbers as the app shows them, plus a link that opens it there
//                                             (saves and publishes nothing)
//
// See RECIPES-API.md for the JSON shape.
import { admin } from '../_shared/pro.ts'
import { BUILTIN_FOODS } from '../_shared/builtinFoods.ts'
import { checkRecipe, readCheckInput } from '../_shared/recipeCheck.ts'
import { keyOk, keys } from '../stats/index.ts'
import { linkFor, type RecipeRow, reelLinkSlugs, SLUG, validate } from './validate.ts'

const SITE = 'https://gramwell.app'
const PLAY = 'https://play.google.com/store/apps/details?id=app.gramwell'
// Android phones go straight to Google Play, everyone else to the web app (see api/go.ts).
const SPLIT = 'https://gramwell.app/app?android=play'
const BUCKET = 'recipe-images'
const MAX_IMAGE = 8 * 1024 * 1024

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body, null, 2), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })

const COLUMNS =
  'slug,status,diet,title,description,image_url,image_alt,servings,prep_minutes,cook_minutes,nutrition,ingredients,steps,tips,tags,reel_url,link,published_at,created_at,updated_at'

/** Stores a base64 picture (optionally a data: URL) in the public recipe-images bucket and returns its address. */
async function storeImage(slug: string, b64: string, type?: string): Promise<string> {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,(.*)$/s.exec(b64.trim())
  const mime = m?.[1] ?? (type && /^image\/(jpeg|png|webp)$/.test(type) ? type : 'image/jpeg')
  const raw = atob((m?.[2] ?? b64).replace(/\s+/g, ''))
  if (raw.length > MAX_IMAGE) throw new Error('The picture is over 8 MB. Send a smaller JPEG or WebP (about 1600 px wide is plenty).')
  const bytes = Uint8Array.from(raw, (c) => c.charCodeAt(0))
  const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg'
  const path = `${slug}/${Date.now()}.${ext}`
  const { error } = await admin.storage.from(BUCKET).upload(path, bytes, { contentType: mime, cacheControl: '31536000', upsert: true })
  if (error) throw new Error(`Couldn't store the picture: ${error.message}`)
  return admin.storage.from(BUCKET).getPublicUrl(path).data.publicUrl
}

async function publish(body: Record<string, unknown>): Promise<Response> {
  const wanted = typeof body.slug === 'string' ? body.slug.trim().toLowerCase() : ''
  let existing: (RecipeRow & { link: string | null; published_at: string | null }) | null = null
  if (wanted) {
    const { data } = await admin.from('site_recipes').select(COLUMNS).eq('slug', wanted).maybeSingle()
    existing = data as typeof existing
  }
  const out = validate(body, existing)
  if ('errors' in out) return json({ error: 'The recipe has problems. Nothing was published.', problems: out.errors }, 422)
  const row = out.row
  if (!existing && !wanted) {
    // A new recipe whose slug came from its title: don't overwrite a different recipe with the same name.
    const { data } = await admin.from('site_recipes').select('slug').eq('slug', row.slug).maybeSingle()
    if (data) return json({ error: `A recipe at /recipes/${row.slug} already exists. Send "slug": "${row.slug}" to update it, or pick another slug.` }, 409)
  }

  // Optional: the two short links for the Instagram Reel this recipe goes with, for the GoHighLevel DM flow.
  const reel = body.reel === undefined || body.reel === null || body.reel === '' ? null : reelLinkSlugs(body.reel)
  if (body.reel && !reel) return json({ error: 'The recipe has problems. Nothing was published.', problems: ['reel must be a short name like "tofu-curry" (letters, numbers, dashes).'] }, 422)
  const recipeUrl = `${SITE}/recipes/${row.slug}`
  if (reel) {
    const { data: taken } = await admin.from('short_links').select('slug,destination').in('slug', [reel.recipe, reel.app])
    const clash = (taken ?? []).find((l) => (l.slug === reel.recipe ? l.destination !== recipeUrl : l.destination !== SPLIT))
    if (clash)
      return json({ error: `The link gramwell.app/go/${clash.slug} already exists and goes to ${clash.destination}. Pick another reel name. Nothing was published.` }, 409)
  }

  if (typeof body.imageBase64 === 'string' && body.imageBase64) {
    try {
      row.image_url = await storeImage(row.slug, body.imageBase64, typeof body.imageType === 'string' ? body.imageType : undefined)
    } catch (e) {
      return json({ error: (e as Error).message }, 422)
    }
  }

  // Each recipe gets its own short link, so the dashboard shows the clicks, installs, trials and payments it brings.
  const link = existing?.link ?? linkFor(row.slug)
  if (!existing?.link) {
    await admin
      .from('short_links')
      .upsert({ slug: link, destination: PLAY, label: `Recipe: ${row.title}`.slice(0, 80), channel: 'recipe' }, { onConflict: 'slug', ignoreDuplicates: true })
  }

  const now = new Date().toISOString()
  if (row.image_url && !row.image_url.startsWith(admin.storage.from(BUCKET).getPublicUrl('').data.publicUrl))
    out.warnings.push('The photo is on another website, so it shows on gramwell.app but not in the app. Send the picture itself as imageBase64 to show it in both.')
  const { error } = await admin.from('site_recipes').upsert({
    ...row,
    link,
    published_at: existing?.published_at ?? (row.status === 'published' ? now : null),
    updated_at: now,
  })
  if (error) return json({ error: `Couldn't save: ${error.message}` }, 500)

  let reelLinks: { recipeDm: string; gramwellDm: string } | undefined
  if (reel) {
    const { error: linkError } = await admin.from('short_links').upsert(
      [
        { slug: reel.recipe, destination: recipeUrl, label: `Reel: ${row.title} (recipe DM)`.slice(0, 80), channel: 'ig-reel', campaign: reel.recipe },
        { slug: reel.app, destination: SPLIT, label: `Reel: ${row.title} (Gramwell DM)`.slice(0, 80), channel: 'ig-dm', campaign: reel.recipe },
      ],
      { onConflict: 'slug', ignoreDuplicates: true },
    )
    if (linkError) return json({ error: `The recipe was saved, but the reel links weren't: ${linkError.message}. Send it again.` }, 500)
    reelLinks = { recipeDm: `${SITE}/go/${reel.recipe}`, gramwellDm: `${SITE}/go/${reel.app}` }
  }
  return json({
    ok: true,
    action: existing ? 'updated' : 'created',
    status: row.status,
    slug: row.slug,
    url: recipeUrl,
    link: `${SITE}/go/${link}`,
    ...(reelLinks ? { reelLinks } : {}),
    image: row.image_url,
    note: row.status === 'published' ? 'Live within about a minute.' : 'Saved as a draft: not on the site until status is "published".',
    warnings: out.warnings,
  }, existing ? 200 : 201)
}

if (import.meta.main) {
  Deno.serve(async (req) => {
    const allowed = keys(Deno.env.get('RECIPES_API_KEYS'))
    if (!allowed.length) return json({ error: 'The recipes API is off. Add a RECIPES_API_KEYS GitHub secret and re-run "Deploy Supabase".' }, 503)
    const given = (req.headers.get('x-api-key') ?? req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '') ?? '').trim()
    if (!(await keyOk(given, allowed))) return json({ error: 'Wrong or missing API key.' }, 401)

    const url = new URL(req.url)
    const slug = (url.searchParams.get('slug') ?? '').trim().toLowerCase()
    const path = url.pathname.replace(/\/+$/, '')
    try {
      if (path.endsWith('/foods')) {
        if (req.method !== 'GET') return json({ error: 'Use GET.' }, 405)
        return json({ foods: BUILTIN_FOODS.map((f) => ({ name: f.name, per100: f.per100 })) })
      }
      if (path.endsWith('/nutrition')) {
        if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405)
        const body = await req.json().catch(() => null)
        if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ error: 'Send one recipe as a JSON object.' }, 400)
        const input = readCheckInput(body as Record<string, unknown>)
        if ('errors' in input) return json({ error: "The recipe can't be worked out.", problems: input.errors }, 422)
        return json(checkRecipe(input))
      }
      if (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH') {
        let body: unknown
        try {
          body = await req.json()
        } catch {
          return json({ error: 'Send the recipe as JSON.' }, 400)
        }
        if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ error: 'Send one recipe as a JSON object.' }, 400)
        if (slug && !(body as Record<string, unknown>).slug) (body as Record<string, unknown>).slug = slug
        return await publish(body as Record<string, unknown>)
      }
      if (req.method === 'GET') {
        if (slug) {
          const { data } = await admin.from('site_recipes').select(COLUMNS).eq('slug', slug).maybeSingle()
          return data ? json({ ...data, url: `${SITE}/recipes/${slug}` }) : json({ error: 'No recipe with that slug.' }, 404)
        }
        const { data, error } = await admin
          .from('site_recipes')
          .select('slug,status,title,published_at,updated_at,link')
          .order('published_at', { ascending: false, nullsFirst: true })
        if (error) throw error
        return json({ recipes: (data ?? []).map((r) => ({ ...r, url: `${SITE}/recipes/${r.slug}` })) })
      }
      if (req.method === 'DELETE') {
        if (!SLUG.test(slug)) return json({ error: 'Add ?slug=<slug>.' }, 400)
        const { data, error } = await admin.from('site_recipes').delete().eq('slug', slug).select('slug')
        if (error) throw error
        return data?.length ? json({ ok: true, deleted: slug }) : json({ error: 'No recipe with that slug.' }, 404)
      }
      return json({ error: 'Use POST, GET or DELETE.' }, 405)
    } catch (e) {
      console.error(e)
      return json({ error: 'Something went wrong on our side. Try again.' }, 500)
    }
  })
}
