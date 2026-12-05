import type { AiCosts, Report } from './api'
import { TimeChart, fmt, ratio } from './charts'
import { Card, PageHead, Stat } from './parts'
import { DISPLAY_PRICES } from '../lib/brand'

/** Google Play keeps 15% of subscriptions (the small-business rate). */
const STORE_TAKEHOME = 0.85
/** The coach's daily limit per person (DAILY_LIMITS.coach in supabase/functions/_shared/pro.ts). */
const COACH_DAILY_LIMIT = 10
const DAYS_PER_MONTH = 30.44

const FEATURE_LABEL: Record<string, string> = {
  coach: 'AI coach',
  meal: 'Meal photos',
  label: 'Label scans',
  suggest: 'Macro ideas',
  recipe: 'Recipe imports',
}

export function CostsPage({ r }: { r: Report }) {
  const ai = r.ai
  if (!ai) {
    return (
      <>
        <PageHead title="AI costs" />
        <Card>
          <div className="empty">Needs the latest database update. Re-run "Deploy Supabase" in GitHub Actions, then AI requests are counted from then on.</div>
        </Card>
      </>
    )
  }
  return <Costs ai={ai} bucket={r.bucket} />
}

function Costs({ ai, bucket }: { ai: AiCosts; bucket: 'day' | 'week' }) {
  const months = ai.months || 1
  const coach = ai.features.find((f) => f.k === 'coach')
  // Per paying subscriber: what paying people cost while they were paying, over the average number of subscribers.
  const perPaying = ai.avgSubscribers > 0 ? ai.paidCost / ai.avgSubscribers / months : null
  // Per member, trials included: all AI spend from people with access, over everyone with access.
  const members = ai.avgSubscribers + ai.avgTrials
  const perMember = members > 0 ? (ai.paidCost + ai.trialCost) / members / months : null
  // What one trial costs in AI, start to finish (people who used AI during their trial in this period).
  const perTrial = ratio(ai.trialCost, ai.trialUsers)
  // The most the coach can cost one person in a month, at the daily limit and today's average question.
  const coachCap = coach ? coach.perRequest * COACH_DAILY_LIMIT * DAYS_PER_MONTH : null
  // For a typical paying person, fall back to the AI users' median until there are subscribers to divide by.
  const typicalMonth = perPaying ?? (ai.users ? ai.userMonth.p50 : null)

  const yearlyNet = DISPLAY_PRICES.annual * STORE_TAKEHOME
  const monthlyNet = DISPLAY_PRICES.monthly * STORE_TAKEHOME
  const left = (net: number, aiMonths: number, perMonth: number | null) => (perMonth === null ? null : net - perMonth * aiMonths - (perTrial ?? 0))

  return (
    <>
      <PageHead
        title="AI costs"
        sub="What Claude costs for the coach and the other AI features, from each request's token count at list price. No questions, answers or photos are stored, only the counts."
      />
      <div className="a-stats hero-row">
        <Stat
          hero
          label="Per paying subscriber"
          value={perPaying === null ? '–' : fmt.usdFine(perPaying)}
          sub={perPaying === null ? 'no paying subscribers yet' : 'AI cost per month'}
          hint="AI spend by people while they were paying, divided by the average number of paying subscribers, per 30 days"
        />
        <Stat
          hero
          label="Per member, trials included"
          value={perMember === null ? '–' : fmt.usdFine(perMember)}
          sub="AI cost per month"
          hint="AI spend by paying and trial members, divided by the average number of both, per 30 days"
        />
        <Stat hero label="Per trial" value={perTrial === null ? '–' : fmt.usdFine(perTrial)} sub="AI used during one 7-day trial" />
        <Stat hero label="Total AI spend" value={fmt.usdFine(ai.cost)} sub={`${fmt.full(ai.requests)} requests · ${fmt.full(ai.users)} people`} />
      </div>
      <div className="a-stats">
        <Stat label="Coach, per question" value={coach ? fmt.usdFine(coach.perRequest) : '–'} sub={coach ? `${fmt.full(coach.requests)} questions` : 'no questions yet'} />
        <Stat
          label="Coach, most per person"
          value={coachCap === null ? '–' : fmt.usdFine(coachCap)}
          sub={`a month at ${COACH_DAILY_LIMIT} questions every day`}
          hint="The ceiling the daily limit puts on one person's coach cost"
        />
        <Stat label="Typical AI user" value={fmt.usdFine(ai.userMonth.p50)} sub="per month (median)" />
        <Stat label="Heavy AI user" value={fmt.usdFine(ai.userMonth.p90)} sub={`per month (top 10%) · max ${fmt.usdFine(ai.userMonth.max)}`} />
      </div>

      <Card
        title="What's left to pay creators"
        sub={`Google Play's 15% is taken off the list prices. "Left" is what one paying subscriber brings in, minus their AI and the AI of their trial, before any creator payout or other costs.`}
      >
        <table className="a-table">
          <thead>
            <tr>
              <th>Plan</th>
              <th className="r">Net to you</th>
              <th className="r">AI, typical</th>
              <th className="r">Left, typical</th>
              <th className="r">Left, coach maxed out</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Yearly, first year</td>
              <td className="r num">{fmt.usd(yearlyNet)}</td>
              <td className="r num">{typicalMonth === null ? '–' : fmt.usd(typicalMonth * 12)}</td>
              <td className="r num">
                <b>{fmtLeft(left(yearlyNet, 12, typicalMonth))}</b>
              </td>
              <td className="r num">{fmtLeft(left(yearlyNet, 12, coachCap === null ? null : coachCap + otherMonth(ai, typicalMonth)))}</td>
            </tr>
            <tr>
              <td>Monthly, first month</td>
              <td className="r num">{fmt.usd(monthlyNet)}</td>
              <td className="r num">{typicalMonth === null ? '–' : fmt.usd(typicalMonth)}</td>
              <td className="r num">
                <b>{fmtLeft(left(monthlyNet, 1, typicalMonth))}</b>
              </td>
              <td className="r num">{fmtLeft(left(monthlyNet, 1, coachCap === null ? null : coachCap + otherMonth(ai, typicalMonth)))}</td>
            </tr>
          </tbody>
        </table>
        <div className="a-note">
          {perPaying === null
            ? 'Until there are paying subscribers, "typical" uses the median AI user. '
            : '"Typical" is the average paying subscriber. '}
          A monthly subscriber who stays pays again each month, so their lifetime value is higher than one month; a yearly subscriber's first year is all
          up front. Prices from the paywall: {fmt.usd(DISPLAY_PRICES.annual)} a year, {fmt.usd(DISPLAY_PRICES.monthly)} a month.
        </div>
      </Card>

      <div className="a-grid-2">
        <Card title="AI spend" sub={`Per ${bucket}`}>
          <TimeChart
            rows={ai.series}
            series={[
              { key: 'cost', label: 'All AI' },
              { key: 'coach', label: 'Coach', color: 2 },
            ]}
            kind="bar"
            format={fmt.usdFine}
            bucket={bucket}
          />
        </Card>
        <Card title="Who it's spent on" sub="By what people had when they used AI">
          <table className="a-table">
            <tbody>
              <tr>
                <td>Paying subscribers</td>
                <td className="r num">{fmt.full(ai.paidUsers)} people</td>
                <td className="r num">
                  <b>{fmt.usdFine(ai.paidCost)}</b>
                </td>
              </tr>
              <tr>
                <td>In a free trial</td>
                <td className="r num">{fmt.full(ai.trialUsers)} people</td>
                <td className="r num">
                  <b>{fmt.usdFine(ai.trialCost)}</b>
                </td>
              </tr>
              <tr>
                <td>Other (comped, you, testers)</td>
                <td className="r num" />
                <td className="r num">{fmt.usdFine(ai.otherCost)}</td>
              </tr>
            </tbody>
          </table>
          <div className="a-note">
            Averages over this period: {ai.avgSubscribers.toLocaleString()} paying subscribers and {ai.avgTrials.toLocaleString()} trials.
            {ai.models.length > 1 && ` Models: ${ai.models.map((m) => `${m.k} (${fmt.full(m.n)})`).join(', ')}.`}
          </div>
        </Card>
      </div>

      <Card title="By feature" sub="Cost per request and how often people use each feature">
        {ai.features.length ? (
          <table className="a-table">
            <thead>
              <tr>
                <th>Feature</th>
                <th className="r">Requests</th>
                <th className="r">People</th>
                <th className="r" title="On days they used it">Per person a day</th>
                <th className="r">Avg tokens in / out</th>
                <th className="r">Per request</th>
                <th className="r">Total</th>
              </tr>
            </thead>
            <tbody>
              {ai.features.map((f) => (
                <tr key={f.k}>
                  <td>{FEATURE_LABEL[f.k] ?? f.k}</td>
                  <td className="r num">{fmt.full(f.requests)}</td>
                  <td className="r num">{fmt.full(f.users)}</td>
                  <td className="r num">{f.perUserDay ?? '–'}</td>
                  <td className="r num">
                    {fmt.n(f.inTokens)} / {fmt.n(f.outTokens)}
                  </td>
                  <td className="r num">{fmt.usdFine(f.perRequest)}</td>
                  <td className="r num">
                    <b>{fmt.usdFine(f.cost)}</b>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="empty">No AI requests in this period.</div>
        )}
      </Card>
    </>
  )
}

/** The non-coach part of a typical month, for the "coach maxed out" column. */
function otherMonth(ai: AiCosts, typicalMonth: number | null) {
  if (typicalMonth === null || !ai.cost) return 0
  const coachShare = (ai.features.find((f) => f.k === 'coach')?.cost ?? 0) / ai.cost
  return typicalMonth * (1 - coachShare)
}

function fmtLeft(v: number | null) {
  if (v === null) return '–'
  return v < 0 ? `−${fmt.usd(-v)}` : fmt.usd(v)
}
