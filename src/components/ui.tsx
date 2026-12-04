import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import type { Goals, Macros } from '../lib/types'
import { round } from '../lib/nutrition'
import { proteinScore, scoreLabel } from '../lib/plant'

/* ---------- Sheet ---------- */
// Count open sheets so stacked sheets closing in any order always give scrolling back.
let openSheets = 0
function lockScroll(delta: number) {
  openSheets = Math.max(0, openSheets + delta)
  document.body.style.overflow = openSheets ? 'hidden' : ''
}

export function Sheet({
  title,
  onClose,
  children,
  footer,
  tall,
  wide,
  headerRight,
}: {
  title?: ReactNode
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  tall?: boolean
  wide?: boolean
  headerRight?: ReactNode
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    lockScroll(1)
    return () => {
      window.removeEventListener('keydown', onKey)
      lockScroll(-1)
    }
  }, [onClose])
  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`sheet${tall ? ' tall' : ''}${wide ? ' wide' : ''}`} role="dialog" aria-modal="true">
        <div className="sheet-head">
          <div className="h2 grow ellipsis">{title}</div>
          {headerRight}
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X />
          </button>
        </div>
        <div className="sheet-body">{children}</div>
        {footer && <div className="sheet-foot">{footer}</div>}
      </div>
    </div>
  )
}

/* ---------- Toast ---------- */
type ToastFn = (msg: string, action?: { label: string; run: () => void }) => void
const ToastCtx = createContext<ToastFn>(() => {})
export function useToast() {
  return useContext(ToastCtx)
}
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<{ msg: string; action?: { label: string; run: () => void } } | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const show = useCallback<ToastFn>((msg, action) => {
    clearTimeout(timer.current)
    setToast({ msg, action })
    timer.current = setTimeout(() => setToast(null), action ? 4500 : 2200)
  }, [])
  return (
    <ToastCtx.Provider value={show}>
      {children}
      {toast && (
        <div className="toast" role="status">
          {toast.msg}
          {toast.action && (
            <button
              onClick={() => {
                toast.action!.run()
                setToast(null)
              }}
            >
              {toast.action.label}
            </button>
          )}
        </div>
      )}
    </ToastCtx.Provider>
  )
}

/* ---------- Macro displays ---------- */
export function MacroLine({ m, kcal = true }: { m: Macros; kcal?: boolean }) {
  return (
    <div className="macro-line">
      {kcal && <span>{Math.round(m.kcal)} kcal</span>}
      <span>
        <i className="dot p" />
        {round(m.protein, m.protein < 10 ? 1 : 0)}p
      </span>
      <span>
        <i className="dot c" />
        {round(m.carbs, m.carbs < 10 ? 1 : 0)}c
      </span>
      <span>
        <i className="dot f" />
        {round(m.fat, m.fat < 10 ? 1 : 0)}f
      </span>
    </div>
  )
}

/** Fibre, sugars and saturated fat, quietly. */
export function DetailLine({ m, className = 'small faint' }: { m: Macros; className?: string }) {
  const f = (n?: number) => (n ?? 0) < 10 ? round(n ?? 0, 1) : Math.round(n ?? 0)
  return (
    <div className={`${className} num`} style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
      <span>Fibre {f(m.fiber)} g</span>
      <span>Sugars {f(m.sugar)} g</span>
      <span>Sat. fat {f(m.satFat)} g</span>
    </div>
  )
}

/** Fibre (a minimum), sugars and saturated fat (limits) under the main bars. */
export function DetailBars({ m, goals }: { m: Macros; goals: Goals }) {
  const rows: [string, number, number | undefined, 'min' | 'max'][] = [
    ['Fibre', m.fiber ?? 0, goals.fiber, 'min'],
    ['Sugars', m.sugar ?? 0, goals.sugar, 'max'],
    ['Sat. fat', m.satFat ?? 0, goals.satFat, 'max'],
  ]
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 16 }}>
      {rows.map(([label, v, g, kind]) => {
        const over = kind === 'max' && g && v > g
        const met = kind === 'min' && g && v >= g
        return (
          <div key={label}>
            <div className="tiny muted" style={{ fontWeight: 600 }}>{label}</div>
            <div className="num small" style={{ marginTop: 2, color: over ? 'var(--danger)' : undefined }}>
              <b style={{ fontWeight: 650, color: over ? 'var(--danger)' : 'var(--ink)' }}>{v < 10 ? round(v, 1) : Math.round(v)}</b>
              <span className="muted">{g ? ` / ${g} g` : ' g'}</span>
            </div>
            {g ? (
              <div className="bar" style={{ height: 4, marginTop: 6 }}>
                <i style={{ width: `${Math.min(100, (v / g) * 100)}%`, background: over ? 'var(--danger)' : met ? 'var(--accent)' : 'var(--ink-3)' }} />
              </div>
            ) : null}
          </div>
        )
      })}
    </div>
  )
}

