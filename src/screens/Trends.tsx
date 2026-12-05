import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Activity, RefreshCw, Scale, Watch } from 'lucide-react'
import { NumberInput, useToast } from '../components/ui'
import { APP_NAME, OURA_ENABLED } from '../lib/brand'
import {
  connectOura,
  disconnectOura,
  getManualBurn,
  getWeightUnit,
  KCAL_PER_KG,
  LB_PER_KG,
  saveManualBurn,
  saveWeighIn,
  setWeightUnit,
  syncOura,
  useLatestWeight,
  useTrendData,
  wearableStatus,
  type DayPoint,
  type WearableStatus,
  type WeightUnit,
} from '../lib/energy'
import { shiftDate, todayISO } from '../lib/nutrition'

const RANGES = [
  { id: 14, label: '2W' },
  { id: 30, label: '1M' },
  { id: 90, label: '3M' },
] as const

const fmt = (n: number) => Math.round(n).toLocaleString()
const signed = (n: number) => (n > 0 ? '+' : n < 0 ? '−' : '') + fmt(Math.abs(n))
const short = (iso: string) => new Date(iso + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
const weekday = (iso: string) => new Date(iso + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)

/* ---------- Analysis ---------- */
interface Analysis {
  avgIntake: number | null
  avgBurned: number | null
  avgNet: number | null
  netDays: number
  rolling: (number | null)[]
  net: (number | null)[]
  trend: (number | null)[]
  predicted: (number | null)[]
  estBurn: number | null
}

function analyse(days: DayPoint[]): Analysis {
  const net = days.map((d) => (d.intake != null && d.burned != null ? d.intake - d.burned : null))
  const netVals = net.filter((n): n is number => n != null)
  const avgNet = avg(netVals)
  const rolling = days.map((_, i) => {
    const w = net.slice(Math.max(0, i - 6), i + 1).filter((n): n is number => n != null)
    return w.length >= 3 ? avg(w) : null
  })

  // Smoothed weight: an exponential moving average that ignores day-to-day water swings.
  const trend: (number | null)[] = []
  let t: number | null = null
  for (const d of days) {
    if (d.weight != null) t = t == null ? d.weight : t + 0.15 * (d.weight - t)
    trend.push(t)
  }

  // Predicted weight: start at the first trend point and add up each day's surplus or deficit.
  // Days without both numbers are assumed to look like the average day.
  const predicted: (number | null)[] = []
  const first = days.findIndex((d) => d.weight != null)
  let p: number | null = null
  days.forEach((_, i) => {
    if (i === first) p = trend[i]
    else if (p != null && avgNet != null) p += (net[i - 1] ?? avgNet) / KCAL_PER_KG
    predicted.push(p)
  })

  const logged = days.filter((d) => d.intake != null).map((d) => d.intake!)
  const avgIntake = avg(logged)
  // With weigh-ins and a food log, what you must have burned falls out of the maths.
  let estBurn: number | null = null
  const wIdx = days.map((d, i) => (d.weight != null ? i : -1)).filter((i) => i >= 0)
  if (avgIntake != null && logged.length >= 7 && wIdx.length >= 3) {
    const a = wIdx[0]
    const b = wIdx[wIdx.length - 1]
    if (b - a >= 10) estBurn = avgIntake - ((trend[b]! - trend[a]!) * KCAL_PER_KG) / (b - a)
  }

  return {
    avgIntake,
    avgBurned: avg(days.filter((d) => d.burned != null).map((d) => d.burned!)),
    avgNet,
    netDays: netVals.length,
    rolling,
    net,
    trend,
    predicted,
    estBurn,
  }
}

/* ---------- Chart plumbing ---------- */
const PAD = { l: 44, r: 10, t: 12, b: 24 }

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [w, setW] = useState(600)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setW(Math.max(260, e.contentRect.width)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, w] as const
}

function niceTicks(min: number, max: number, count = 4) {
  if (min === max) max = min + 1
  const raw = (max - min) / count
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)!
  const lo = Math.floor(min / step) * step
  const hi = Math.ceil(max / step) * step
  const ticks: number[] = []
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Math.round(v * 1000) / 1000)
  return { lo, hi, ticks }
}

