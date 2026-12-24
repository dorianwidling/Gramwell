import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, BookOpen, Camera, ImagePlus, Link2, Plus, Sparkles, Trash2, ClipboardPaste, Scale, X } from 'lucide-react'
import { DetailLine, MacroLine, NumberInput, Sheet, useToast } from '../components/ui'
import { FoodPicker } from '../components/FoodPicker'
import { useFoods, useRecipes } from '../lib/hooks'
import { getKV, remove, save, uid } from '../lib/db'
import { fmtG, forGrams, rawWeight, recipePer100, recipeTotalWeight, scale, sumItems } from '../lib/nutrition'
import { importFromPhotos, importFromText, importFromUrl, MAX_RECIPE_PHOTOS, type ImportedRecipe } from '../lib/recipeImport'
import { takeLinkedRecipe } from '../lib/recipeLink'
import { ensureAI, openPaywall, usePro } from '../lib/pro'
import { ProRequiredError } from '../lib/labelScan'
import { APP_NAME, PRO_NAME } from '../lib/brand'
import { BUILTIN_FOODS } from '../lib/builtinFoods'
import { RecipeFeed } from '../components/RecipeFeed'
import { RecipeFinder } from '../components/RecipeFinder'
import { RecipeLibrary } from '../components/RecipeLibrary'
import type { Recipe, RecipeIngredient } from '../lib/types'

type ImportMode = 'link' | 'paste' | 'photo'

export function Recipes() {
  const recipes = useRecipes()
  const [editing, setEditing] = useState<{ recipe: Recipe; isNew?: boolean; method?: ImportedRecipe['method'] } | null>(null)
  const [importing, setImporting] = useState<ImportMode | null>(null)

  // Opened from an "Open in Gramwell" link: show that recipe, not saved until they tap Save.
  useEffect(() => {
    const open = () => {
      const r = takeLinkedRecipe()
      if (r) setEditing({ isNew: true, recipe: { id: uid(), ...r, updatedAt: 0 } })
    }
    open()
    window.addEventListener('hashchange', open)
    return () => window.removeEventListener('hashchange', open)
  }, [])

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="h1">Recipes</h1>
      </div>

      <RecipeFinder onOpenMine={(recipe) => setEditing({ recipe })}>
        <div className="row gap-8 wrap">
          <button className="btn btn-primary" onClick={() => setImporting('link')}>
            <Link2 /> Import from link
          </button>
          <button className="btn btn-soft" onClick={() => setImporting('paste')}>
            <ClipboardPaste /> Paste recipe
          </button>
          <button className="btn btn-soft" onClick={() => setImporting('photo')}>
            <Camera /> Photo of a recipe
          </button>
          <button
            className="btn btn-ghost"
            onClick={() => setEditing({ isNew: true, recipe: { id: uid(), name: '', ingredients: [], updatedAt: 0 } })}
          >
            <Plus /> Blank
          </button>
        </div>

        <RecipeFeed />

        <RecipeLibrary />

        <div className="mt-32">
          <div className="h2" style={{ marginBottom: 12 }}>Your recipes</div>
          {recipes && recipes.length === 0 && (
            <div className="card empty">
              <BookOpen size={28} className="faint" />
              <div className="h3 mt-8" style={{ color: 'var(--ink)' }}>No recipes yet</div>
              <div className="small mt-8">Import one from a link, paste it in or take a photo of it. You'll check every ingredient in grams before it's saved.</div>
            </div>
          )}
          {recipes && recipes.length > 0 && (
            <div className="list">
              {recipes.map((r) => {
                const per100 = recipePer100(r)
                const total = recipeTotalWeight(r)
                return (
                  <button key={r.id} className="list-item" onClick={() => setEditing({ recipe: r })}>
                    <div className="grow">
                      <div className="ellipsis" style={{ fontWeight: 580 }}>{r.name}</div>
                      <div className="small faint">
                        {r.ingredients.length} ingredients · {fmtG(total)} g {r.cookedWeight ? 'cooked' : 'total'}
                      </div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <div className="num" style={{ fontWeight: 600 }}>{Math.round(per100.kcal)}</div>
                      <div className="small faint">kcal/100 g</div>
                    </div>
                  </button>
                )
              })}
            </div>
          )}
        </div>
      </RecipeFinder>

      {importing && (
        <ImportSheet
          mode={importing}
          onClose={() => setImporting(null)}
          onImported={(r, method) => {
            setImporting(null)
            setEditing({ isNew: true, method, recipe: r })
          }}
        />
      )}
      {editing && <RecipeEditor key={editing.recipe.id} initial={editing.recipe} isNew={editing.isNew} method={editing.method} onClose={() => setEditing(null)} />}
    </div>
  )
}

