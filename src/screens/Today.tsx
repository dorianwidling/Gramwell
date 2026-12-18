import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Plus, Zap, BookmarkPlus, Trash2, Check } from 'lucide-react'
import { DetailBars, DetailLine, MacroBars, MacroLine, NumberInput, Ring, Sheet, useCountUp, useToast } from '../components/ui'
import { FoodPicker } from '../components/FoodPicker'
import { useGoals, useLogs, usePresets } from '../lib/hooks'
import { db, remove, save, uid } from '../lib/db'
import { currentMeal, fmtG, forGrams, prettyDate, shiftDate, sumItems, todayISO } from '../lib/nutrition'
import { MEAL_LABEL, MEAL_SLOTS, type LogEntry, type MealSlot, type Preset } from '../lib/types'
import { SyncBadge } from '../components/SyncBadge'
import { MacroNudge } from '../components/MacroNudge'
import { ProteinCard } from '../components/ProteinCard'

export async function logPreset(p: Preset, date: string, meal?: MealSlot) {
  const now = Date.now()
  await db.transaction('rw', db.logs, async () => {
    for (const [i, it] of p.items.entries()) {
      await save('logs', { ...it, id: uid(), date, meal: meal ?? p.meal, presetId: p.id, createdAt: now + i, updatedAt: 0 })
    }
  })
}

export function Today() {
  const toast = useToast()
  const [date, setDate] = useState(todayISO())
  const logs = useLogs(date)
  const goals = useGoals()
  const presets = usePresets()
  const [picker, setPicker] = useState<{ meal: MealSlot; scan?: boolean } | null>(null)
  const [editing, setEditing] = useState<LogEntry | null>(null)
  const [savePreset, setSavePreset] = useState<MealSlot | null>(null)

  const total = useMemo(() => sumItems(logs ?? []), [logs])
  const eatenKcal = useCountUp(total.kcal)
  const byMeal = useMemo(() => {
    const m = new Map<MealSlot, LogEntry[]>(MEAL_SLOTS.map((s) => [s, []]))
    logs?.forEach((l) => m.get(l.meal)?.push(l))
    return m
  }, [logs])

  async function quickLog(p: Preset, meal: MealSlot) {
    await logPreset(p, date, meal)
    const ids = (await db.logs.where('date').equals(date).filter((l) => l.presetId === p.id && !l.deleted).toArray())
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, p.items.length)
      .map((l) => l.id)
    toast(`Logged ${p.name}`, {
      label: 'Undo',
      run: () => void Promise.all(ids.map((id) => remove('logs', id))),
    })
  }

  return (
    <div className="page">
      <div className="page-head">
        <div className="row gap-4" style={{ marginLeft: -10 }}>
          <button className="icon-btn" onClick={() => setDate(shiftDate(date, -1))} aria-label="Previous day">
            <ChevronLeft />
          </button>
          <button className="h1" onClick={() => setDate(todayISO())} title="Jump to today">
            {prettyDate(date)}
          </button>
          <button className="icon-btn" onClick={() => setDate(shiftDate(date, 1))} aria-label="Next day">
            <ChevronRight />
          </button>
        </div>
        <SyncBadge />
      </div>

      <div className="card" style={{ padding: 22 }}>
        <div className="row gap-24" style={{ alignItems: 'center' }}>
          <Ring value={total.kcal} goal={goals.kcal} size={140} />
          <MacroBars m={total} goals={goals} />
        </div>
        <div className="row between wrap gap-8 mt-16">
          <div className="small muted num">
            Eaten <b style={{ color: 'var(--ink)' }}>{Math.round(eatenKcal).toLocaleString()}</b> of {goals.kcal.toLocaleString()} kcal
          </div>
          {date === todayISO() && <MacroNudge total={total} goals={goals} date={date} />}
        </div>
        <hr className="sep" style={{ margin: '16px 0' }} />
        <DetailBars m={total} goals={goals} />
      </div>

      <ProteinCard logs={logs ?? []} total={total} goals={goals} date={date} isToday={date === todayISO()} />

      {MEAL_SLOTS.map((slot) => {
        const items = byMeal.get(slot) ?? []
        const mealTotal = sumItems(items)
        const mealPresets = (presets ?? []).filter((p) => p.meal === slot)
        return (
          <section key={slot} className="mt-32">
            <div className="row between" style={{ marginBottom: 10 }}>
              <div className="row gap-8" style={{ alignItems: 'baseline' }}>
                <h2 className="h2">{MEAL_LABEL[slot]}</h2>
                {items.length > 0 && <span className="small muted num">{Math.round(mealTotal.kcal)} kcal</span>}
              </div>
              <div className="row gap-4">
                {items.length > 0 && (
                  <button className="icon-btn" onClick={() => setSavePreset(slot)} aria-label={`Save ${MEAL_LABEL[slot]} as a preset`} title="Save as a preset">
                    <BookmarkPlus />
                  </button>
                )}
                <button className="icon-btn" onClick={() => setPicker({ meal: slot })} aria-label={`Add to ${MEAL_LABEL[slot]}`}>
                  <Plus />
                </button>
              </div>
            </div>

            {mealPresets.length > 0 && (
              <div className="chips" style={{ marginBottom: 10 }}>
                {mealPresets.map((p) => (
                  <button key={p.id} className="chip" onClick={() => void quickLog(p, slot)} title={`Log ${p.name}`}>
                    <Zap style={{ color: 'var(--carbs)' }} />
                    {p.emoji ? `${p.emoji} ` : ''}
                    {p.name}
                    <span className="faint num">{Math.round(sumItems(p.items).kcal)}</span>
                  </button>
                ))}
              </div>
            )}

            {items.length > 0 ? (
              <div className="list">
                {items.map((l) => {
                  const m = forGrams(l.per100, l.grams)
                  return (
                    <button key={l.id} className="list-item" onClick={() => setEditing(l)}>
                      <div className="grow">
                        <div className="ellipsis" style={{ fontWeight: 560 }}>{l.name}</div>
                        <MacroLine m={m} kcal={false} />
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <div className="num" style={{ fontWeight: 600 }}>{Math.round(m.kcal)}</div>
                        <div className="small faint num">{fmtG(l.grams)} g</div>
                      </div>
                    </button>
                  )
                })}
              </div>
            ) : (
              <button className="list-item card flat" style={{ color: 'var(--ink-3)', padding: '14px 16px' }} onClick={() => setPicker({ meal: slot })}>
                <Plus size={18} /> Add {MEAL_LABEL[slot].toLowerCase()}
              </button>
            )}
          </section>
        )
      })}

      <button className="fab" onClick={() => setPicker({ meal: currentMeal() })} aria-label="Add food">
        <Plus />
      </button>

      {picker && (
        <FoodPicker
          mode="log"
          meal={picker.meal}
          startScanning={picker.scan}
          onClose={() => setPicker(null)}
          onPick={async ({ item, meal }) => {
            await save('logs', { ...item, id: uid(), date, meal, createdAt: Date.now(), updatedAt: 0 })
          }}
        />
      )}
      {editing && <EditEntry entry={editing} onClose={() => setEditing(null)} />}
      {savePreset && <SavePresetSheet meal={savePreset} items={byMeal.get(savePreset) ?? []} onClose={() => setSavePreset(null)} />}
    </div>
  )
}

