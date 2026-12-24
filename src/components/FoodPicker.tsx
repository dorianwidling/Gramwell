import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, BookOpen, Camera, Check, ChevronRight, Minus, Plus, ScanBarcode, ScanText, Search, Star, UtensilsCrossed } from 'lucide-react'
import { DetailLine, MacroLine, NumberInput, Sheet, useToast } from './ui'
import { Scanner } from './Scanner'
import { FoodEditor } from './FoodEditor'
import { MealPhoto } from './MealPhoto'
import { BUILTIN_FOODS } from '../lib/builtinFoods'
import { matchScore } from '../lib/ingredients'
import { lookupBarcode, searchProducts } from '../lib/openFoodFacts'
import { recipeAsFood, rememberFood, useDiet, useFoods, useRecipes } from '../lib/hooks'
import { useFeed } from '../lib/recipeFeed'
import { feedFor } from '../lib/recipeSearch'
import { LIBRARY } from '../lib/veganRecipes'
import { db, getKV, setKV } from '../lib/db'
import { fmtG, forGrams } from '../lib/nutrition'
import { MEAL_LABEL, MEAL_SLOTS, type Food, type LogItem, type MealSlot } from '../lib/types'
import { ensureAI, usePro } from '../lib/pro'
import { ScoreBadge } from './ui'
import { countLabel, pieceOf } from '../lib/pieces'

type PickFood = Food & { isRecipe?: boolean }

export interface Picked {
  item: LogItem
  meal: MealSlot
}

interface Props {
  title?: string
  /** "log" lets you add several things in a row and pick the meal; "pick" returns one item */
  mode: 'log' | 'pick'
  meal?: MealSlot
  allowRecipes?: boolean
  /** start on the camera */
  startScanning?: boolean
  /** start on a specific food (e.g. editing an ingredient) */
  initialQuery?: string
  initialGrams?: number
  onPick: (p: Picked) => void | Promise<void>
  onClose: () => void
}