function ImportSheet({ mode: initialMode, onClose, onImported }: { mode: ImportMode; onClose: () => void; onImported: (r: Recipe, method: ImportedRecipe['method']) => void }) {
  const foods = useFoods()
  const [mode, setMode] = useState(initialMode)
  const [url, setUrl] = useState('')
  const [text, setText] = useState('')
  const [photos, setPhotos] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const [needsPro, setNeedsPro] = useState(false)
  const allFoods = useMemo(() => [...foods, ...BUILTIN_FOODS], [foods])

  async function run() {
    setBusy(true)
    setError(undefined)
    try {
      const r =
        mode === 'link' ? await importFromUrl(url.trim(), allFoods) : mode === 'photo' ? await importFromPhotos(photos, allFoods) : await importFromText(text, allFoods)
      const factor = (await getKV<number>('importScale')) ?? 1
      onImported(
        {
          id: uid(),
          name: r.name,
          servings: r.servings ? r.servings * factor : undefined,
          sourceUrl: r.sourceUrl,
          ingredients: r.ingredients.map((i) => ({ ...i, grams: Math.round(i.grams * factor * 10) / 10 })),
          notes: factor !== 1 ? `Scaled ×${factor} from the original recipe.` : undefined,
          updatedAt: 0,
        },
        r.method,
      )
    } catch (e) {
      setError((e as Error).message)
      setNeedsPro(e instanceof ProRequiredError)
    } finally {
      setBusy(false)
    }
  }

  const ready = mode === 'link' ? /^https?:\/\/\S+/.test(url.trim()) : mode === 'photo' ? photos.length > 0 : text.trim().length >= 10
  const switchTo = (m: ImportMode) => {
    setMode(m)
    setError(undefined)
    setNeedsPro(false)
  }

  return (
    <Sheet
      title="Import a recipe"
      onClose={onClose}
      footer={
        <button className="btn btn-primary btn-block" style={{ height: 50 }} disabled={busy || !ready} onClick={run}>
          {busy ? (
            <>
              <span className="spinner" /> Reading the recipe…
            </>
          ) : (
            <>
              <Sparkles /> Import and review
            </>
          )}
        </button>
      }
    >
      <div className="col gap-16">
        <div className="seg" style={{ alignSelf: 'flex-start' }}>
          <button aria-pressed={mode === 'link'} disabled={busy} onClick={() => switchTo('link')}>Link</button>
          <button aria-pressed={mode === 'paste'} disabled={busy} onClick={() => switchTo('paste')}>Paste text</button>
          <button aria-pressed={mode === 'photo'} disabled={busy} onClick={() => switchTo('photo')}>Photo</button>
        </div>
        {mode === 'link' ? (
          <label className="field">
            <span>Recipe link</span>
            <input className="input" type="url" inputMode="url" placeholder="https://…" value={url} onChange={(e) => setUrl(e.target.value)} autoFocus />
          </label>
        ) : mode === 'photo' ? (
          <RecipePhotos photos={photos} busy={busy} onChange={setPhotos} />
        ) : (
          <label className="field">
            <span>Recipe or ingredient list</span>
            <textarea className="input" placeholder={'Paste a recipe, or a recipe an AI wrote for you.\n\n2 cups rolled oats\n1 1/2 cups milk\n2 bananas…'} value={text} onChange={(e) => setText(e.target.value)} autoFocus />
          </label>
        )}
        <div className="small faint">
          Every ingredient is converted to grams. You'll review and fix anything before saving.
        </div>
        {error && (
          <div className="card flat small" style={{ borderColor: 'var(--danger)', color: 'var(--danger)' }}>
            {error}
            {needsPro && (
              <button className="btn btn-soft btn-sm mt-8" onClick={() => void openPaywall('recipe')}>
                See {PRO_NAME}
              </button>
            )}
          </div>
        )}
      </div>
    </Sheet>
  )
}