/** Bar rounded only at its data end, square on the baseline. */
function barPath(x: number, w: number, y0: number, y1: number) {
  const up = y1 < y0
  const h = Math.abs(y1 - y0)
  const r = Math.min(4, w / 2, h)
  const top = up ? y1 : y0
  const bot = up ? y0 : y1
  return up
    ? `M${x},${bot}V${top + r}Q${x},${top} ${x + r},${top}H${x + w - r}Q${x + w},${top} ${x + w},${top + r}V${bot}Z`
    : `M${x},${top}V${bot - r}Q${x},${bot} ${x + r},${bot}H${x + w - r}Q${x + w},${bot} ${x + w},${bot - r}V${top}Z`
}

function linePath(pts: ({ x: number; y: number } | null)[]) {
  let d = ''
  let pen = false
  for (const p of pts) {
    if (!p) {
      pen = false
      continue
    }
    d += `${pen ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`
    pen = true
  }
  return d
}

function Frame({
  days,
  width,
  height,
  domain,
  fmtTick,
  hover,
  setHover,
  children,
  tooltip,
}: {
  days: DayPoint[]
  width: number
  height: number
  domain: { lo: number; hi: number; ticks: number[] }
  fmtTick: (v: number) => string
  hover: number | null
  setHover: (i: number | null) => void
  children: ReactNode
  tooltip: ReactNode
}) {
  const n = days.length
  const step = (width - PAD.l - PAD.r) / n
  const y = (v: number) => PAD.t + (1 - (v - domain.lo) / (domain.hi - domain.lo)) * (height - PAD.t - PAD.b)
  const every = Math.ceil(n / Math.max(2, Math.floor((width - PAD.l) / 70)))
  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    const i = Math.floor((e.clientX - box.left) / step)
    setHover(i >= 0 && i < n ? i : null)
  }
  const hx = hover != null ? PAD.l + (hover + 0.5) * step : 0
  return (
    <div className="chart">
      <svg width={width} height={height} role="img">
        {domain.ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={width - PAD.r} y1={y(t)} y2={y(t)} className={t === 0 ? 'axis-zero' : 'grid'} />
            <text x={PAD.l - 8} y={y(t)} dy="0.32em" textAnchor="end" className="tick">
              {fmtTick(t)}
            </text>
          </g>
        ))}
        {days.map((d, i) =>
          (n - 1 - i) % every === 0 ? (
            <text key={d.date} x={PAD.l + (i + 0.5) * step} y={height - 6} textAnchor="middle" className="tick">
              {short(d.date)}
            </text>
          ) : null,
        )}
        {hover != null && <line x1={hx} x2={hx} y1={PAD.t} y2={height - PAD.b} className="crosshair" />}
        {children}
        <rect
          x={PAD.l}
          y={0}
          width={width - PAD.l - PAD.r}
          height={height}
          fill="transparent"
          onPointerMove={onMove}
          onPointerDown={onMove}
          onPointerLeave={() => setHover(null)}
        />
      </svg>
      {hover != null && (
        <div className="chart-tip" style={{ left: Math.min(Math.max(hx, 90), width - 90) }}>
          <div className="tip-date">{weekday(days[hover].date)}</div>
          {tooltip}
        </div>
      )}
    </div>
  )
}

function geometry(days: DayPoint[], width: number, height: number, domain: { lo: number; hi: number }) {
  const step = (width - PAD.l - PAD.r) / days.length
  return {
    step,
    cx: (i: number) => PAD.l + (i + 0.5) * step,
    y: (v: number) => PAD.t + (1 - (v - domain.lo) / (domain.hi - domain.lo)) * (height - PAD.t - PAD.b),
  }
}

function Legend({ items }: { items: { label: string; swatch: ReactNode }[] }) {
  return (
    <div className="legend">
      {items.map((it) => (
        <span key={it.label}>
          <svg width="18" height="10" aria-hidden>
            {it.swatch}
          </svg>
          {it.label}
        </span>
      ))}
    </div>
  )
}

function TipRow({ swatch, label, value }: { swatch?: string; label: string; value: string }) {
  return (
    <div className="tip-row">
      {swatch && <i style={{ background: swatch }} />}
      <span className="grow">{label}</span>
      <b className="num">{value}</b>
    </div>
  )
}

