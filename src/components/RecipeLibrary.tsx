import { useState } from 'react'
import { Clock, Lock, Plus, BookmarkPlus } from 'lucide-react'
import { MacroLine, Sheet, useToast } from './ui'
import { save, uid } from '../lib/db'
import { currentMeal, fmtG, todayISO } from '../lib/nutrition'
import { LIBRARY, type LibraryRecipe } from '../lib/veganRecipes'
import { requirePro, usePro } from '../lib/pro'
import { MEAL_LABEL } from '../lib/types'

async function logServing(r: LibraryRecipe) {
  const meal = currentMeal()
  await save('logs', { id: uid(), date: todayISO(), meal, refKind: 'recipe', refId: r.id, name: r.name, grams: r.servingGrams, per100: r.per100, createdAt: Date.now(), updatedAt: 0 })
  return meal
}

/** Gramwell's own vegan recipes: quick ones and nicer meals, each one tap to log. */
export function RecipeLibrary() {
  const { pro } = usePro()
  const toast = useToast()
  const [kind, setKind] = useState<'quick' | 'nice'>('quick')
  const [open, setOpen] = useState<LibraryRecipe>()
  const list = LIBRARY.filter((r) => r.kind === kind).sort((a, b) => Number(b.free) - Number(a.free) || b.perServing.protein - a.perServing.protein)
  const locked = (r: LibraryRecipe) => !r.free && !pro

  async function quickLog(r: LibraryRecipe) {
    if (locked(r) && !(await requirePro('library'))) return
    const meal = await logServing(r)
    toast(`Logged 1 serving of ${r.name} to ${MEAL_LABEL[meal]}`)
  }

  return (
    <section className="mt-24 col gap-12">
      <div className="row between wrap gap-8">
        <div className="h2">Gramwell recipes</div>
        <div className="seg">
          <button aria-pressed={kind === 'quick'} onClick={() => setKind('quick')}>Quick &amp; easy</button>
          <button aria-pressed={kind === 'nice'} onClick={() => setKind('nice')}>Something nicer</button>
        </div>
      </div>
      <div className="recipe-grid">
        {list.map((r) => (
          <div
            key={r.id}
            className="recipe-card"
            role="button"
            tabIndex={0}
            onClick={async () => (!locked(r) || (await requirePro('library'))) && setOpen(r)}
          >
            {locked(r) && <Lock size={14} className="lock" />}
            <span className="emoji" aria-hidden>{r.emoji}</span>
            <div style={{ fontWeight: 620, lineHeight: 1.3 }}>{r.name}</div>
            <span className="protein-tag num">+{Math.round(r.perServing.protein)}g protein</span>
            <div className="row between">
              <span className="tiny faint num">
                <Clock size={11} style={{ verticalAlign: -1 }} /> {r.minutes} min · {Math.round(r.perServing.kcal)} kcal
              </span>
              <button
                className="icon-btn"
                style={{ width: 32, height: 32, background: 'var(--surface-2)' }}
                aria-label={`Log a serving of ${r.name}`}
                onClick={(e) => {
                  e.stopPropagation()
                  void quickLog(r)
                }}
              >
                <Plus size={16} />
              </button>
            </div>
          </div>
        ))}
      </div>
      {!pro && <div className="tiny faint">Recipes with a lock are part of Gramwell Pro.</div>}
      {open && <RecipeDetail r={open} onClose={() => setOpen(undefined)} />}
    </section>
  )
}

function RecipeDetail({ r, onClose }: { r: LibraryRecipe; onClose: () => void }) {
  const toast = useToast()
  return (
    <Sheet
      title={`${r.emoji} ${r.name}`}
      onClose={onClose}
      footer={
        <div className="row gap-8">
          <button
            className="btn btn-soft"
            onClick={async () => {
              await save('recipes', { id: uid(), name: r.name, servings: r.servings, ingredients: r.ingredients.map((i) => ({ ...i, key: uid() })), notes: r.steps.map((s, i) => `${i + 1}. ${s}`).join('\n'), updatedAt: 0 })
              toast('Saved to your recipes, where you can change it.')
            }}
          >
            <BookmarkPlus /> Save a copy
          </button>
          <button
            className="btn btn-primary grow"
            onClick={async () => {
              const meal = await logServing(r)
              toast(`Logged 1 serving to ${MEAL_LABEL[meal]}`)
              onClose()
            }}
          >
            <Plus /> Log 1 serving
          </button>
        </div>
      }
    >
      <div className="col gap-16">
        <div className="row gap-8 wrap">
          <span className="protein-tag num">+{Math.round(r.perServing.protein)}g protein</span>
          <span className="small muted num">
            {r.minutes} min · serves {r.servings} · {Math.round(r.perServing.kcal)} kcal a serving
          </span>
        </div>
        <MacroLine m={r.perServing} />
        <div>
          <div className="eyebrow" style={{ marginBottom: 8 }}>Ingredients</div>
          <div className="list">
            {r.ingredients.map((i) => (
              <div className="list-item" key={i.key} style={{ padding: '9px 14px' }}>
                <div className="grow small">{i.name}</div>
                <div className="small muted num">{fmtG(i.grams)} g</div>
              </div>
            ))}
          </div>
        </div>
        <div>
          <div className="eyebrow" style={{ marginBottom: 8 }}>Method</div>
          <ol className="small col gap-8" style={{ margin: 0, paddingLeft: 20 }}>
            {r.steps.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ol>
        </div>
        <div className="tiny faint">Weights are raw or dry, as you'd measure them. A serving is the whole batch divided by {r.servings}.</div>
      </div>
    </Sheet>
  )
}