export function Ring({ value, goal, size = 148 }: { value: number; goal: number; size?: number }) {
  const stroke = 11
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const pct = goal > 0 ? Math.min(value / goal, 1) : 0
  const over = goal > 0 && value > goal
  const left = Math.round(goal - value)
  return (
    <div style={{ position: 'relative', width: size, height: size, flex: 'none' }}>
      <svg width={size} height={size} style={{ transform: 'rotate(-90deg)' }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-2)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={over ? 'var(--danger)' : 'var(--accent)'}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - pct)}
          style={{ transition: 'stroke-dashoffset 0.6s cubic-bezier(0.2,0.8,0.2,1)' }}
        />
      </svg>
      <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', textAlign: 'center' }}>
        <div>
          <div className="num" style={{ fontFamily: 'var(--display)', fontSize: size * 0.22, fontWeight: 520, letterSpacing: '-0.03em', lineHeight: 1 }}>
            {Math.abs(left).toLocaleString()}
          </div>
          <div className="tiny muted" style={{ marginTop: 4 }}>
            {over ? 'kcal over' : 'kcal left'}
          </div>
        </div>
      </div>
    </div>
  )
}

export function MacroBars({ m, goals }: { m: Macros; goals: Goals }) {
  const rows: [string, number, number, string][] = [
    ['Protein', m.protein, goals.protein, 'var(--protein)'],
    ['Carbs', m.carbs, goals.carbs, 'var(--carbs)'],
    ['Fat', m.fat, goals.fat, 'var(--fat)'],
  ]
  return (
    <div className="col gap-16 grow">
      {rows.map(([label, v, g, color]) => (
        <div key={label}>
          <div className="row between small" style={{ marginBottom: 6 }}>
            <span style={{ fontWeight: 600 }}>{label}</span>
            <span className="num muted">
              <b style={{ color: 'var(--ink)', fontWeight: 650 }}>{Math.round(v)}</b> / {g} g
            </span>
          </div>
          <div className="bar">
            <i style={{ width: `${Math.min(100, g ? (v / g) * 100 : 0)}%`, background: color }} />
          </div>
        </div>
      ))}
    </div>
  )
}

/** Grams input that keeps focus-friendly text while editing. */
export function NumberInput({
  value,
  onChange,
  className = 'input',
  placeholder,
  autoFocus,
  style,
  ariaLabel,
}: {
  value: number | undefined
  onChange: (n: number) => void
  className?: string
  placeholder?: string
  autoFocus?: boolean
  style?: React.CSSProperties
  ariaLabel?: string
}) {
  const [text, setText] = useState(value === undefined || isNaN(value) ? '' : String(value))
  const last = useRef(value)
  useEffect(() => {
    if (value !== last.current) {
      last.current = value
      setText(value === undefined || isNaN(value) ? '' : String(value))
    }
  }, [value])
  return (
    <input
      className={className}
      inputMode="decimal"
      placeholder={placeholder}
      autoFocus={autoFocus}
      aria-label={ariaLabel}
      style={style}
      value={text}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => {
        const t = e.target.value.replace(',', '.')
        if (!/^\d*\.?\d*$/.test(t)) return
        setText(t)
        const n = parseFloat(t)
        last.current = isNaN(n) ? 0 : n
        onChange(isNaN(n) ? 0 : n)
      }}
    />
  )
}

/* ---------- Protein score ---------- */
/** Grams of protein per 100 kcal, highlighted when a food is a strong protein source. */
export function ScoreBadge({ m }: { m: Macros }) {
  const { text, tone } = scoreLabel(proteinScore(m))
  if (!text) return null
  return (
    <span className={`score score-${tone}`} title="Protein per 100 kcal">
      {text}
    </span>
  )
}