/* ---------- Charts ---------- */
function EnergyChart({ days }: { days: DayPoint[] }) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)
  const height = 210
  const vals = days.flatMap((d) => [d.intake ?? 0, d.burned ?? 0])
  const domain = niceTicks(0, Math.max(1000, ...vals))
  const g = geometry(days, width, height, domain)
  const bw = Math.max(2, Math.min(16, g.step - 2))
  const h = hover != null ? days[hover] : null
  return (
    <div ref={ref}>
      <Legend
        items={[
          { label: 'Eaten', swatch: <rect x="4" y="1" width="10" height="8" rx="2" fill="var(--intake)" /> },
          { label: 'Burned', swatch: <line x1="1" x2="17" y1="5" y2="5" stroke="var(--burned)" strokeWidth="2" /> },
        ]}
      />
      <Frame
        days={days}
        width={width}
        height={height}
        domain={domain}
        fmtTick={(v) => (v >= 1000 ? `${v / 1000}k` : String(v))}
        hover={hover}
        setHover={setHover}
        tooltip={
          h && (
            <>
              <TipRow swatch="var(--intake)" label="Eaten" value={h.intake != null ? `${fmt(h.intake)} kcal` : 'Not logged'} />
              <TipRow
                swatch="var(--burned)"
                label={h.source === 'manual' ? 'Burned (entered)' : 'Burned'}
                value={h.burned != null ? `${fmt(h.burned)} kcal` : '—'}
              />
              {h.intake != null && h.burned != null && <TipRow label="Net" value={`${signed(h.intake - h.burned)} kcal`} />}
            </>
          )
        }
      >
        {days.map((d, i) =>
          d.intake != null && d.intake > 0 ? (
            <path
              key={d.date}
              d={barPath(g.cx(i) - bw / 2, bw, g.y(0), g.y(d.intake))}
              fill="var(--intake)"
              opacity={hover == null || hover === i ? 1 : 0.55}
            />
          ) : null,
        )}
        <path
          d={linePath(days.map((d, i) => (d.burned != null ? { x: g.cx(i), y: g.y(d.burned) } : null)))}
          fill="none"
          stroke="var(--burned)"
          strokeWidth="2"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        {days.map((d, i) => {
          const lone = d.burned != null && days[i - 1]?.burned == null && days[i + 1]?.burned == null
          return d.burned != null && (lone || hover === i) ? (
            <circle key={d.date} cx={g.cx(i)} cy={g.y(d.burned)} r={4} fill="var(--burned)" stroke="var(--surface)" strokeWidth="2" />
          ) : null
        })}
      </Frame>
    </div>
  )
}

function NetChart({ days, a }: { days: DayPoint[]; a: Analysis }) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)
  const height = 170
  const vals = a.net.filter((n): n is number => n != null)
  const m = Math.max(500, ...vals.map(Math.abs))
  const domain = niceTicks(-m, m)
  const g = geometry(days, width, height, domain)
  const bw = Math.max(2, Math.min(16, g.step - 2))
  return (
    <div ref={ref}>
      <Legend
        items={[
          { label: 'Daily net', swatch: <rect x="4" y="1" width="10" height="8" rx="2" fill="var(--ink-3)" opacity="0.6" /> },
          { label: '7-day average', swatch: <line x1="1" x2="17" y1="5" y2="5" stroke="var(--ink)" strokeWidth="2" /> },
        ]}
      />
      <Frame
        days={days}
        width={width}
        height={height}
        domain={domain}
        fmtTick={(v) => (v === 0 ? '0' : signed(v))}
        hover={hover}
        setHover={setHover}
        tooltip={
          hover != null && (
            <>
              <TipRow label="Net" value={a.net[hover] != null ? `${signed(a.net[hover]!)} kcal` : '—'} />
              <TipRow label="7-day average" value={a.rolling[hover] != null ? `${signed(a.rolling[hover]!)} kcal` : '—'} />
            </>
          )
        }
      >
        {a.net.map((v, i) =>
          v != null && v !== 0 ? (
            <path key={i} d={barPath(g.cx(i) - bw / 2, bw, g.y(0), g.y(v))} fill="var(--ink-3)" opacity={hover === i ? 0.9 : 0.5} />
          ) : null,
        )}
        <path
          d={linePath(a.rolling.map((v, i) => (v != null ? { x: g.cx(i), y: g.y(v) } : null)))}
          fill="none"
          stroke="var(--ink)"
          strokeWidth="2"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        <text x={width - PAD.r} y={PAD.t + 10} textAnchor="end" className="tick">
          Surplus
        </text>
        <text x={width - PAD.r} y={height - PAD.b - 6} textAnchor="end" className="tick">
          Deficit
        </text>
      </Frame>
    </div>
  )
}

