import { useMemo, useState, type ReactNode } from 'react'
import { BookOpen, ChevronRight, Plus, Search } from 'lucide-react'
import { FeedDetail, FeedThumb, logServing } from './RecipeFeed'
import { RecipeDetail } from './RecipeLibrary'
import { useToast } from './ui'
import { useDiet, useRecipes } from '../lib/hooks'
import { useFeed } from '../lib/recipeFeed'
import { FILTERS, SORTS, feedFor, findable, findRecipes, type FilterId, type Found, type SortId } from '../lib/recipeSearch'
import { MEAL_LABEL, type Recipe } from '../lib/types'
import { LIBRARY } from '../lib/veganRecipes'

/** Search, filters and sorting over every recipe. Shows `children` (the normal screen) until something is typed or picked. */
export function RecipeFinder({ onOpenMine, children }: { onOpenMine: (r: Recipe) => void; children: ReactNode }) {
  const toast = useToast()
  const feed = useFeed()
  const diet = useDiet()
  const mine = useRecipes()
  const [q, setQ] = useState('')
  const [filters, setFilters] = useState<FilterId[]>([])
  const [sort, setSort] = useState<SortId>('best')
  const [open, setOpen] = useState<Found>()

  const all = useMemo(() => findable(feedFor(feed, diet), LIBRARY, mine ?? []), [feed, diet, mine])
  const results = useMemo(() => findRecipes(all, q, filters, sort), [all, q, filters, sort])
  const active = !!q.trim() || filters.length > 0
  const clear = () => {
    setQ('')
    setFilters([])
    setSort('best')
  }

  return (
    <>
      <div className="col gap-12" style={{ marginBottom: 16 }}>
        <div className="search">
          <Search />
          <input className="input" type="search" enterKeyHint="search" placeholder="Search recipes or ingredients" aria-label="Search recipes or ingredients" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="chips" role="group" aria-label="Filters">
          {FILTERS.map((f) => (
            <button key={f.id} className="chip" aria-pressed={filters.includes(f.id)} onClick={() => setFilters((x) => (x.includes(f.id) ? x.filter((y) => y !== f.id) : [...x, f.id]))}>
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {!active ? (
        children
      ) : (
        <section className="col gap-12">
          <div className="row between gap-8">
            <div className="small muted num" aria-live="polite">
              {results.length} {results.length === 1 ? 'recipe' : 'recipes'}
              <button className="find-clear" onClick={clear}>Clear</button>
            </div>
            <select className="find-sort" aria-label="Sort recipes" value={sort} onChange={(e) => setSort(e.target.value as SortId)}>
              {SORTS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
          </div>
          {results.length === 0 ? (
            <div className="card empty small">No recipes match that. Try one ingredient, like tofu or lentils.</div>
          ) : (
            <div className="list">
              {results.map((r) => (
                <div className="list-item" key={r.id}>
                  <button className="row gap-12 grow" style={{ textAlign: 'left', minWidth: 0 }} onClick={() => (r.kind === 'mine' ? onOpenMine(r.recipe) : setOpen(r))}>
                    <span className="find-thumb" aria-hidden>
                      {r.kind === 'feed' ? <FeedThumb r={r.recipe} /> : r.kind === 'library' ? r.recipe.emoji : <BookOpen size={20} className="faint" />}
                    </span>
                    <span className="grow" style={{ minWidth: 0 }}>
                      <span style={{ display: 'block', fontWeight: 580, lineHeight: 1.3 }}>{r.name}</span>
                      <span className="small faint num">
                        {[r.perServing && `${Math.round(r.perServing.protein)}g protein`, r.perServing && `${Math.round(r.perServing.kcal)} kcal`, r.minutes && `${r.minutes} min`, r.kind === 'mine' && 'Your recipe'].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                  </button>
                  {r.kind === 'mine' ? (
                    <ChevronRight size={18} className="faint" />
                  ) : (
                    <button className="icon-btn" style={{ background: 'var(--surface-2)' }} aria-label={`Log a serving of ${r.name}`} onClick={async () => toast(`Logged 1 serving of ${r.name} to ${MEAL_LABEL[await logServing(r.recipe)]}`)}>
                      <Plus />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}
      {open?.kind === 'feed' && <FeedDetail r={open.recipe} onClose={() => setOpen(undefined)} />}
      {open?.kind === 'library' && <RecipeDetail r={open.recipe} onClose={() => setOpen(undefined)} />}
    </>
  )
}