export function FoodPicker({ title, mode, meal: initialMeal = 'snacks', allowRecipes = true, startScanning, initialQuery = '', initialGrams, onPick, onClose }: Props) {
  const toast = useToast()
  const foods = useFoods()
  const recipes = useRecipes()
  const feed = useFeed()
  const diet = useDiet()
  const [q, setQ] = useState(initialQuery)
  const [view, setView] = useState<'search' | 'scan' | 'amount'>(startScanning ? 'scan' : 'search')
  const [selected, setSelected] = useState<PickFood>()
  const [remote, setRemote] = useState<Food[]>([])
  const [remoteState, setRemoteState] = useState<'idle' | 'loading' | 'error'>('idle')
  const [scanMsg, setScanMsg] = useState<string>()
  const [newFood, setNewFood] = useState<{ barcode?: string; photo?: File } | null>(null)
  const labelInput = useRef<HTMLInputElement>(null)
  const scanLabel = async () => (await ensureAI('label')) && labelInput.current?.click()
  const mealInput = useRef<HTMLInputElement>(null)
  const [mealPhoto, setMealPhoto] = useState<File>()
  const { pro } = usePro()
  const [meal, setMeal] = useState<MealSlot>(initialMeal)

  const local: PickFood[] = useMemo(() => {
    const mine = new Map(foods.map((f) => [f.id, f]))
    const all: PickFood[] = [...foods, ...BUILTIN_FOODS.filter((b) => !mine.has(b.id))]
    if (allowRecipes && recipes) all.push(...recipes.map(recipeAsFood))
    if (allowRecipes)
      for (const r of [...feedFor(feed, diet), ...LIBRARY])
        all.push({ id: r.id, name: r.name, per100: r.per100, portions: [{ label: '1 serving', grams: r.servingGrams }], source: 'builtin', updatedAt: 0, isRecipe: true })
    return all
  }, [foods, recipes, allowRecipes, feed, diet])

  const results = useMemo(() => {
    const query = q.trim().toLowerCase()
    if (!query) {
      return local
        .filter((f) => f.lastUsedAt || f.favorite)
        .sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite) || (b.lastUsedAt ?? 0) - (a.lastUsedAt ?? 0))
        .slice(0, 25)
    }
    return local
      .map((f) => {
        let s = matchScore(query, f)
        const n = f.name.toLowerCase()
        if (n.startsWith(query)) s += 0.3
        else if (n.includes(query)) s += 0.15
        if (f.lastUsedAt) s += 0.08
        if (f.isRecipe) s += 0.05
        return { f, s }
      })
      .filter((x) => x.s > 0.35)
      .sort((a, b) => b.s - a.s)
      .slice(0, 30)
      .map((x) => x.f)
  }, [q, local])

  // Packaged foods from Open Food Facts
  useEffect(() => {
    const query = q.trim()
    setRemote([])
    if (query.length < 3 || view !== 'search') return setRemoteState('idle')
    const ctrl = new AbortController()
    const t = setTimeout(async () => {
      setRemoteState('loading')
      try {
        const r = await searchProducts(query, ctrl.signal)
        setRemote(r)
        setRemoteState('idle')
      } catch (e) {
        if ((e as Error).name !== 'AbortError') setRemoteState('error')
      }
    }, 450)
    return () => {
      clearTimeout(t)
      ctrl.abort()
    }
  }, [q, view])

  async function onBarcode(code: string) {
    setScanMsg('Looking up ' + code + '…')
    const mine = await db.foods.where('barcode').equals(code).filter((f) => !f.deleted).first()
    if (mine) return choose(mine)
    try {
      const f = await lookupBarcode(code)
      if (f) return choose(f)
      setScanMsg(undefined)
      setNewFood({ barcode: code })
      toast("That barcode isn't in the database yet. Add it once and it's saved.")
    } catch {
      setScanMsg("Couldn't reach the food database. Check your connection and try again.")
    }
  }

  function choose(f: PickFood) {
    setSelected(f)
    setScanMsg(undefined)
    setView('amount')
  }

  async function confirm(grams: number) {
    if (!selected) return
    const item: LogItem = { refKind: selected.isRecipe ? 'recipe' : 'food', refId: selected.id, name: selected.brand ? `${selected.name} · ${selected.brand}` : selected.name, grams, per100: selected.per100 }
    if (selected.isRecipe) await db.recipes.update(selected.id, { lastUsedAt: Date.now() })
    else await rememberFood(selected)
    await setKV(`lastGrams.${selected.id}`, grams)
    await onPick({ item, meal })
    if (mode === 'pick') return onClose()
    toast(`Added ${fmtG(grams)} g to ${MEAL_LABEL[meal]}`)
    setSelected(undefined)
    setQ('')
    setView('search')
  }

  const back = view !== 'search' ? (
    <button className="icon-btn" onClick={() => { setView('search'); setSelected(undefined) }} aria-label="Back">
      <ArrowLeft />
    </button>
  ) : null

  return (
    <>
      <Sheet
        tall
        title={
          <div className="row gap-8">
            {back}
            {view === 'amount' ? 'How much?' : view === 'scan' ? 'Scan barcode' : (title ?? 'Add food')}
          </div>
        }
        onClose={onClose}
      >
        {view === 'search' && (
          <div className="col gap-16">
            <div className="row gap-8">
              <div className="search grow">
                <Search />
                <input className="input" placeholder="Search foods, recipes, brands" value={q} onChange={(e) => setQ(e.target.value)} autoFocus={!startScanning && window.innerWidth > 700} />
              </div>
              <button className="btn btn-soft" style={{ height: 46, padding: '0 14px' }} onClick={() => setView('scan')} aria-label="Scan barcode" title="Scan barcode">
                <ScanBarcode />
              </button>
              <button className="btn btn-soft" style={{ height: 46, padding: '0 14px' }} onClick={scanLabel} aria-label="Scan nutrition label" title="Scan nutrition label">
                <ScanText />
              </button>
            </div>

            {!q && mode === 'log' && (
              <button className="list-item card flat meal-photo-row" onClick={async () => (await ensureAI('meal')) && mealInput.current?.click()}>
                <span className="meal-photo-icon"><UtensilsCrossed /></span>
                <div className="grow">
                  <div style={{ fontWeight: 600 }}>Eating out? {!pro && <span className="pro-tag">Pro</span>}</div>
                  <div className="small muted">Snap your plate and get a macro estimate</div>
                </div>
                <ChevronRight size={18} className="faint" />
              </button>
            )}

            {!q && results.length === 0 && (
              <div className="empty small">
                Search for an ingredient or brand, or scan a barcode or nutrition label.
                <br />
                Foods you use show up here for quick access.
              </div>
            )}
            {results.length > 0 && (
              <div className="col gap-8">
                <div className="eyebrow">{q ? allowRecipes ? 'Foods and recipes' : 'Your foods and ingredients' : 'Recent'}</div>
                <div className="list">
                  {results.map((f) => (
                    <FoodRow key={f.id} f={f} onClick={() => choose(f)} />
                  ))}
                </div>
              </div>
            )}
            {q.trim().length >= 3 && (
              <div className="col gap-8">
                <div className="row between">
                  <div className="eyebrow">Packaged foods</div>
                  {remoteState === 'loading' && <span className="spinner faint" style={{ width: 14, height: 14 }} />}
                </div>
                {remoteState === 'error' && <div className="small muted">Couldn't reach the food database right now.</div>}
                {remote.length > 0 && (
                  <div className="list">
                    {remote.map((f) => (
                      <FoodRow key={f.id} f={f} onClick={() => choose(f)} />
                    ))}
                  </div>
                )}
                {remoteState === 'idle' && remote.length === 0 && <div className="small faint">No packaged matches.</div>}
              </div>
            )}
            <button className="btn btn-ghost" onClick={() => setNewFood({})}>
              <Plus /> Create a food
            </button>
          </div>
        )}

        {view === 'scan' && (
          <div className="col gap-16">
            <Scanner onCode={onBarcode} />
            {scanMsg && <div className="small muted" style={{ textAlign: 'center' }}>{scanMsg}</div>}
            <button className="btn btn-soft" style={{ alignSelf: 'center' }} onClick={scanLabel}>
              <Camera /> No barcode? Scan the label
            </button>
          </div>
        )}

        {view === 'amount' && selected && (
          <AmountView food={selected} mode={mode} meal={meal} setMeal={setMeal} initialGrams={initialGrams} onConfirm={confirm} />
        )}
      </Sheet>
      <input
        ref={labelInput}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) setNewFood({ photo: f })
        }}
      />
      <input
        ref={mealInput}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) setMealPhoto(f)
        }}
      />
      {mealPhoto && (
        <MealPhoto
          file={mealPhoto}
          meal={meal}
          onClose={() => setMealPhoto(undefined)}
          onLog={async (items, m) => {
            for (const item of items) await onPick({ item, meal: m })
            setMealPhoto(undefined)
            toast(`Added your meal estimate to ${MEAL_LABEL[m]}`)
            onClose()
          }}
        />
      )}
      {newFood && (
        <FoodEditor
          barcode={newFood.barcode}
          photo={newFood.photo}
          onClose={() => setNewFood(null)}
          onSaved={(f) => choose(f)}
        />
      )}
    </>
  )
}