function WeightChart({ days, a, unit }: { days: DayPoint[]; a: Analysis; unit: WeightUnit }) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)
  const height = 200
  const k = unit === 'lb' ? LB_PER_KG : 1
  const vals = [...days.map((d) => d.weight), ...a.trend, ...a.predicted].filter((v): v is number => v != null).map((v) => v * k)
  const lo = Math.min(...vals)
  const hi = Math.max(...vals)
  const pad = Math.max(0.5, (hi - lo) * 0.15)
  const domain = niceTicks(lo - pad, hi + pad)
  const g = geometry(days, width, height, domain)
  const showPred = a.predicted.some((p) => p != null)
  const w = (v: number | null) => (v == null ? '—' : `${(v * k).toFixed(1)} ${unit}`)
  return (
    <div ref={ref}>
      <Legend
        items={[
          { label: 'Weigh-ins', swatch: <circle cx="9" cy="5" r="3.5" fill="var(--ink-3)" /> },
          { label: 'Trend', swatch: <line x1="1" x2="17" y1="5" y2="5" stroke="var(--accent)" strokeWidth="2" /> },
          ...(showPred
            ? [{ label: 'Predicted from calories', swatch: <line x1="1" x2="17" y1="5" y2="5" stroke="var(--burned)" strokeWidth="2" strokeDasharray="4 3" /> }]
            : []),
        ]}
      />
      <Frame
        days={days}
        width={width}
        height={height}
        domain={domain}
        fmtTick={(v) => (Number.isInteger(v) ? String(v) : v.toFixed(1))}
        hover={hover}
        setHover={setHover}
        tooltip={
          hover != null && (
            <>
              <TipRow label="Weighed" value={w(days[hover].weight)} />
              <TipRow swatch="var(--accent)" label="Trend" value={w(a.trend[hover])} />
              {showPred && <TipRow swatch="var(--burned)" label="Predicted" value={w(a.predicted[hover])} />}
            </>
          )
        }
      >
        {showPred && (
          <path
            d={linePath(a.predicted.map((v, i) => (v != null ? { x: g.cx(i), y: g.y(v * k) } : null)))}
            fill="none"
            stroke="var(--burned)"
            strokeWidth="2"
            strokeDasharray="5 4"
          />
        )}
        <path
          d={linePath(a.trend.map((v, i) => (v != null ? { x: g.cx(i), y: g.y(v * k) } : null)))}
          fill="none"
          stroke="var(--accent)"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        {days.map((d, i) =>
          d.weight != null ? (
            <circle key={d.date} cx={g.cx(i)} cy={g.y(d.weight * k)} r={hover === i ? 5 : 4} fill="var(--ink-3)" stroke="var(--surface)" strokeWidth="2" />
          ) : null,
        )}
      </Frame>
    </div>
  )
}

/* ---------- Inputs ---------- */
function WeighInCard({ unit, setUnit }: { unit: WeightUnit; setUnit: (u: WeightUnit) => void }) {
  const latest = useLatestWeight()
  const toast = useToast()
  const [val, setVal] = useState<number | undefined>()
  const k = unit === 'lb' ? LB_PER_KG : 1
  const submit = async () => {
    if (!val) return
    await saveWeighIn(todayISO(), val / k)
    setVal(undefined)
    toast('Weigh-in saved')
  }
  return (
    <div className="row wrap gap-8">
      <div className="row gap-8 grow" style={{ minWidth: 220 }}>
        <NumberInput
          value={val}
          onChange={(n) => setVal(n || undefined)}
          placeholder={latest ? `Last: ${(latest.kg * k).toFixed(1)}` : `Today’s weight`}
          ariaLabel="Today's weight"
          style={{ maxWidth: 180 }}
        />
        <div className="seg">
          {(['kg', 'lb'] as const).map((u) => (
            <button key={u} aria-pressed={unit === u} onClick={() => setUnit(u)}>
              {u}
            </button>
          ))}
        </div>
      </div>
      <button className="btn btn-primary btn-sm" disabled={!val} onClick={submit}>
        Save weigh-in
      </button>
    </div>
  )
}

