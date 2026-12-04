import { useState } from 'react'
import { Plus, Trash2, Zap } from 'lucide-react'
import { MacroLine, NumberInput, Sheet, useToast } from '../components/ui'
import { FoodPicker } from '../components/FoodPicker'
import { usePresets } from '../lib/hooks'
import { remove, save, uid } from '../lib/db'
import { fmtG, forGrams, sumItems, todayISO } from '../lib/nutrition'
import { MEAL_LABEL, MEAL_SLOTS, type LogItem, type Preset } from '../lib/types'
import { logPreset } from './Today'

export function Presets() {
  const presets = usePresets()
  const toast = useToast()
  const [editing, setEditing] = useState<{ preset: Preset; isNew?: boolean } | null>(null)

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="h1">Presets</h1>
          <div className="muted small mt-8">Your regular breakfasts and snacks, logged in one tap from Today.</div>
        </div>
        <button className="btn btn-primary" onClick={() => setEditing({ isNew: true, preset: { id: uid(), name: '', meal: 'breakfast', items: [], updatedAt: 0 } })}>
          <Plus /> New
        </button>
      </div>

      {presets && presets.length === 0 && (
        <div className="card empty">
          <Zap size={28} className="faint" />
          <div className="h3 mt-8" style={{ color: 'var(--ink)' }}>No presets yet</div>
          <div className="small mt-8">Create one here, or log a meal on Today and tap the bookmark to save it.</div>
        </div>
      )}

      {MEAL_SLOTS.map((slot) => {
        const list = (presets ?? []).filter((p) => p.meal === slot)
        if (!list.length) return null
        return (
          <section key={slot} className="mt-24">
            <div className="eyebrow" style={{ marginBottom: 8 }}>{MEAL_LABEL[slot]}</div>
            <div className="list">
              {list.map((p) => {
                const m = sumItems(p.items)
                return (
                  <div key={p.id} className="list-item">
                    <button className="grow" style={{ textAlign: 'left', minWidth: 0 }} onClick={() => setEditing({ preset: p })}>
                      <div className="ellipsis" style={{ fontWeight: 580 }}>{p.emoji ? `${p.emoji} ` : ''}{p.name}</div>
                      <div className="small faint ellipsis">{p.items.map((i) => i.name).join(', ')}</div>
                      <div className="mt-8"><MacroLine m={m} /></div>
                    </button>
                    <button
                      className="btn btn-soft btn-sm"
                      onClick={async () => {
                        await logPreset(p, todayISO())
                        toast(`Logged ${p.name} for today`)
                      }}
                    >
                      <Zap size={15} /> Log
                    </button>
                  </div>
                )
              })}
            </div>
          </section>
        )
      })}

      {editing && <PresetEditor initial={editing.preset} isNew={editing.isNew} onClose={() => setEditing(null)} />}
    </div>
  )
}

const EMOJIS = ['', '🥣', '🍳', '🥞', '🥤', '🍌', '🍎', '🥜', '🧀', '🥗', '🍫', '☕']

function PresetEditor({ initial, isNew, onClose }: { initial: Preset; isNew?: boolean; onClose: () => void }) {
  const toast = useToast()
  const [p, setP] = useState<Preset>(initial)
  const [picking, setPicking] = useState<{ index?: number } | null>(null)
  const total = sumItems(p.items)
  const setItem = (i: number, patch: Partial<LogItem>) => setP((x) => ({ ...x, items: x.items.map((it, j) => (j === i ? { ...it, ...patch } : it)) }))

  return (
    <>
      <Sheet
        tall
        title={isNew ? 'New preset' : 'Edit preset'}
        onClose={onClose}
        footer={
          <div className="row">
            {!isNew && (
              <button className="btn btn-ghost btn-danger" onClick={async () => { await remove('presets', p.id); toast('Preset deleted'); onClose() }}>
                <Trash2 />
              </button>
            )}
            <div className="grow small muted num">{Math.round(total.kcal)} kcal · {fmtG(total.protein)}p</div>
            <button
              className="btn btn-primary"
              disabled={!p.name.trim() || !p.items.length}
              onClick={async () => {
                await save('presets', { ...p, name: p.name.trim() })
                toast('Preset saved')
                onClose()
              }}
            >
              Save preset
            </button>
          </div>
        }
      >
        <div className="col gap-24">
          <input className="input" style={{ fontSize: 19, fontWeight: 600, height: 52 }} placeholder="e.g. Oats & berries" value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} autoFocus={isNew} />
          <div className="col gap-8">
            <div className="eyebrow">Shows under</div>
            <div className="seg" style={{ alignSelf: 'flex-start' }}>
              {MEAL_SLOTS.map((s) => (
                <button key={s} aria-pressed={p.meal === s} onClick={() => setP({ ...p, meal: s })}>{MEAL_LABEL[s]}</button>
              ))}
            </div>
          </div>
          <div className="col gap-8">
            <div className="eyebrow">Icon</div>
            <div className="chips">
              {EMOJIS.map((e) => (
                <button key={e || 'none'} className="chip" aria-pressed={(p.emoji ?? '') === e} onClick={() => setP({ ...p, emoji: e || undefined })} style={{ minWidth: 40, justifyContent: 'center' }}>
                  {e || 'None'}
                </button>
              ))}
            </div>
          </div>
          <div className="col gap-8">
            <div className="eyebrow">Items</div>
            <div className="list">
              {p.items.map((it, i) => (
                <div key={i} className="list-item">
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="ellipsis" style={{ fontWeight: 560 }}>{it.name}</div>
                    <MacroLine m={forGrams(it.per100, it.grams)} />
                  </div>
                  <NumberInput value={it.grams} onChange={(g) => setItem(i, { grams: g })} className="input num" style={{ width: 78, height: 40, textAlign: 'right' }} ariaLabel={`Grams of ${it.name}`} />
                  <span className="small muted">g</span>
                  <button className="icon-btn" style={{ width: 34, height: 34 }} aria-label="Remove" onClick={() => setP((x) => ({ ...x, items: x.items.filter((_, j) => j !== i) }))}>
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
              <button className="list-item" style={{ color: 'var(--accent)', fontWeight: 600 }} onClick={() => setPicking({})}>
                <Plus size={18} /> Add food or recipe
              </button>
            </div>
          </div>
        </div>
      </Sheet>
      {picking && (
        <FoodPicker
          mode="pick"
          title="Add to preset"
          onClose={() => setPicking(null)}
          onPick={({ item }) => setP((x) => ({ ...x, items: [...x.items, item] }))}
        />
      )}
    </>
  )
}
