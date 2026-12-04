import { useEffect, useMemo, useState } from 'react'
import { Check, RefreshCw, X } from 'lucide-react'
import { DetailLine, NumberInput, Sheet } from './ui'
import { estimateMeal, photoToBase64, type EstimatedItem, type MealEstimate } from '../lib/ai'
import { add, forGrams, ZERO } from '../lib/nutrition'
import { MEAL_LABEL, MEAL_SLOTS, type LogItem, type MealSlot } from '../lib/types'

const SHARES = [
  { f: 0.5, label: 'Half' },
  { f: 0.75, label: '¾' },
  { f: 1, label: 'All of it' },
]

/** Snap a plate, get a best guess, fix anything obvious, log it. */
export function MealPhoto({
  file,
  meal: initialMeal,
  onLog,
  onClose,
}: {
  file: File
  meal: MealSlot
  onLog: (items: LogItem[], meal: MealSlot) => Promise<void>
  onClose: () => void
}) {
  const [image, setImage] = useState<string>()
  const [est, setEst] = useState<MealEstimate>()
  const [items, setItems] = useState<EstimatedItem[]>([])
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(true)
  const [note, setNote] = useState('')
  const [share, setShare] = useState(1)
  const [meal, setMeal] = useState(initialMeal)
  const preview = useMemo(() => URL.createObjectURL(file), [file])
  useEffect(() => () => URL.revokeObjectURL(preview), [preview])

  async function run(img: string, n?: string) {
    setBusy(true)
    setError(undefined)
    try {
      const r = await estimateMeal(img, n)
      setEst(r)
      setItems(r.items)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    void photoToBase64(file).then((img) => {
      setImage(img)
      return run(img)
    }, () => {
      setBusy(false)
      setError("Couldn't open that photo.")
    })
  }, [file])

  const total = items.reduce((t, it) => add(t, forGrams(it.per100, it.grams * share)), ZERO)

  return (
    <Sheet
      tall
      title={est?.title ?? 'Estimating your meal'}
      onClose={onClose}
      footer={
        est && (
          <button
            className="btn btn-primary btn-block"
            style={{ height: 52 }}
            disabled={busy || !items.length}
            onClick={async () => {
              setBusy(true)
              await onLog(
                items.map((it) => ({ refKind: 'food', name: `≈ ${it.name}`, grams: Math.round(it.grams * share), per100: it.per100 })),
                meal,
              )
            }}
          >
            <Check /> Add to {MEAL_LABEL[meal]}
          </button>
        )
      }
    >
      <div className="col gap-16">
        <div className="row gap-16" style={{ alignItems: 'flex-start' }}>
          <img src={preview} alt="" className="meal-thumb" />
          <div className="grow col gap-4" style={{ paddingTop: 2 }}>
            {busy && !est ? (
              <>
                <div className="row gap-8 muted">
                  <span className="spinner" /> Looking at your plate…
                </div>
                <div className="small faint">Usually takes 10 to 20 seconds.</div>
              </>
            ) : est ? (
              <>
                <div className="num" style={{ fontFamily: 'var(--display)', fontSize: 34, lineHeight: 1, fontWeight: 520 }}>
                  ≈ {Math.round(total.kcal).toLocaleString()} <span className="small faint" style={{ fontFamily: 'var(--font)' }}>kcal</span>
                </div>
                <div className="macro-line">
                  <span><i className="dot p" />{Math.round(total.protein)} g protein</span>
                  <span><i className="dot c" />{Math.round(total.carbs)} g carbs</span>
                  <span><i className="dot f" />{Math.round(total.fat)} g fat</span>
                </div>
                <DetailLine m={total} />
              </>
            ) : null}
          </div>
        </div>

        {error && (
          <div className="card flat col gap-8">
            <div className="small">{error}</div>
            {image && (
              <button className="btn btn-soft btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => run(image, note)}>
                <RefreshCw /> Try again
              </button>
            )}
          </div>
        )}

        {est && (
          <>
            {est.note && <div className="small muted">{est.note}</div>}

            <div className="col gap-8">
              <div className="eyebrow">How much did you eat?</div>
              <div className="seg" style={{ alignSelf: 'flex-start' }}>
                {SHARES.map((s) => (
                  <button key={s.f} aria-pressed={share === s.f} onClick={() => setShare(s.f)}>
                    {s.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="col gap-8">
              <div className="eyebrow">On the plate · fix anything that looks off</div>
              <div className="list">
                {items.map((it) => (
                  <div className="list-item" key={it.key} style={{ paddingRight: 8 }}>
                    <div className="grow">
                      <div className="ellipsis" style={{ fontWeight: 560 }}>{it.name}</div>
                      <div className="small faint num">{Math.round(forGrams(it.per100, it.grams * share).kcal)} kcal</div>
                    </div>
                    <div className="row gap-4">
                      <NumberInput
                        value={it.grams}
                        onChange={(g) => setItems(items.map((x) => (x.key === it.key ? { ...x, grams: g } : x)))}
                        className="input num"
                        ariaLabel={`${it.name} grams`}
                        style={{ width: 72, height: 38, textAlign: 'right', padding: '0 10px' }}
                      />
                      <span className="small faint">g</span>
                      <button className="icon-btn" onClick={() => setItems(items.filter((x) => x.key !== it.key))} aria-label={`Remove ${it.name}`}>
                        <X />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="row gap-8">
              <input
                className="input grow"
                placeholder="Add a detail, e.g. “fried in butter”"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
              {note.trim() && image && (
                <button className="btn btn-soft" style={{ height: 46 }} disabled={busy} onClick={() => run(image, note)}>
                  {busy ? <span className="spinner" /> : <RefreshCw />} Redo
                </button>
              )}
            </div>

            <div className="seg" style={{ alignSelf: 'center' }}>
              {MEAL_SLOTS.map((s) => (
                <button key={s} aria-pressed={meal === s} onClick={() => setMeal(s)}>
                  {MEAL_LABEL[s]}
                </button>
              ))}
            </div>
            <div className="tiny faint" style={{ textAlign: 'center' }}>
              Photo estimates are rough, usually within 20 to 30%. They’re logged with ≈ so you can tell them apart.
            </div>
          </>
        )}
      </div>
    </Sheet>
  )
}
