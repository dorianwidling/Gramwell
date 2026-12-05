// Small, dependency-free SVG/HTML charts for the dashboard.
// One series per chart (two at most, with a legend), 2px lines, rounded bar ends, recessive grid, hover readouts.
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'

export const fmt = {
  n: (v: number) => (Math.abs(v) >= 10000 ? new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(v) : Math.round(v).toLocaleString()),
  full: (v: number) => Math.round(v).toLocaleString(),
  usd: (v: number) => new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: Math.abs(v) >= 1000 ? 0 : 2 }).format(v),
  usdShort: (v: number) =>
    Math.abs(v) >= 10000 ? `$${new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(v)}` : `$${Math.round(v).toLocaleString()}`,
  /** Small amounts like AI costs: $0.0042, $0.31, $12.40 */
  usdFine: (v: number): string => (Math.abs(v) >= 1 ? fmt.usd(v) : v === 0 ? '$0' : `$${v.toFixed(Math.abs(v) < 0.01 ? 4 : Math.abs(v) < 0.1 ? 3 : 2)}`),
  pct: (v: number | null | undefined, digits = 1) => (v === null || v === undefined || !isFinite(v) ? '–' : `${(v * 100).toFixed(v >= 1 ? 0 : digits)}%`),
  date: (d: string, bucket: 'day' | 'week' = 'day') => {
    const dt = new Date(`${d}T12:00:00`)
    const s = dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
    return bucket === 'week' ? `Week of ${s}` : dt.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
  },
}
export const ratio = (a: number, b: number) => (b > 0 ? a / b : null)

function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null)
  const [w, setW] = useState(600)
  useLayoutEffect(() => {
    if (!ref.current) return
    const ro = new ResizeObserver(([e]) => setW(Math.max(200, Math.round(e.contentRect.width))))
    ro.observe(ref.current)
    return () => ro.disconnect()
  }, [])
  return [ref, w]
}

