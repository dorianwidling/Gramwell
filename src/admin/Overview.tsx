import { useState } from 'react'
import { Lightbulb } from 'lucide-react'
import type { Report } from './api'
import type { Tab } from './AdminApp'
import { Bars, Funnel, TimeChart, fmt, ratio } from './charts'
import { CHANNEL_LABEL, Card, PageHead, Pills, STEP_LABEL, Stat } from './parts'
import { reasonLabel } from '../lib/cancelReasons'

type Metric = 'revenue' | 'mrr' | 'clicks' | 'visitors' | 'signups' | 'trials' | 'paid'
const METRICS: { id: Metric; label: string; money?: boolean; kind: 'line' | 'bar' }[] = [
  { id: 'revenue', label: 'Revenue', money: true, kind: 'bar' },
  { id: 'mrr', label: 'MRR', money: true, kind: 'line' },
  { id: 'clicks', label: 'Link clicks', kind: 'bar' },
  { id: 'visitors', label: 'New visitors', kind: 'bar' },
  { id: 'signups', label: 'Sign-ups', kind: 'bar' },
  { id: 'trials', label: 'Trials', kind: 'bar' },
  { id: 'paid', label: 'New paying', kind: 'bar' },
]

export function Overview({ r, go, onLink }: { r: Report; go: (t: Tab) => void; onLink: (slug: string) => void }) {
  const [metric, setMetric] = useState<Metric>('revenue')
  const k = r.kpis
  const p = r.previous
  const m = METRICS.find((x) => x.id === metric)!
  const t2p = ratio(k.trialsConverted, k.trialsEnded)
  const t2pPrev = ratio(p.trialsConverted, p.trialsEnded)
  const churn = ratio(k.churned, k.subscribersAtStart)
  const churnPrev = ratio(p.churned, p.subscribersAtStart)
  const clickToPaid = ratio(k.newPaid, k.uniqueClicks)

  return (
    <>
      <PageHead title="Overview" sub="Money first, then the funnel that makes it." />

      <div className="a-stats hero-row">
        <Stat hero label="MRR" value={fmt.usd(k.mrr)} now={k.mrr} before={k.mrrAtStart} spark={r.series.map((s) => s.mrr)} sub="monthly recurring revenue" onClick={() => go('revenue')} />
        <Stat
          hero
          label="Revenue"
          value={fmt.usd(k.revenue)}
          now={k.revenue}
          before={p.revenue}
          spark={r.series.map((s) => s.revenue)}
          sub={`${fmt.usd(k.proceeds)} after store and card fees`}
          onClick={() => go('revenue')}
        />
        <Stat
          hero
          label="Paying subscribers"
          value={fmt.full(k.subscribers)}
          now={k.subscribers}
          before={k.subscribersAtStart}
          sub={`${fmt.full(k.yearlySubs)} yearly · ${fmt.full(k.monthlySubs)} monthly`}
          onClick={() => go('revenue')}
        />
        <Stat
          hero
          label="Trial → paid"
          value={fmt.pct(t2p)}
          now={t2p}
          before={t2pPrev}
          sub={k.trialsEnded ? `${fmt.full(k.trialsConverted)} of ${fmt.full(k.trialsEnded)} finished trials` : `${fmt.full(k.activeTrials)} trials running`}
          hint="Of the trials that started in this period and have ended, the share that became paying."
          onClick={() => go('revenue')}
        />
        <Stat
          hero
          label="Churn"
          value={fmt.pct(churn)}
          now={churn}
          before={churnPrev}
          upIsGood={false}
          sub={`${fmt.full(k.churned)} lost · ${fmt.full(k.paidCancels)} turned off renewal`}
          hint="Paying subscribers whose subscription ended, out of those paying at the start of the period."
          onClick={() => go('churn')}
        />
      </div>

      <div className="a-stats">
        <Stat label="Link clicks" value={fmt.n(k.uniqueClicks)} now={k.uniqueClicks} before={p.uniqueClicks} sub={`${fmt.n(k.clicks)} total taps`} onClick={() => go('links')} />
        <Stat label="New visitors" value={fmt.n(k.visitors)} now={k.visitors} before={p.visitors} sub="first open of Gramwell" onClick={() => go('funnel')} />
        <Stat label="Sign-ups" value={fmt.n(k.signups)} now={k.signups} before={p.signups} sub={`${fmt.pct(ratio(k.signups, k.visitors))} of visitors`} onClick={() => go('funnel')} />
        <Stat label="Trials started" value={fmt.n(k.trials)} now={k.trials} before={p.trials} sub={`${fmt.pct(ratio(k.trials, k.signups))} of sign-ups`} onClick={() => go('funnel')} />
        <Stat label="Click → paying" value={fmt.pct(clickToPaid, 2)} now={clickToPaid} before={ratio(p.newPaid, p.uniqueClicks)} sub={`${fmt.full(k.newPaid)} new paying`} onClick={() => go('funnel')} />
      </div>

      <Insights r={r} />

      <div className="a-grid-2-1">
        <Card title="Trend" sub={r.bucket === 'week' ? 'By week' : 'By day'} action={<Pills value={metric} onChange={setMetric} options={METRICS} />}>
          <TimeChart rows={r.series} series={[{ key: metric, label: m.label }]} kind={m.kind} format={m.money ? fmt.usdShort : fmt.n} bucket={r.bucket} />
        </Card>
        <Card title="Funnel" sub="People who reached each step" action={<button className="a-link" onClick={() => go('funnel')}>Details</button>}>
          <Funnel steps={r.funnel} />
        </Card>
      </div>

      <div className="a-grid-2">
        <Card title="Best links" sub="By trials started. Tap one to see its funnel." action={<button className="a-link" onClick={() => go('links')}>All links</button>}>
          <Bars
            rows={[...r.links]
              .filter((l) => l.clicks || l.trials)
              .sort((a, b) => b.trials - a.trials || b.clicks - a.clicks)
              .slice(0, 6)
              .map((l) => ({
                key: l.slug,
                label: (
                  <>
                    /go/{l.slug} <span className="faint">{l.label ?? CHANNEL_LABEL[l.channel]}</span>
                  </>
                ),
                value: l.trials,
                note: `${fmt.n(l.uniqueClicks)} clicks · ${fmt.usd(l.revenue)}`,
              }))}
            onPick={onLink}
            empty="No link clicks yet. Make your first link under Links & QR."
          />
        </Card>
        <Card title="Why people cancel" sub={`${fmt.full(k.surveys)} answers in this period`} action={<button className="a-link" onClick={() => go('churn')}>Details</button>}>
          <Bars rows={r.reasons.slice(0, 6).map((x) => ({ key: x.k, label: reasonLabel(x.k), value: x.n }))} empty="No cancellation answers yet." />
        </Card>
      </div>
    </>
  )
}