function EditEntry({ entry, onClose }: { entry: LogEntry; onClose: () => void }) {
  const toast = useToast()
  const [grams, setGrams] = useState(entry.grams)
  const [meal, setMeal] = useState(entry.meal)
  const m = forGrams(entry.per100, grams)
  return (
    <Sheet
      title={entry.name}
      onClose={onClose}
      footer={
        <div className="row">
          <button
            className="btn btn-ghost btn-danger"
            onClick={async () => {
              await remove('logs', entry.id)
              onClose()
              toast('Removed', { label: 'Undo', run: () => void save('logs', { ...entry, deleted: false }) })
            }}
          >
            <Trash2 /> Remove
          </button>
          <button
            className="btn btn-primary grow"
            disabled={!grams}
            onClick={async () => {
              await save('logs', { ...entry, grams, meal })
              onClose()
            }}
          >
            <Check /> Save
          </button>
        </div>
      }
    >
      <div className="col gap-24">
        <div className="gram-input">
          <NumberInput value={grams} onChange={setGrams} className="" autoFocus ariaLabel="Grams" style={{ width: `${Math.max(1, String(grams).length) * 0.62 + 0.3}em` }} />
          <span>g</span>
        </div>
        <div className="col gap-8" style={{ alignItems: 'center' }}>
          <MacroLine m={m} />
          <DetailLine m={m} />
        </div>
        <div className="seg" style={{ alignSelf: 'center' }}>
          {MEAL_SLOTS.map((s) => (
            <button key={s} aria-pressed={meal === s} onClick={() => setMeal(s)}>
              {MEAL_LABEL[s]}
            </button>
          ))}
        </div>
      </div>
    </Sheet>
  )
}

function SavePresetSheet({ meal, items, onClose }: { meal: MealSlot; items: LogEntry[]; onClose: () => void }) {
  const toast = useToast()
  const [name, setName] = useState(meal === 'breakfast' ? 'Usual breakfast' : meal === 'snacks' ? 'Usual snack' : `Usual ${MEAL_LABEL[meal].toLowerCase()}`)
  return (
    <Sheet
      title="Save as a preset"
      onClose={onClose}
      footer={
        <button
          className="btn btn-primary btn-block"
          disabled={!name.trim()}
          onClick={async () => {
            await save('presets', {
              id: uid(),
              name: name.trim(),
              meal,
              items: items.map(({ refKind, refId, name, grams, per100 }) => ({ refKind, refId, name, grams, per100 })),
              updatedAt: 0,
            })
            toast('Preset saved. Tap it to log it in one go.')
            onClose()
          }}
        >
          Save preset
        </button>
      }
    >
      <div className="col gap-16">
        <label className="field">
          <span>Name</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        </label>
        <div className="list">
          {items.map((l) => (
            <div className="list-item" key={l.id}>
              <div className="grow ellipsis">{l.name}</div>
              <div className="small muted num">{fmtG(l.grams)} g</div>
            </div>
          ))}
        </div>
        <div className="small faint">It will appear as a one-tap button under {MEAL_LABEL[meal]}.</div>
      </div>
    </Sheet>
  )
}
