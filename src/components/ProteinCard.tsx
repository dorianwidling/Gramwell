import { useMemo, useState } from 'react'
import { Check, Dna, Lock, MessageCircle, Plus, Target } from 'lucide-react'
import { CoachSheet } from './CoachSheet'
import { Sheet, useCountUp, useToast } from './ui'
import { useDiet, useFoods, useRecipes } from '../lib/hooks'
import { save, uid } from '../lib/db'
import { currentMeal, fmtG } from '../lib/nutrition'
import { aminoDay, closeTheGap, LIMITING_TIP, type GapOption } from '../lib/plant'
import { LIBRARY, libraryById } from '../lib/veganRecipes'
import { useFeed } from '../lib/recipeFeed'
import { ensureAI, requirePro, usePro } from '../lib/pro'
import { MEAL_LABEL, type Goals, type LogEntry, type Macros } from '../lib/types'

/** Today's protein: what's left, whether the mix is complete, and the fastest way to close the gap. */
export function ProteinCard({ logs, total, goals, date, isToday }: { logs: LogEntry[]; total: Macros; goals: Goals; date: string; isToday: boolean }) {
  const { pro } = usePro()
  const recipes = useRecipes()
  const feed = useFeed()
  const [open, setOpen] = useState(false)
  const [coach, setCoach] = useState(false)
  const gap = Math.round(goals.protein - total.protein)
  const protein = useCountUp(total.protein)
  const shownGap = Math.round(goals.protein - protein)
  const amino = useMemo(
    () => aminoDay(logs, (id) => recipes?.find((r) => r.id === id), (id) => (libraryById(id) ?? feed.find((r) => r.id === id))?.amino ?? null),
    [logs, recipes, feed],
  )
  const pct = Math.min(100, (protein / Math.max(1, goals.protein)) * 100)

  return (
    <section className="card mt-16 col gap-12 protein-card">
      <div className="row gap-12">
        <span className="pro-feature-icon">
          <Target size={17} />
        </span>
        <div className="grow">
          <div style={{ fontWeight: 650 }} className="num">
            {shownGap > 0 ? `${shownGap} g protein to go` : 'Protein goal hit'}
            {shownGap <= 0 && <Check size={16} style={{ color: 'var(--accent)', verticalAlign: -2, marginLeft: 6 }} />}
          </div>
          <div className="protein-track">
            <div style={{ width: `${pct}%` }} />
          </div>
        </div>
        {isToday && gap > 2 && (
          <button className="btn btn-accent btn-sm" onClick={async () => (await requirePro('gap')) && setOpen(true)}>
            {!pro && <Lock size={14} />} Close the gap
          </button>
        )}
      </div>

      {amino && (
        <button className="amino-line small" onClick={async () => void (!pro && (await requirePro('amino')))} disabled={pro}>
          <Dna size={15} />
          {!pro ? (
            <span className="muted">
              Is today's protein complete? <span className="pro-tag">Pro</span>
            </span>
          ) : amino.complete ? (
            <span>
              <b>Complete protein today.</b> <span className="muted">Lysine {Math.round(amino.lys * 100)}%, methionine {Math.round(amino.saa * 100)}% of need.</span>
            </span>
          ) : (
            <span>
              <b>{LIMITING_TIP[amino.limiting!].split('. ')[0]}.</b> <span className="muted">{LIMITING_TIP[amino.limiting!].split('. ')[1]}</span>
            </span>
          )}
        </button>
      )}

      <button className="amino-line small" onClick={async () => (await ensureAI('coach')) && setCoach(true)}>
        <MessageCircle size={15} />
        <span className={pro ? '' : 'muted'}>
          Ask the coach what to eat {!pro && <span className="pro-tag">Pro</span>}
        </span>
      </button>

      {coach && <CoachSheet logs={logs} total={total} goals={goals} onClose={() => setCoach(false)} />}
      {open && <GapSheet gap={gap} kcalLeft={goals.kcal - total.kcal} date={date} onClose={() => setOpen(false)} />}
    </section>
  )
}

function GapSheet({ gap, kcalLeft, date, onClose }: { gap: number; kcalLeft: number; date: string; onClose: () => void }) {
  const toast = useToast()
  const foods = useFoods()
  const diet = useDiet()
  const feed = useFeed()
  const meal = currentMeal()
  const options = useMemo(
    () => closeTheGap({ gap, kcalLeft, foods, library: [...feed, ...LIBRARY].map((r) => ({ id: r.id, name: r.name, servingGrams: r.servingGrams, per100: r.per100, plantBased: r.plantBased, ingredients: r.ingredients.map((i) => i.name) })), diet }),
    [gap, kcalLeft, foods, diet, feed],
  )

  async function log(o: GapOption) {
    await save('logs', { id: uid(), date, meal, refKind: o.refKind, refId: o.refId, name: o.name, grams: o.grams, per100: o.per100, createdAt: Date.now(), updatedAt: 0 })
    toast(`Added ${o.name} to ${MEAL_LABEL[meal]}`)
    onClose()
  }

  return (
    <Sheet title={`Close ${gap} g of protein`} onClose={onClose}>
      <div className="col gap-12">
        <div className="small muted num">
          Fewest calories first · {Math.max(0, Math.round(kcalLeft))} kcal left today
        </div>
        {options.length === 0 ? (
          <div className="card flat small">Nothing fits your food preferences. Check them in Settings.</div>
        ) : (
          <div className="list">
            {options.map((o) => (
              <div className="idea" key={o.key}>
                <div className="grow">
                  <div style={{ fontWeight: 600 }}>
                    {o.name} <span className="faint num" style={{ fontWeight: 500 }}>· {o.amount === `${Math.round(o.grams)} g` ? `${fmtG(o.grams)} g` : `${o.amount}, ${fmtG(o.grams)} g`}</span>
                  </div>
                  <div className="small num">
                    <span style={{ color: 'var(--protein)', fontWeight: 650 }}>+{Math.round(o.protein)} g protein</span>
                    <span className="muted"> · {Math.round(o.kcal)} kcal{!o.closes && ' · part of the way'}</span>
                  </div>
                </div>
                <button className="icon-btn" style={{ background: 'var(--surface-2)' }} onClick={() => void log(o)} aria-label={`Add ${o.name}`}>
                  <Plus />
                </button>
              </div>
            ))}
          </div>
        )}
        <div className="tiny faint">Tap + to log it to {MEAL_LABEL[meal]}. You can change the amount afterwards.</div>
      </div>
    </Sheet>
  )
}