/** Take or pick the photos of one recipe: a card's two sides, or a recipe that runs over the page. */
function RecipePhotos({ photos, busy, onChange }: { photos: File[]; busy: boolean; onChange: (p: File[]) => void }) {
  const cameraRef = useRef<HTMLInputElement>(null)
  const galleryRef = useRef<HTMLInputElement>(null)
  const [previews, setPreviews] = useState<string[]>([])
  useEffect(() => {
    const urls = photos.map((p) => URL.createObjectURL(p))
    setPreviews(urls)
    return () => urls.forEach((u) => URL.revokeObjectURL(u))
  }, [photos])

  const add = (files: FileList | null) => files?.length && onChange([...photos, ...files].slice(0, MAX_RECIPE_PHOTOS))
  // Ask for the AI consent before the camera opens, not after the photo is taken.
  const open = async (input: HTMLInputElement | null) => (await ensureAI('recipe')) && input?.click()

  return (
    <div className="col gap-12">
      {photos.length === 0 ? (
        <div className="small muted">A handwritten card, a cookbook page or a screenshot all work. Get the whole ingredient list in frame, in good light.</div>
      ) : (
        <div className="row gap-12 wrap">
          {previews.map((src, i) => (
            <div key={src} style={{ position: 'relative' }}>
              <img src={src} alt={`Recipe photo ${i + 1}`} className="meal-thumb" />
              <button
                className="icon-btn"
                style={{ position: 'absolute', top: 4, right: 4, width: 32, height: 32, background: 'var(--surface)', color: 'var(--ink)' }}
                aria-label={`Remove photo ${i + 1}`}
                disabled={busy}
                onClick={() => onChange(photos.filter((_, j) => j !== i))}
              >
                <X size={16} />
              </button>
            </div>
          ))}
        </div>
      )}
      {photos.length < MAX_RECIPE_PHOTOS && (
        <div className="row gap-8 wrap">
          <button className="btn btn-soft" disabled={busy} onClick={() => void open(cameraRef.current)}>
            <Camera /> {photos.length ? 'Add another page' : 'Take a photo'}
          </button>
          <button className="btn btn-ghost" disabled={busy} onClick={() => void open(galleryRef.current)}>
            <ImagePlus /> Choose from gallery
          </button>
        </div>
      )}
      {/* Two inputs: Android opens the camera only with `capture`, and the gallery only without it. */}
      <input ref={cameraRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { add(e.target.files); e.target.value = '' }} />
      <input ref={galleryRef} type="file" accept="image/*" multiple hidden onChange={(e) => { add(e.target.files); e.target.value = '' }} />
      <div className="small faint">Your photo is sent to Claude (Anthropic) to be read. {APP_NAME} doesn't keep it.</div>
    </div>
  )
}

const FACTORS = [0.5, 1, 1.5, 2, 3]