function FoodRow({ f, onClick }: { f: PickFood; onClick: () => void }) {
  const tag = f.isRecipe ? 'Recipe' : f.brand ? f.brand : f.source === 'builtin' ? 'Generic' : f.source === 'custom' ? 'My food' : ''
  return (
    <button className="list-item" onClick={onClick}>
      {f.isRecipe ? <BookOpen size={18} className="faint" style={{ flex: 'none' }} /> : f.favorite ? <Star size={18} style={{ flex: 'none', color: 'var(--carbs)' }} /> : null}
      <div className="grow">
        <div className="ellipsis" style={{ fontWeight: 560 }}>{f.name}</div>
        <div className="small faint ellipsis">
          {tag && <>{tag} · </>}
          {Math.round(f.per100.kcal)} kcal · {Math.round(f.per100.protein)}p per 100 g
        </div>
      </div>
      <ScoreBadge m={f.per100} />
      <Plus size={18} className="faint" style={{ flex: 'none' }} />
    </button>
  )
}

function AmountView({
  food,
  mode,
  meal,
  setMeal,
  initialGrams,
  onConfirm,
}: {
  food: PickFood
  mode: 'log' | 'pick'
  meal: MealSlot
  setMeal: (m: MealSlot) => void
  initialGrams?: number
  onConfirm: (grams: number) => void
}) {
  const piece = food.isRecipe ? null : pieceOf(food)
  const [grams, setGrams] = useState<number>(initialGrams ?? (piece ? piece.grams : (food.portions?.[0]?.grams ?? 100)))
  // Count-friendly foods (nuggets, patties, eggs) open in pieces; you can switch to grams any time.
  const [byCount, setByCount] = useState(!!piece && (!initialGrams || Math.abs(initialGrams / piece.grams - Math.round(initialGrams / piece.grams)) < 0.05))
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (initialGrams) return
    void getKV<number>(`lastGrams.${food.id}`).then((g) => g && setGrams(g))
    if (piece) void getKV<boolean>(`byCount.${food.id}`).then((v) => v !== undefined && v !== null && setByCount(v))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [food.id, initialGrams])
  const switchMode = (v: boolean) => {
    setByCount(v)
    void setKV(`byCount.${food.id}`, v)
    if (v && piece) setGrams(Math.max(1, Math.round(grams / piece.grams)) * piece.grams)
  }
  const count = piece ? Math.round((grams / piece.grams) * 10) / 10 : 0
  const setCount = (n: number) => piece && setGrams(Math.round(Math.max(0, n) * piece.grams * 10) / 10)
  const m = forGrams(food.per100, grams)
  const quick = [50, 100, 150, 200]
  return (
    <div className="col gap-24">
      <div style={{ textAlign: 'center' }}>
        <div className="h2">{food.name}</div>
        {food.brand && <div className="small muted">{food.brand}</div>}
      </div>
      {piece && (
        <div className="seg" style={{ alignSelf: 'center', marginBottom: -8 }}>
          <button aria-pressed={byCount} onClick={() => switchMode(true)}>Pieces</button>
          <button aria-pressed={!byCount} onClick={() => switchMode(false)}>Grams</button>
        </div>
      )}
      {piece && byCount ? (
        <div>
          <div className="count-input">
            <button className="icon-btn" aria-label="One less" disabled={count <= 0.5} onClick={() => setCount(count > 1 ? Math.ceil(count) - 1 : 0.5)}>
              <Minus />
            </button>
            <NumberInput value={count} onChange={setCount} className="" autoFocus ariaLabel={`Number of ${piece.name}`} style={{ width: `${Math.max(1, String(count).length) * 0.62 + 0.3}em` }} />
            <button className="icon-btn" aria-label="One more" onClick={() => setCount(Math.floor(count) + 1)}>
              <Plus />
            </button>
          </div>
          <div className="small muted center" style={{ marginTop: -4 }}>
            {countLabel(count, piece.name).replace(/^[\d.]+ /, '')} · {fmtG(grams)} g
          </div>
          <div className="chips mt-16" style={{ justifyContent: 'center', flexWrap: 'wrap' }}>
            {[1, 2, 3, 4, 6].map((n) => (
              <button key={n} className="chip" aria-pressed={count === n} onClick={() => setCount(n)}>
                {countLabel(n, piece.name)}
              </button>
            ))}
          </div>
        </div>
      ) : (
      <div>
        <div className="gram-input">
          <NumberInput value={grams} onChange={setGrams} className="" autoFocus ariaLabel="Grams" style={{ width: `${Math.max(1, String(grams).length) * 0.62 + 0.3}em` }} />
          <span>g</span>
        </div>
        <div className="chips" style={{ justifyContent: 'center', flexWrap: 'wrap' }}>
          {food.portions?.map((p) => (
            <button key={p.label} className="chip" aria-pressed={grams === p.grams} onClick={() => setGrams(p.grams)}>
              {p.label} · {fmtG(p.grams)} g
            </button>
          ))}
          {quick.map((g) => (
            <button key={g} className="chip" aria-pressed={grams === g} onClick={() => setGrams(g)}>
              {g} g
            </button>
          ))}
        </div>
      </div>
      )}
      <div className="card flat" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', textAlign: 'center', padding: '16px 8px' }}>
        {(
          [
            ['kcal', m.kcal, 'var(--ink)'],
            ['protein', m.protein, 'var(--protein)'],
            ['carbs', m.carbs, 'var(--carbs)'],
            ['fat', m.fat, 'var(--fat)'],
          ] as [string, number, string][]
        ).map(([label, v, color]) => (
          <div key={label}>
            <div className="num" style={{ fontFamily: 'var(--display)', fontSize: 24, fontWeight: 540, color }}>
              {label === 'kcal' ? Math.round(v) : fmtG(v)}
            </div>
            <div className="tiny muted">{label === 'kcal' ? 'kcal' : label + ' g'}</div>
          </div>
        ))}
      </div>
      <div style={{ display: 'flex', justifyContent: 'center', marginTop: -12 }}>
        <DetailLine m={m} />
      </div>
      {mode === 'log' && (
        <div className="seg" style={{ alignSelf: 'center' }}>
          {MEAL_SLOTS.map((s) => (
            <button key={s} aria-pressed={meal === s} onClick={() => setMeal(s)}>
              {MEAL_LABEL[s]}
            </button>
          ))}
        </div>
      )}
      <button
        className="btn btn-primary btn-block"
        style={{ height: 52 }}
        disabled={!grams || busy}
        onClick={async () => {
          setBusy(true)
          try {
            await onConfirm(grams)
          } finally {
            setBusy(false)
          }
        }}
      >
        <Check /> {mode === 'log' ? `Add to ${MEAL_LABEL[meal]}` : 'Use this amount'}
      </button>
      <div className="row gap-8 small faint" style={{ justifyContent: 'center', flexWrap: 'wrap' }}>
        <MacroLine m={food.per100} />
        <span>per 100 g</span>
      </div>
    </div>
  )
}