function ManualBurn() {
  const toast = useToast()
  const [date, setDate] = useState(() => shiftDate(todayISO(), -1))
  const [val, setVal] = useState<number | undefined>()
  useEffect(() => void getManualBurn(date).then(setVal), [date])
  return (
    <div className="col gap-8">
      <div className="row wrap gap-8">
        <div className="seg">
          {[
            [shiftDate(todayISO(), -1), 'Yesterday'],
            [todayISO(), 'Today'],
          ].map(([d, l]) => (
            <button key={d} aria-pressed={date === d} onClick={() => setDate(d)}>
              {l}
            </button>
          ))}
        </div>
        <NumberInput value={val} onChange={(n) => setVal(n || undefined)} placeholder="Total kcal burned" ariaLabel="Calories burned" style={{ maxWidth: 170 }} />
        <button
          className="btn btn-soft btn-sm"
          disabled={!val}
          onClick={async () => {
            await saveManualBurn(date, val!)
            toast('Calories burned saved')
          }}
        >
          Save
        </button>
      </div>
      <div className="tiny faint">
        Garmin: in Garmin Connect, open the day, tap Calories and copy the Total (resting + active). Yesterday’s total is the complete one.
      </div>
    </div>
  )
}

function OuraRow() {
  const toast = useToast()
  const [status, setStatus] = useState<WearableStatus | null | undefined>()
  const [busy, setBusy] = useState(false)
  const refresh = () =>
    wearableStatus()
      .then((s) => setStatus(s.find((x) => x.provider === 'oura') ?? null))
      .catch(() => setStatus(null))

  useEffect(() => {
    void refresh().then(async () => {
      // Pick up today's numbers whenever the tab is opened.
      const s = (await wearableStatus().catch(() => [])).find((x) => x.provider === 'oura')
      if (s) await syncOura(14, true).then(refresh).catch(() => {})
    })
  }, [])

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true)
    try {
      await fn()
      if (ok) toast(ok)
      await refresh()
    } catch (e) {
      toast((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="row wrap gap-8">
      <div className="grow" style={{ minWidth: 180 }}>
        <div className="h3">Oura</div>
        <div className="small muted">
          {status === undefined
            ? 'Checking…'
            : status
              ? `Connected${status.last_synced_at ? `, updated ${new Date(status.last_synced_at).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}` : ''}`
              : 'Pulls your daily total calories burned.'}
        </div>
      </div>
      {status ? (
        <>
          <button className="btn btn-soft btn-sm" disabled={busy} onClick={() => run(() => syncOura(30), 'Oura data updated')}>
            {busy ? <span className="spinner" /> : <RefreshCw />} Sync
          </button>
          <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => run(disconnectOura, 'Oura disconnected')}>
            Disconnect
          </button>
        </>
      ) : (
        <button className="btn btn-primary btn-sm" disabled={busy || status === undefined} onClick={() => run(connectOura)}>
          {busy ? <span className="spinner" /> : <Watch />} Connect Oura
        </button>
      )}
    </div>
  )
}

