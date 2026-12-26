import type { Report } from './api'
import { Split, TimeChart, fmt, ratio } from './charts'
import { Card, PageHead, Stat } from './parts'
import { DISPLAY_PRICES } from '../lib/brand'

export function RevenuePage({ r }: { r: Report }) {
  const k = r.kpis
  const p = r.previous
  const arps = ratio(k.mrr, k.subscribers)
  const t2p = ratio(k.trialsConverted, k.trialsEnded)
  // A simple outlook: each trial still running converts at this period's rate, at today's average monthly value.
  const pipeline = (t2p ?? 0) * k.activeTrials * (arps ?? DISPLAY_PRICES.annual / 12)
  return (
    <>
      <PageHead title="Revenue" sub="From Google Play and card payments on the web, through RevenueCat, in US dollars. Test purchases are left out unless you tick them in the filters." />
      <div className="a-stats hero-row">
        <Stat hero label="MRR" value={fmt.usd(k.mrr)} now={k.mrr} before={k.mrrAtStart} sub={`ARR ${fmt.usd(k.mrr * 12)}`} spark={r.series.map((s) => s.mrr)} />
        <Stat hero label="Revenue" value={fmt.usd(k.revenue)} now={k.revenue} before={p.revenue} sub="charged in this period" />
        <Stat hero label="Your proceeds" value={fmt.usd(k.proceeds)} now={k.proceeds} before={p.proceeds} sub="after fees and refunds" />
        <Stat hero label="Refunds" value={fmt.usd(k.refunds)} now={k.refunds} before={p.refunds} upIsGood={false} sub={k.revenue ? `${fmt.pct(ratio(k.refunds, k.revenue))} of revenue` : undefined} />
      </div>
      <div className="a-stats">
        <Stat label="Avg revenue per subscriber" value={arps === null ? '–' : fmt.usd(arps)} sub="per month (MRR ÷ subscribers)" />
        <Stat label="New paying" value={fmt.n(k.newPaid)} now={k.newPaid} before={p.newPaid} />
        <Stat label="Renewals" value={fmt.n(k.renewals)} now={k.renewals} before={p.renewals} sub="not counting first payments" />
        <Stat label="Trials running" value={fmt.n(k.activeTrials)} sub={pipeline > 0 ? `≈ ${fmt.usd(pipeline)} MRR if they convert like recent trials` : undefined} />
        <Stat label="Billing problems" value={fmt.n(k.billingIssues)} upIsGood={false} now={k.billingIssues} before={p.billingIssues} sub="card declined, in grace period" />
      </div>

      <div className="a-grid-2">
        <Card title="MRR" sub={`End of each ${r.bucket}`}>
          <TimeChart rows={r.series} series={[{ key: 'mrr', label: 'MRR' }]} format={fmt.usdShort} bucket={r.bucket} />
        </Card>
        <Card title="Revenue" sub={`Charged per ${r.bucket}`}>
          <TimeChart rows={r.series} series={[{ key: 'revenue', label: 'Revenue' }]} kind="bar" format={fmt.usdShort} bucket={r.bucket} />
        </Card>
      </div>
      <div className="a-grid-2">
        <Card title="New trials and new paying" sub={`Per ${r.bucket}`}>
          <TimeChart
            rows={r.series}
            series={[
              { key: 'trials', label: 'Trials started' },
              { key: 'paid', label: 'Became paying' },
            ]}
            kind="bar"
            bucket={r.bucket}
          />
        </Card>
        <Card title="Plan mix" sub="Paying subscribers right now">
          <Split a={{ label: 'Yearly', n: k.yearlySubs }} b={{ label: 'Monthly', n: k.monthlySubs }} />
          <div className="a-mini-title mt">Trial conversion</div>
          <div className="a-stats compact">
            <Stat label="Trials finished" value={fmt.n(k.trialsEnded)} />
            <Stat label="Became paying" value={fmt.n(k.trialsConverted)} sub={fmt.pct(t2p)} />
            <Stat label="Cancelled in trial" value={fmt.n(k.trialCancels)} upIsGood={false} />
            <Stat label="Still in trial" value={fmt.n(k.trialsPending)} />
          </div>
        </Card>
      </div>
    </>
  )
}