/** Plain-language callouts: the biggest leak, the best link, the top reason people leave. */
function Insights({ r }: { r: Report }) {
  const out: string[] = []
  // Biggest drop between funnel steps (after the first)
  let worst: { from: string; to: string; lost: number; rate: number } | null = null
  for (let i = 2; i < r.funnel.length; i++) {
    const a = r.funnel[i - 1]
    const b = r.funnel[i]
    if (a.n < 20) continue
    const rate = b.n / a.n
    if (!worst || rate < worst.rate) worst = { from: a.label, to: b.label, lost: a.n - b.n, rate }
  }
  if (worst) out.push(`Biggest leak: only ${fmt.pct(worst.rate)} go from "${worst.from.toLowerCase()}" to "${worst.to.toLowerCase()}" (${fmt.full(worst.lost)} people).`)
  // Onboarding screen with the steepest drop
  let stepDrop: { step: string; rate: number } | null = null
  for (let i = 1; i < r.steps.length; i++) {
    if (r.steps[i - 1].n < 20) continue
    const rate = r.steps[i].n / r.steps[i - 1].n
    if (!stepDrop || rate < stepDrop.rate) stepDrop = { step: r.steps[i - 1].step, rate }
  }
  if (stepDrop && stepDrop.rate < 0.9) out.push(`In the quiz, ${fmt.pct(1 - stepDrop.rate)} leave at the "${STEP_LABEL[stepDrop.step] ?? stepDrop.step}" screen.`)
  // Best converting link with enough traffic
  const links = r.links.filter((l) => l.uniqueClicks >= 50)
  const best = [...links].sort((a, b) => b.paid / b.uniqueClicks - a.paid / a.uniqueClicks)[0]
  if (best && best.paid) out.push(`/go/${best.slug} turns ${fmt.pct(best.paid / best.uniqueClicks, 2)} of clicks into paying subscribers, your best link.`)
  const yearly = r.paywall.startedYearly
  const monthly = r.paywall.startedMonthly
  if (yearly + monthly >= 10) out.push(`${fmt.pct(yearly / (yearly + monthly), 0)} of new subscriptions pick the yearly plan.`)
  const top = r.reasons[0]
  if (top && top.n >= 3) out.push(`Top reason for cancelling: "${reasonLabel(top.k)}" (${fmt.pct(top.n / r.reasons.reduce((a, x) => a + x.n, 0), 0)} of answers).`)
  if (!out.length) return null
  return (
    <div className="a-insights">
      <Lightbulb size={17} />
      <ul>
        {out.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ul>
    </div>
  )
}