function RecipeEditor({ initial, isNew, method, onClose }: { initial: Recipe; isNew?: boolean; method?: ImportedRecipe['method']; onClose: () => void }) {
  const toast = useToast()
  const { pro } = usePro()
  const [r, setR] = useState<Recipe>(initial)
  const [picking, setPicking] = useState<{ key?: string; query?: string; grams?: number } | null>(null)
  const [customFactor, setCustomFactor] = useState<number>()

  const total = sumItems(r.ingredients)
  const raw = rawWeight(r.ingredients)
  const weight = recipeTotalWeight(r)
  const per100 = recipePer100(r)
  const perServing = r.servings ? scale(total, 1 / r.servings) : undefined
  const lowCount = r.ingredients.filter((i) => i.confidence === 'low' || !i.per100.kcal).length

  const update = (key: string, patch: Partial<RecipeIngredient>) =>
    setR((x) => ({ ...x, ingredients: x.ingredients.map((i) => (i.key === key ? { ...i, ...patch } : i)) }))

  function scaleBy(f: number) {
    if (f <= 0 || f === 1) return
    setR((x) => ({
      ...x,
      ingredients: x.ingredients.map((i) => ({ ...i, grams: Math.round(i.grams * f * 10) / 10 })),
      servings: x.servings ? Math.round(x.servings * f * 10) / 10 : x.servings,
      cookedWeight: x.cookedWeight ? Math.round(x.cookedWeight * f) : undefined,
    }))
    toast(`Scaled ×${f}`)
  }

  async function submit() {
    await save('recipes', { ...r, name: r.name.trim() || 'Untitled recipe' })
    toast(isNew ? 'Recipe saved' : 'Recipe updated')
    onClose()
  }

  return (
    <>
      <Sheet
        tall
        wide
        title={isNew ? 'Review recipe' : 'Edit recipe'}
        onClose={onClose}
        footer={
          <div className="row">
            {!isNew && (
              <button
                className="btn btn-ghost btn-danger"
                onClick={async () => {
                  await remove('recipes', r.id)
                  toast('Recipe deleted')
                  onClose()
                }}
              >
                <Trash2 />
              </button>
            )}
            <div className="grow small muted num">
              {Math.round(per100.kcal)} kcal · {fmtG(per100.protein)}p per 100 g
            </div>
            <button className="btn btn-primary" disabled={!r.ingredients.length} onClick={submit}>
              Save recipe
            </button>
          </div>
        }
      >
        <div className="col gap-24">
          <input className="input" style={{ fontSize: 20, fontWeight: 600, height: 52 }} placeholder="Recipe name" value={r.name} onChange={(e) => setR({ ...r, name: e.target.value })} />

          {isNew && method && (
            <div className="small muted">
              {method === 'structured' && 'Read from the recipe data on the page, then converted to grams.'}
              {method === 'ai' && 'Read by Claude and converted to grams. Check the amounts marked below.'}
              {method === 'photo' && 'Read from your photo by Claude and converted to grams. Compare it with the original, especially the amounts marked below.'}
              {method === 'text' && `Matched on this device. Ingredients marked below need a food or amount.${pro ? '' : ' Pro reads recipes with AI for a closer match.'}`}
              {r.notes && <> {r.notes}</>}
            </div>
          )}

          {/* Scaling */}
          <div className="card flat col gap-8">
            <div className="row gap-8">
              <Scale size={18} className="muted" />
              <div className="h3 grow">Scale the batch</div>
            </div>
            <div className="chips">
              {FACTORS.filter((f) => f !== 1).map((f) => (
                <button key={f} className="chip" onClick={() => scaleBy(f)}>
                  ×{f}
                </button>
              ))}
              <div className="row gap-4">
                <NumberInput value={customFactor} onChange={setCustomFactor} className="input" placeholder="×" style={{ width: 64, height: 34 }} ariaLabel="Custom multiplier" />
                <button className="chip" disabled={!customFactor} onClick={() => customFactor && scaleBy(customFactor)}>
                  Apply
                </button>
              </div>
            </div>
            <div className="small faint">Multiplies every ingredient, the servings and the cooked weight.</div>
          </div>

          {/* Ingredients */}
          <div className="col gap-8">
            <div className="row between">
              <div className="eyebrow">Ingredients · {fmtG(raw)} g</div>
              {lowCount > 0 && (
                <span className="badge warn">
                  <AlertTriangle size={12} style={{ marginRight: 4 }} /> {lowCount} to check
                </span>
              )}
            </div>
            <div className="list">
              {r.ingredients.map((ing) => {
                const m = forGrams(ing.per100, ing.grams)
                const needsCheck = ing.confidence === 'low' || !ing.per100.kcal
                return (
                  <div key={ing.key} className="list-item" style={{ alignItems: 'flex-start', background: needsCheck ? 'color-mix(in srgb, var(--warn-soft) 55%, transparent)' : undefined }}>
                    <button className="grow" style={{ textAlign: 'left', minWidth: 0 }} onClick={() => setPicking({ key: ing.key, query: ing.name, grams: ing.grams })}>
                      <div style={{ fontWeight: 580 }}>{ing.name}</div>
                      {ing.original && ing.original !== ing.name && <div className="small faint">“{ing.original}”</div>}
                      <div className="mt-8">
                        <MacroLine m={m} />
                      </div>
                      {ing.note && <div className="small" style={{ color: needsCheck ? 'color-mix(in srgb, var(--carbs) 70%, var(--ink))' : 'var(--ink-3)', marginTop: 4 }}>{ing.note}</div>}
                    </button>
                    <div className="row gap-4" style={{ flex: 'none' }}>
                      <NumberInput value={ing.grams} onChange={(g) => update(ing.key, { grams: g, confidence: 'high' })} className="input num" style={{ width: 78, height: 40, textAlign: 'right' }} ariaLabel={`Grams of ${ing.name}`} />
                      <span className="small muted">g</span>
                      <button className="icon-btn" style={{ width: 34, height: 34 }} aria-label="Remove ingredient" onClick={() => setR((x) => ({ ...x, ingredients: x.ingredients.filter((i) => i.key !== ing.key) }))}>
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>
                )
              })}
              <button className="list-item" style={{ color: 'var(--accent)', fontWeight: 600 }} onClick={() => setPicking({})}>
                <Plus size={18} /> Add ingredient
              </button>
            </div>
            <div className="small faint">Tap an ingredient to swap it for a different food. Type grams directly to adjust.</div>
          </div>

          {/* Yield */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <label className="field">
              <span>Cooked weight (g)</span>
              <NumberInput value={r.cookedWeight} onChange={(n) => setR({ ...r, cookedWeight: n || undefined })} placeholder={`${fmtG(raw)} raw`} />
            </label>
            <label className="field">
              <span>Servings</span>
              <NumberInput value={r.servings} onChange={(n) => setR({ ...r, servings: n || undefined })} placeholder="optional" />
            </label>
          </div>
          <div className="small faint" style={{ marginTop: -12 }}>
            Weigh the finished dish and enter it here. Then you can log any portion by weighing your plate.
          </div>

          {/* Totals */}
          <div className="card flat" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 16 }}>
            <Totals label="Whole batch" sub={`${fmtG(weight)} g`} m={total} />
            <Totals label="Per 100 g" sub="for logging by weight" m={per100} />
            {perServing && <Totals label="Per serving" sub={`${fmtG(weight / (r.servings || 1))} g`} m={perServing} />}
          </div>

          {r.sourceUrl && (
            <a className="small muted ellipsis" href={r.sourceUrl} target="_blank" rel="noreferrer">
              Source: {r.sourceUrl}
            </a>
          )}
        </div>
      </Sheet>

      {picking && (
        <FoodPicker
          mode="pick"
          title={picking.key ? 'Swap ingredient' : 'Add ingredient'}
          allowRecipes={false}
          initialQuery={picking.query}
          initialGrams={picking.grams}
          onClose={() => setPicking(null)}
          onPick={({ item }) => {
            if (picking.key) update(picking.key, { name: item.name, per100: item.per100, grams: item.grams, foodId: item.refId, confidence: 'high', note: undefined })
            else
              setR((x) => ({
                ...x,
                ingredients: [...x.ingredients, { key: uid(), name: item.name, grams: item.grams, per100: item.per100, foodId: item.refId, confidence: 'high' }],
              }))
          }}
        />
      )}
    </>
  )
}

function Totals({ label, sub, m }: { label: string; sub: string; m: ReturnType<typeof sumItems> }) {
  return (
    <div>
      <div className="eyebrow">{label}</div>
      <div className="num" style={{ fontFamily: 'var(--display)', fontSize: 26, fontWeight: 540, marginTop: 4 }}>
        {Math.round(m.kcal).toLocaleString()} <span className="small muted" style={{ fontFamily: 'var(--font)' }}>kcal</span>
      </div>
      <MacroLine m={m} kcal={false} />
      <DetailLine m={m} className="tiny faint" />
      <div className="tiny faint mt-8">{sub}</div>
    </div>
  )
}
