import { useEffect, useMemo, useState } from 'react'
import { Clock, ExternalLink, Plus } from 'lucide-react'
import { MacroLine, Sheet, useToast } from './ui'
import { save, uid } from '../lib/db'
import { useDiet } from '../lib/hooks'
import { currentMeal, fmtG, todayISO } from '../lib/nutrition'
import { refreshFeed, useFeed, type FeedIngredient, type FeedRecipe } from '../lib/recipeFeed'
import { feedFor } from '../lib/recipeSearch'
import { MEAL_LABEL } from '../lib/types'

const FIRST = 6

/** Logs one serving of a published or built-in recipe to the current meal. */
export async function logServing(r: Pick<FeedRecipe, 'id' | 'name' | 'servingGrams' | 'per100'>) {
  const meal = currentMeal()
  await save('logs', { id: uid(), date: todayISO(), meal, refKind: 'recipe', refId: r.id, name: r.name, grams: r.servingGrams, per100: r.per100, createdAt: Date.now(), updatedAt: 0 })
  return meal
}

/** The recipes published on Instagram and gramwell.app/recipes, newest first. New ones appear without an app update. */
export function RecipeFeed() {
  const toast = useToast()
  const feed = useFeed()
  const diet = useDiet()
  const [open, setOpen] = useState<FeedRecipe>()
  const [all, setAll] = useState(false)

  useEffect(() => {
    void refreshFeed()
    const back = () => document.visibilityState === 'visible' && void refreshFeed()
    document.addEventListener('visibilitychange', back)
    return () => document.removeEventListener('visibilitychange', back)
  }, [])

  const mine = useMemo(() => feedFor(feed, diet), [feed, diet])
  if (!mine.length) return null

  return (
    <section className="mt-24 col gap-12">
      <div>
        <div className="h2">Latest recipes</div>
        <div className="small muted">New ones appear here as we post them.</div>
      </div>
      <div className="recipe-grid">
        {(all ? mine : mine.slice(0, FIRST)).map((r) => (
          <div
            key={r.id}
            className="recipe-card feed-card"
            role="button"
            tabIndex={0}
            onClick={() => setOpen(r)}
            onKeyDown={(e) => e.key === 'Enter' && e.target === e.currentTarget && setOpen(r)}
          >
            <Cover r={r} />
            <div style={{ fontWeight: 620, lineHeight: 1.3 }}>{r.name}</div>
            <div className="row between" style={{ marginTop: 'auto' }}>
              <span className="tiny faint num">
                {r.minutes > 0 && <><Clock size={11} style={{ verticalAlign: -1 }} /> {r.minutes} min · </>}
                {Math.round(r.perServing.kcal)} kcal
              </span>
              <button
                className="icon-btn"
                style={{ width: 32, height: 32, background: 'var(--surface-2)' }}
                aria-label={`Log a serving of ${r.name}`}
                onClick={async (e) => {
                  e.stopPropagation()
                  toast(`Logged 1 serving of ${r.name} to ${MEAL_LABEL[await logServing(r)]}`)
                }}
              >
                <Plus size={16} />
              </button>
            </div>
          </div>
        ))}
      </div>
      {!all && mine.length > FIRST && (
        <button className="btn btn-soft" style={{ alignSelf: 'flex-start' }} onClick={() => setAll(true)}>
          See all {mine.length}
        </button>
      )}
      {open && <FeedDetail r={open} onClose={() => setOpen(undefined)} />}
    </section>
  )
}

/** The photo, or the protein number when there isn't one (or it can't load, e.g. offline). */
function Cover({ r, big }: { r: FeedRecipe; big?: boolean }) {
  const [broken, setBroken] = useState(false)
  const protein = `${Math.round(r.perServing.protein)}g`
  const photo = r.image && !broken
  return (
    <div className={`feed-cover${big ? ' big' : ''}`}>
      {photo ? (
        <>
          <img src={r.image} alt={r.imageAlt ?? r.name} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
          <span className="feed-chip num">{protein} protein</span>
        </>
      ) : (
        <div className="feed-num num">
          <b>{protein}</b>
          <span>protein</span>
        </div>
      )}
    </div>
  )
}

/** The small square in search results. */
export function FeedThumb({ r }: { r: FeedRecipe }) {
  const [broken, setBroken] = useState(false)
  return r.image && !broken ? (
    <img src={r.image} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
  ) : (
    <b className="num">{Math.round(r.perServing.protein)}g</b>
  )
}

function groups(list: FeedIngredient[]): { name?: string; items: FeedIngredient[] }[] {
  const out: { name?: string; items: FeedIngredient[] }[] = []
  for (const i of list) {
    const last = out[out.length - 1]
    if (last && last.name === i.group) last.items.push(i)
    else out.push({ name: i.group, items: [i] })
  }
  return out
}

export function FeedDetail({ r, onClose }: { r: FeedRecipe; onClose: () => void }) {
  const toast = useToast()
  return (
    <Sheet
      title={r.name}
      onClose={onClose}
      footer={
        <button
          className="btn btn-primary btn-block"
          onClick={async () => {
            toast(`Logged 1 serving to ${MEAL_LABEL[await logServing(r)]}`)
            onClose()
          }}
        >
          <Plus /> Log 1 serving
        </button>
      }
    >
      <div className="col gap-16 feed-text">
        <Cover r={r} big />
        <div className="small muted">{r.description}</div>
        <div className="col gap-8">
          <span className="small muted num">
            {r.minutes > 0 && `${r.minutes} min · `}serves {r.servings} · {Math.round(r.perServing.kcal)} kcal a serving
          </span>
          <MacroLine m={r.perServing} />
        </div>
        <div>
          <div className="eyebrow" style={{ marginBottom: 8 }}>Ingredients</div>
          {groups(r.ingredients).map((g, n) => (
            <div key={n} style={{ marginBottom: 12 }}>
              {g.name && <div className="small" style={{ fontWeight: 620, marginBottom: 6 }}>{g.name}</div>}
              <div className="list">
                {g.items.map((i, k) => (
                  <div className="list-item" key={k} style={{ padding: '9px 14px' }}>
                    <div className="grow small">
                      {i.name}
                      {i.note && <span className="faint">, {i.note}</span>}
                    </div>
                    {i.amount && <div className="small muted num" style={{ textAlign: 'right', maxWidth: '45%' }}>{i.amount}</div>}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div>
          <div className="eyebrow" style={{ marginBottom: 8 }}>Method</div>
          <ol className="small col gap-8" style={{ margin: 0, paddingLeft: 20 }}>
            {r.steps.map((s, i) => <li key={i}>{s}</li>)}
          </ol>
        </div>
        {r.tips.length > 0 && (
          <div>
            <div className="eyebrow" style={{ marginBottom: 8 }}>Tips</div>
            <ul className="small col gap-8" style={{ margin: 0, paddingLeft: 20 }}>
              {r.tips.map((s, i) => <li key={i}>{s}</li>)}
            </ul>
          </div>
        )}
        {r.reelUrl && (
          <a className="btn btn-soft" href={r.reelUrl} target="_blank" rel="noopener noreferrer">
            <ExternalLink /> Watch the reel
          </a>
        )}
        <div className="tiny faint">Logs the numbers above. The weight ({fmtG(r.servingGrams)} g a serving) is estimated from the ingredients.</div>
      </div>
    </Sheet>
  )
}
