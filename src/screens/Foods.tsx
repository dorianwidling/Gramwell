import { useMemo, useState } from 'react'
import { Plus, Search, Star } from 'lucide-react'
import { useFoods } from '../lib/hooks'
import { FoodEditor } from '../components/FoodEditor'
import { BUILTIN_FOODS } from '../lib/builtinFoods'
import { matchScore } from '../lib/ingredients'
import { save } from '../lib/db'
import type { Food } from '../lib/types'

export function Foods() {
  const foods = useFoods()
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState<{ food?: Food } | null>(null)

  const list = useMemo(() => {
    const mine = new Map(foods.map((f) => [f.id, f]))
    const all = [...foods, ...BUILTIN_FOODS.filter((b) => !mine.has(b.id))]
    const query = q.trim().toLowerCase()
    if (!query) return foods.slice().sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite) || a.name.localeCompare(b.name))
    return all
      .map((f) => ({ f, s: matchScore(query, f) + (f.name.toLowerCase().includes(query) ? 0.2 : 0) }))
      .filter((x) => x.s > 0.35)
      .sort((a, b) => b.s - a.s)
      .slice(0, 60)
      .map((x) => x.f)
  }, [foods, q])

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="h1">Foods</h1>
          <div className="muted small mt-8">Foods you've used, scanned or created. All values per 100 g.</div>
        </div>
        <button className="btn btn-primary" onClick={() => setEditing({})}>
          <Plus /> New
        </button>
      </div>
      <div className="search">
        <Search />
        <input className="input" placeholder="Search your foods and ingredients" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="mt-16">
        {list.length === 0 ? (
          <div className="card empty small">{q ? 'No matches.' : 'Foods appear here once you log, scan or create them.'}</div>
        ) : (
          <div className="list">
            {list.map((f) => (
              <div key={f.id} className="list-item">
                <button
                  className="icon-btn"
                  style={{ width: 32, height: 32, color: f.favorite ? 'var(--carbs)' : 'var(--ink-3)' }}
                  aria-label={f.favorite ? 'Unstar' : 'Star'}
                  onClick={() => void save('foods', { ...f, favorite: !f.favorite })}
                >
                  <Star size={17} fill={f.favorite ? 'currentColor' : 'none'} />
                </button>
                <button className="grow" style={{ textAlign: 'left', minWidth: 0 }} onClick={() => setEditing({ food: f })}>
                  <div className="ellipsis" style={{ fontWeight: 560 }}>{f.name}</div>
                  <div className="small faint ellipsis">
                    {f.brand ? `${f.brand} · ` : f.source === 'builtin' ? 'Generic · ' : ''}
                    {Math.round(f.per100.kcal)} kcal · {Math.round(f.per100.protein)}p {Math.round(f.per100.carbs)}c {Math.round(f.per100.fat)}f
                  </div>
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
      {editing && <FoodEditor food={editing.food} onClose={() => setEditing(null)} />}
    </div>
  )
}