/* ---------- Screen ---------- */
export function Trends() {
  const toast = useToast()
  const [range, setRange] = useState<number>(30)
  const [unit, setUnitState] = useState<WeightUnit>('kg')
  const days = useTrendData(range)
  const a = useMemo(() => (days ? analyse(days) : null), [days])

  useEffect(() => void getWeightUnit().then(setUnitState), [])
  const setUnit = (u: WeightUnit) => {
    setUnitState(u)
    void setWeightUnit(u)
  }

  useEffect(() => {
    const m = window.location.hash.match(/oura=(\w+)/)
    if (!m) return
    history.replaceState(null, '', '#trends')
    toast(
      m[1] === 'connected'
        ? 'Oura connected. Your last few months are coming in.'
        : m[1] === 'cancelled'
          ? 'Oura connection cancelled'
          : 'That Oura link expired. Please try again.',
    )
  }, [toast])

  const hasEnergy = !!days?.some((d) => d.burned != null || d.intake != null)
  const hasWeight = !!days?.some((d) => d.weight != null)
  const k = unit === 'lb' ? LB_PER_KG : 1
  const perWeek = a?.avgNet != null ? (a.avgNet * 7) / KCAL_PER_KG : null

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="h1">Trends</h1>
        <div className="seg">
          {RANGES.map((r) => (
            <button key={r.id} aria-pressed={range === r.id} onClick={() => setRange(r.id)}>
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {a && (
        <div className="stat-grid">
          <Stat label="Avg eaten" value={a.avgIntake != null ? fmt(a.avgIntake) : '—'} unit="kcal" note="on logged days" />
          <Stat
            label="Avg burned"
            value={a.avgBurned != null ? fmt(a.avgBurned) : a.estBurn != null ? `~${fmt(a.estBurn)}` : '—'}
            unit="kcal"
            note={a.avgBurned != null ? 'from your wearable' : a.estBurn != null ? 'estimated from weight' : 'connect or enter below'}
          />
          <Stat
            label="Avg net"
            value={a.avgNet != null ? signed(a.avgNet) : '—'}
            unit="kcal/day"
            note={a.avgNet != null ? `${a.netDays} day${a.netDays === 1 ? '' : 's'} with both` : 'needs both numbers'}
          />
          <Stat
            label="Pace"
            value={perWeek != null ? `${perWeek > 0 ? '+' : perWeek < 0 ? '−' : ''}${Math.abs(perWeek * k).toFixed(2)}` : '—'}
            unit={`${unit}/week`}
            note={perWeek == null ? '' : perWeek < 0 ? 'losing' : 'gaining'}
          />
        </div>
      )}

      <section className="card mt-16 col gap-8">
        <div className="row between">
          <div className="h2">Eaten vs burned</div>
          <Activity size={18} className="faint" />
        </div>
        {days && hasEnergy ? (
          <EnergyChart days={days} />
        ) : (
          <div className="empty small">Log food and connect Oura (or enter calories burned) to see this.</div>
        )}
      </section>

      {days && a && a.netDays > 0 && (
        <section className="card mt-16 col gap-8">
          <div className="h2">Surplus and deficit</div>
          <NetChart days={days} a={a} />
        </section>
      )}

      <section className="card mt-16 col gap-16">
        <div className="row between">
          <div className="h2">Weight</div>
          <Scale size={18} className="faint" />
        </div>
        <WeighInCard unit={unit} setUnit={setUnit} />
        {days && a && hasWeight ? (
          <WeightChart days={days} a={a} unit={unit} />
        ) : (
          <div className="small muted">Weigh in a few mornings a week. {APP_NAME} smooths out the daily water swings into a trend.</div>
        )}
      </section>

      <section className="card mt-16 col gap-16">
        <div className="h2">Calories burned</div>
        {OURA_ENABLED && (
          <>
            <OuraRow />
            <hr className="sep" style={{ margin: 0 }} />
          </>
        )}
        <div>
          <div className="h3" style={{ marginBottom: 8 }}>
            Enter it yourself
          </div>
          <ManualBurn />
        </div>
      </section>

      <p className="tiny faint mt-16" style={{ lineHeight: 1.6 }}>
        Burned and weight data stay on your account and are never shared with your household. Predictions use 7,700 kcal per kg of
        body weight and assume days you didn’t log look like your average.
      </p>
    </div>
  )
}

function Stat({ label, value, unit, note }: { label: string; value: string; unit: string; note: string }) {
  return (
    <div className="stat">
      <div className="eyebrow">{label}</div>
      <div className="stat-val num">
        {value} <span>{unit}</span>
      </div>
      <div className="tiny faint">{note}</div>
    </div>
  )
}