/** Clean round ticks from 0 to just above the max. */
function ticks(max: number, count = 4): number[] {
  if (max <= 0) return [0, 1]
  const raw = max / count
  const mag = 10 ** Math.floor(Math.log10(raw))
  // Whole numbers only: people and dollars don't come in fractions on an axis.
  const step = Math.max(1, [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw)
  const out = []
  for (let v = 0; v <= max + step * 0.001; v += step) out.push(v)
  if (out[out.length - 1] < max) out.push(out[out.length - 1] + step)
  return out
}

export interface TimeSeries {
  key: string
  label: string
  color?: 1 | 2
}

/**
 * A trend over time: a line with a soft wash, or columns. Hover (or arrow keys) shows a crosshair and every series' value.
 */
export function TimeChart<R extends { d: string }>({
  rows,
  series,
  kind = 'line',
  format = fmt.n,
  bucket = 'day',
  height = 240,
}: {
  rows: R[]
  series: TimeSeries[]
  kind?: 'line' | 'bar'
  format?: (v: number) => string
  bucket?: 'day' | 'week'
  height?: number
}) {
  const [ref, w] = useWidth<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)
  const pad = { l: 52, r: 16, t: 12, b: 28 }
  const iw = w - pad.l - pad.r
  const ih = height - pad.t - pad.b
  const val = (r: R, k: string) => Number((r as Record<string, unknown>)[k] ?? 0)
  const max = Math.max(0, ...rows.flatMap((r) => series.map((s) => val(r, s.key))))
  const yt = ticks(max)
  const top = yt[yt.length - 1] || 1
  const n = rows.length
  const band = n ? iw / n : iw
  const x = (i: number) => pad.l + (kind === 'bar' ? band * i + band / 2 : n > 1 ? (iw * i) / (n - 1) : iw / 2)
  const y = (v: number) => pad.t + ih - (v / top) * ih
  const labelEvery = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(iw / 70))))

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    const px = e.clientX - box.left - pad.l
    const i = kind === 'bar' ? Math.floor(px / band) : Math.round((px / iw) * (n - 1))
    setHover(Math.max(0, Math.min(n - 1, i)))
  }
  const h = hover !== null ? rows[hover] : null
  const barW = Math.min(24, Math.max(2, band - 2 - (series.length > 1 ? 0 : 0)) / series.length)

  return (
    <div className="viz" ref={ref} style={{ position: 'relative' }}>
      <svg
        width={w}
        height={height}
        role="img"
        aria-label={`${series.map((s) => s.label).join(' and ')} over time`}
        tabIndex={0}
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') setHover((p) => Math.min(n - 1, (p ?? -1) + 1))
          if (e.key === 'ArrowLeft') setHover((p) => Math.max(0, (p ?? n) - 1))
        }}
        onBlur={() => setHover(null)}
      >
        {yt.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={w - pad.r} y1={y(t)} y2={y(t)} className="viz-grid" />
            <text x={pad.l - 8} y={y(t)} dy="0.32em" textAnchor="end" className="viz-tick">
              {format(t)}
            </text>
          </g>
        ))}
        {rows.map((r, i) =>
          i % labelEvery === 0 ? (
            <text key={r.d} x={x(i)} y={height - 8} textAnchor="middle" className="viz-tick">
              {new Date(`${r.d}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
            </text>
          ) : null,
        )}
        {kind === 'line' && hover !== null && <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={pad.t + ih} className="viz-cross" />}
        {kind === 'bar' && hover !== null && <rect x={pad.l + band * hover} y={pad.t} width={band} height={ih} className="viz-band" />}
        {series.map((s, si) => {
          const cls = `s${s.color ?? si + 1}`
          if (kind === 'bar')
            return (
              <g key={s.key} className={cls}>
                {rows.map((r, i) => {
                  const v = val(r, s.key)
                  if (v <= 0) return null
                  const bx = pad.l + band * i + (band - barW * series.length - (series.length - 1) * 2) / 2 + si * (barW + 2)
                  const by = y(v)
                  const bh = pad.t + ih - by
                  const rr = Math.min(4, barW / 2, bh)
                  return <path key={r.d} className="viz-bar" d={`M${bx},${by + bh}V${by + rr}Q${bx},${by} ${bx + rr},${by}H${bx + barW - rr}Q${bx + barW},${by} ${bx + barW},${by + rr}V${by + bh}Z`} />
                })}
              </g>
            )
          const pts = rows.map((r, i) => `${x(i)},${y(val(r, s.key))}`)
          return (
            <g key={s.key} className={cls}>
              {series.length === 1 && n > 1 && <path className="viz-area" d={`M${x(0)},${y(0)}L${pts.join('L')}L${x(n - 1)},${y(0)}Z`} />}
              <path className="viz-line" d={`M${pts.join('L')}`} />
              {n > 0 && <circle className="viz-dot" cx={x(n - 1)} cy={y(val(rows[n - 1], s.key))} r={4} />}
              {hover !== null && <circle className="viz-dot" cx={x(hover)} cy={y(val(rows[hover], s.key))} r={4.5} />}
            </g>
          )
        })}
      </svg>
      {h && (
        <div className="viz-tip" style={{ left: Math.min(w - 170, Math.max(0, x(hover!) + 12)), top: 8 }}>
          <div className="viz-tip-d">{fmt.date(h.d, bucket)}</div>
          {series.map((s, si) => (
            <div key={s.key} className="viz-tip-row">
              <span className={`viz-key s${s.color ?? si + 1}`} />
              <b>{format(val(h, s.key))}</b>
              <span className="muted">{s.label}</span>
            </div>
          ))}
        </div>
      )}
      {series.length > 1 && (
        <div className="viz-legend">
          {series.map((s, si) => (
            <span key={s.key}>
              <span className={`viz-swatch${kind === 'line' ? ' line' : ''} s${s.color ?? si + 1}`} /> {s.label}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

/** A tiny trend line for stat tiles. */
export function Spark({ values }: { values: number[] }) {
  if (values.length < 2) return null
  const w = 96
  const h = 28
  const max = Math.max(...values)
  const min = Math.min(...values)
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * (w - 4) + 2},${h - 3 - ((v - min) / (max - min || 1)) * (h - 6)}`)
  return (
    <svg width={w} height={h} className="spark" aria-hidden>
      <path d={`M${pts.join('L')}`} />
      <circle cx={pts[pts.length - 1].split(',')[0]} cy={pts[pts.length - 1].split(',')[1]} r={2.5} />
    </svg>
  )
}

/** Horizontal bars with the value at the tip. Rows can carry a second line and a click-through. */
export function Bars({
  rows,
  format = fmt.n,
  onPick,
  empty = 'Nothing yet',
}: {
  rows: { key: string; label: ReactNode; value: number; note?: ReactNode; title?: string }[]
  format?: (v: number) => string
  onPick?: (key: string) => void
  empty?: string
}) {
  const max = Math.max(0, ...rows.map((r) => r.value))
  if (!rows.length || max === 0) return <div className="empty">{empty}</div>
  return (
    <div className="bars">
      {rows.map((r) => (
        <button key={r.key} className="bar-row" disabled={!onPick} onClick={() => onPick?.(r.key)} title={r.title}>
          <div className="bar-label">
            <span className="ellipsis">{r.label}</span>
            {r.note && <span className="bar-note">{r.note}</span>}
          </div>
          <div className="bar-track">
            <div className="bar-fill" style={{ width: `${Math.max(0.6, (r.value / max) * 100)}%` }} />
            <span className="bar-val num">{format(r.value)}</span>
          </div>
        </button>
      ))}
    </div>
  )
}

/** The funnel: each step's people, the share who made it from the step before, and from the top. */
export function Funnel({ steps, onPick, active }: { steps: { id: string; label: string; n: number }[]; onPick?: (id: string) => void; active?: string }) {
  const top = steps[0]?.n || 0
  const max = Math.max(1, ...steps.map((s) => s.n))
  return (
    <div className="funnel">
      {steps.map((s, i) => {
        const prev = i > 0 ? steps[i - 1].n : null
        const conv = prev !== null ? ratio(s.n, prev) : null
        return (
          <button key={s.id} className="funnel-row" aria-pressed={active === s.id} disabled={!onPick} onClick={() => onPick?.(s.id)}>
            <div className="funnel-label">
              <span className="funnel-i num">{i + 1}</span>
              {s.label}
            </div>
            <div className="funnel-track">
              <div className="funnel-fill" style={{ width: `${Math.max(0.6, (s.n / max) * 100)}%` }} />
            </div>
            <div className="funnel-n num">{fmt.full(s.n)}</div>
            <div className="funnel-conv num" title={prev !== null ? `${fmt.pct(conv)} of the step before` : undefined}>
              {prev !== null ? (
                <>
                  <span className={conv !== null && conv < 0.25 ? 'warn' : ''}>{fmt.pct(conv)}</span>
                  <span className="faint funnel-all">{fmt.pct(ratio(s.n, top))} of all</span>
                </>
              ) : (
                <span className="faint">start</span>
              )}
            </div>
          </button>
        )
      })}
    </div>
  )
}

/** One bar split in two (e.g. yearly vs monthly), with a legend. */
export function Split({ a, b }: { a: { label: string; n: number }; b: { label: string; n: number } }) {
  const t = a.n + b.n
  return (
    <div>
      <div className="split">
        {t === 0 ? (
          <div className="split-empty" />
        ) : (
          <>
            {a.n > 0 && <div className="split-seg s1" style={{ flex: a.n }} title={`${a.label}: ${a.n}`} />}
            {b.n > 0 && <div className="split-seg s2" style={{ flex: b.n }} title={`${b.label}: ${b.n}`} />}
          </>
        )}
      </div>
      <div className="viz-legend">
        <span>
          <span className="viz-swatch s1" /> {a.label} <b className="num">{fmt.full(a.n)}</b> <span className="faint">{fmt.pct(ratio(a.n, t), 0)}</span>
        </span>
        <span>
          <span className="viz-swatch s2" /> {b.label} <b className="num">{fmt.full(b.n)}</b> <span className="faint">{fmt.pct(ratio(b.n, t), 0)}</span>
        </span>
      </div>
    </div>
  )
}
