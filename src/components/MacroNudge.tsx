import { useEffect, useState } from 'react'
import { Plus, Sparkles } from 'lucide-react'
import { MacroLine, Sheet, useToast } from './ui'
import { getIdeas, type Idea } from '../lib/ai'
import { ensureAI } from '../lib/pro'
import { save, uid } from '../lib/db'
import { useDiet, useFoods } from '../lib/hooks'
import { currentMeal, fmtG, forGrams, round } from '../lib/nutrition'
import { dietForAI, fitsDiet, suggestableNames } from '../lib/plant'
import { MEAL_LABEL, type Goals, type Macros } from '../lib/types'

/** Smallest gaps worth bothering you about. */
const MIN_GAP = { protein: 15, carbs: 25, fat: 10, fiber: 8 } as const
type GapKey = keyof typeof MIN_GAP
const LABEL: Record<GapKey, string> = { protein: 'protein', carbs: 'carbs', fat: 'fat', fiber: 'fibre' }

/**
 * Only speaks up once most of the day's calories are used and a macro target is still well short.
 * Early in the day, or with nothing logged, it stays out of the way.
 */
export function nudgeFor(total: Macros, goals: Goals): { key: GapKey; left: number; kcalLeft: number } | null {
  const kcalLeft = goals.kcal - total.kcal
  if (total.kcal < goals.kcal * 0.65 || kcalLeft < 60) return null
  const gaps = (Object.keys(MIN_GAP) as GapKey[])
    .map((k) => {
      const target = goals[k]
      if (!target) return null
      const left = target - (total[k] ?? 0)
      return left >= MIN_GAP[k] ? { key: k, left, rel: left / target } : null
    })
    .filter((g): g is { key: GapKey; left: number; rel: number } => !!g)
    .sort((a, b) => b.rel - a.rel)
  return gaps[0] ? { key: gaps[0].key, left: gaps[0].left, kcalLeft } : null
}

const cache = new Map<string, { headline: string; ideas: Idea[] }>()

export function MacroNudge({ total, goals, date }: { total: Macros; goals: Goals; date: string }) {
  const [open, setOpen] = useState(false)
  const n = nudgeFor(total, goals)
  if (!n) return null
  return (
    <>
      <button className="nudge" onClick={async () => (await ensureAI('suggest')) && setOpen(true)}>
        <Sparkles /> {Math.round(n.left)} g {LABEL[n.key]} to go · Ideas
      </button>
      {open && <IdeasSheet total={total} goals={goals} date={date} onClose={() => setOpen(false)} />}
    </>
  )
}

function IdeasSheet({ total, goals, date, onClose }: { total: Macros; goals: Goals; date: string; onClose: () => void }) {
  const toast = useToast()
  const foods = useFoods()
  const diet = useDiet()
  const [res, setRes] = useState<{ headline: string; ideas: Idea[] }>()
  const [error, setError] = useState<string>()
  const meal = currentMeal()

  const left = {
    kcal: Math.round(goals.kcal - total.kcal),
    protein: Math.round(goals.protein - total.protein),
    carbs: Math.round(goals.carbs - total.carbs),
    fat: Math.round(goals.fat - total.fat),
    ...(goals.fiber ? { fiber: Math.round(goals.fiber - (total.fiber ?? 0)) } : {}),
  }
  const dietText = dietForAI(diet)
  const key = `${date}:${JSON.stringify(left)}:${dietText}`

  useEffect(() => {
    const hit = cache.get(key)
    if (hit) return setRes(hit)
    const recent = suggestableNames(
      foods
        .filter((f) => f.lastUsedAt || f.favorite)
        .sort((a, b) => (b.lastUsedAt ?? 0) - (a.lastUsedAt ?? 0))
        .map((f) => f.name),
      diet,
    ).slice(0, 30)
    const now = new Date()
    getIdeas({
      local_time: now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      left_today: left,
      eaten_today: { kcal: round(total.kcal), protein: round(total.protein), carbs: round(total.carbs), fat: round(total.fat), fiber: round(total.fiber ?? 0), sugar: round(total.sugar ?? 0) },
      targets: goals,
      recent_foods: recent,
      diet_and_preferences: dietText,
    }).then(
      (r) => {
        // Belt and braces: never show an idea Gramwell wouldn't suggest, whatever the AI returned.
        const safe = { ...r, ideas: r.ideas.filter((i) => fitsDiet(i.name, diet)) }
        cache.set(key, safe)
        setRes(safe)
      },
      (e) => setError((e as Error).message),
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  async function logIdea(i: Idea) {
    await save('logs', { id: uid(), date, meal, refKind: 'food', name: i.name, grams: i.grams, per100: i.per100, createdAt: Date.now(), updatedAt: 0 })
    toast(`Added ${i.name} to ${MEAL_LABEL[meal]}`)
    onClose()
  }

  return (
    <Sheet title="Ideas to finish the day" onClose={onClose}>
      <div className="col gap-16">
        <div className="small muted num">
          {left.kcal} kcal left · {Math.max(0, left.protein)} g protein · {Math.max(0, left.carbs)} g carbs · {Math.max(0, left.fat)} g fat
          {'fiber' in left ? ` · ${Math.max(0, left.fiber!)} g fibre` : ''}
        </div>
        {error ? (
          <div className="card flat small">{error}</div>
        ) : !res ? (
          <div className="col gap-8">
            {[0, 1, 2].map((i) => (
              <div key={i} className="skeleton" style={{ height: 68 }} />
            ))}
          </div>
        ) : (
          <>
            <div style={{ fontWeight: 600 }}>{res.headline}</div>
            <div className="list">
              {res.ideas.map((i) => {
                const m = forGrams(i.per100, i.grams)
                return (
                  <div className="idea" key={i.name}>
                    <div className="grow">
                      <div style={{ fontWeight: 600 }}>
                        {i.name} <span className="faint num" style={{ fontWeight: 500 }}>· {fmtG(i.grams)} g</span>
                      </div>
                      <div className="small muted">{i.why}</div>
                      <MacroLine m={m} />
                    </div>
                    <button className="icon-btn" style={{ background: 'var(--surface-2)' }} onClick={() => void logIdea(i)} aria-label={`Add ${i.name}`}>
                      <Plus />
                    </button>
                  </div>
                )
              })}
            </div>
            <div className="tiny faint">Tap + to log it to {MEAL_LABEL[meal]}. You can change the amount afterwards.</div>
          </>
        )}
      </div>
    </Sheet>
  )
}
