import { useEffect, useRef, useState } from 'react'
import { Camera } from 'lucide-react'
import { readNutritionLabel } from '../lib/labelScan'
import { ensureAI } from '../lib/pro'
import { Sheet, NumberInput, useToast } from './ui'
import { save, uid, remove } from '../lib/db'
import type { Food, Macros } from '../lib/types'

/** Create or edit a food. You can type the label as printed (per serving) and Gramwell converts it to per 100 g. */
export function FoodEditor({ food, barcode, photo, onClose, onSaved }: { food?: Food; barcode?: string; /** read this label photo straight away */ photo?: File; onClose: () => void; onSaved?: (f: Food) => void }) {
  const toast = useToast()
  const [name, setName] = useState(food?.name ?? '')
  const [brand, setBrand] = useState(food?.brand ?? '')
  const [code, setCode] = useState(food?.barcode ?? barcode ?? '')
  const [basis, setBasis] = useState(100) // label is "per X grams"
  const [m, setM] = useState<Macros>(food?.per100 ?? { kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0, satFat: 0 })
  const [servingG, setServingG] = useState<number | undefined>(food?.portions?.[0]?.grams)
  const [pieceG, setPieceG] = useState<number | undefined>(food?.piece?.grams)
  const [pieceName, setPieceName] = useState(food?.piece?.name ?? '')
  const editable = !food || food.source === 'custom' || food.source === 'off' || food.source === 'ai'

  const fileRef = useRef<HTMLInputElement>(null)
  const [scanning, setScanning] = useState(false)
  const [scanNote, setScanNote] = useState<{ text: string; error?: boolean }>()

  async function onPhoto(file?: File) {
    if (!file) return
    setScanning(true)
    setScanNote(undefined)
    try {
      const l = await readNutritionLabel(file)
      if (!name.trim() && l.name) setName(l.name)
      if (!brand.trim() && l.brand) setBrand(l.brand)
      setBasis(l.basis_grams > 0 ? Math.round(l.basis_grams * 10) / 10 : 100)
      setM({ kcal: l.kcal, protein: l.protein, carbs: l.carbs, fat: l.fat, satFat: l.sat_fat, sugar: l.sugar, fiber: l.fiber })
      if (l.serving_grams) setServingG(l.serving_grams)
      setScanNote({ text: `Read from the label${l.basis_grams !== 100 ? `, per ${l.basis_grams} g serving` : ', per 100 g'}. Check the numbers, then save.${l.note ? ' ' + l.note : ''}` })
    } catch (e) {
      setScanNote({ text: (e as Error).message, error: true })
    } finally {
      setScanning(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const started = useRef(false)
  useEffect(() => {
    if (photo && !started.current) {
      started.current = true
      void onPhoto(photo)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photo])

  const set = (k: keyof Macros) => (n: number) => setM((x) => ({ ...x, [k]: n }))
  const valid = name.trim() && basis > 0

  async function submit() {
    const f = basis > 0 ? 100 / basis : 1
    const per100: Macros = { kcal: m.kcal * f, protein: m.protein * f, carbs: m.carbs * f, fat: m.fat * f, fiber: (m.fiber ?? 0) * f, sugar: (m.sugar ?? 0) * f, satFat: (m.satFat ?? 0) * f }
    const record: Food = {
      ...(food ?? { id: uid(), source: 'custom', updatedAt: 0 }),
      source: food?.source === 'builtin' ? 'custom' : (food?.source ?? 'custom'),
      id: food?.source === 'builtin' ? uid() : (food?.id ?? uid()),
      name: name.trim(),
      brand: brand.trim() || undefined,
      barcode: code.trim() || undefined,
      per100,
      portions: servingG ? [{ label: '1 serving', grams: servingG }, ...(food?.portions?.slice(1) ?? [])] : food?.portions,
      piece: pieceG ? { grams: pieceG, name: pieceName.trim() || undefined } : undefined,
      lastUsedAt: Date.now(),
    }
    await save('foods', record)
    toast(food ? 'Food updated' : 'Food saved')
    onSaved?.(record)
    onClose()
  }

  return (
    <Sheet
      title={food ? 'Edit food' : 'New food'}
      onClose={onClose}
      footer={
        <div className="row">
          {food && food.source !== 'builtin' && (
            <button
              className="btn btn-ghost btn-danger"
              onClick={async () => {
                await remove('foods', food.id)
                toast('Food deleted')
                onClose()
              }}
            >
              Delete
            </button>
          )}
          <button className="btn btn-primary grow" disabled={!valid || !editable} onClick={submit}>
            Save food
          </button>
        </div>
      }
    >
      <div className="col gap-16">
        {editable && (
          <div className="card flat col gap-8" style={barcode && !food ? { borderColor: 'var(--accent)' } : undefined}>
            {barcode && !food && <div className="small muted">This barcode isn't in the food database yet. Photograph the label and it's saved for next time.</div>}
            <input ref={fileRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => void onPhoto(e.target.files?.[0])} />
            <button className="btn btn-accent" disabled={scanning} onClick={async () => (await ensureAI('label')) && fileRef.current?.click()}>
              {scanning ? (
                <>
                  <span className="spinner" /> Reading the label…
                </>
              ) : (
                <>
                  <Camera /> Photograph the nutrition label
                </>
              )}
            </button>
            {scanNote && <div className="small" style={{ color: scanNote.error ? 'var(--danger)' : 'var(--accent)' }}>{scanNote.text}</div>}
          </div>
        )}
        <label className="field">
          <span>Name</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Overnight oats base" autoFocus={!food} />
        </label>
        <div className="row">
          <label className="field grow">
            <span>Brand (optional)</span>
            <input className="input" value={brand} onChange={(e) => setBrand(e.target.value)} />
          </label>
          <label className="field grow">
            <span>Barcode (optional)</span>
            <input className="input" inputMode="numeric" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
          </label>
        </div>
        <div className="card flat col gap-16">
          <div className="row between wrap">
            <div className="h3">Nutrition</div>
            <div className="row gap-8 small muted">
              per
              <NumberInput value={basis} onChange={setBasis} className="input" style={{ width: 78, height: 36, textAlign: 'center' }} ariaLabel="Label basis in grams" />
              g
            </div>
          </div>
          <div className="small faint" style={{ marginTop: -8 }}>
            Type the numbers exactly as the label shows them. If the label is per serving, set the grams of one serving above.
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 12 }}>
            {(
              [
                ['kcal', 'Calories'],
                ['protein', 'Protein (g)'],
                ['carbs', 'Carbs (g)'],
                ['fat', 'Fat (g)'],
                ['satFat', 'of which saturated (g)'],
                ['sugar', 'Sugars (g)'],
                ['fiber', 'Fibre (g)'],
              ] as [keyof Macros, string][]
            ).map(([k, label]) => (
              <label className="field" key={k}>
                <span>{label}</span>
                <NumberInput value={Math.round((m[k] ?? 0) * 10) / 10} onChange={set(k)} />
              </label>
            ))}
          </div>
        </div>
        <label className="field">
          <span>One serving weighs (g, optional)</span>
          <NumberInput value={servingG} onChange={(n) => setServingG(n || undefined)} placeholder="e.g. 30" />
        </label>
        <div className="col gap-8">
          <div className="row gap-12">
            <label className="field grow">
              <span>Count it in pieces? One weighs (g)</span>
              <NumberInput value={pieceG} onChange={(n) => setPieceG(n || undefined)} placeholder="e.g. 18" />
            </label>
            <label className="field grow">
              <span>Called (optional)</span>
              <input className="input" value={pieceName} onChange={(e) => setPieceName(e.target.value)} placeholder="nugget" />
            </label>
          </div>
          <div className="small faint">For foods that are easier to count than weigh, like nuggets, patties or dumplings. You'll log them as "3 nuggets".</div>
        </div>
      </div>
    </Sheet>
  )
}
