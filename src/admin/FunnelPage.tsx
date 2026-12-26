import { useState } from 'react'
import type { AnswerRow, DeviceRow, Report, SourceRow, Sources } from './api'
import { Bars, Funnel, Split, fmt, ratio } from './charts'
import { ACTIVITY_LABEL, APP_LABEL, Card, DEVICE_LABEL, GOAL_LABEL, HEARD_FROM_LABEL, PageHead, Pills, STEP_LABEL, Stat } from './parts'

type AnswerKey = 'goal' | 'diet' | 'struggles' | 'wins' | 'activity'
const ANSWER_TABS: { id: AnswerKey; label: string }[] = [
  { id: 'goal', label: 'Goal' },
  { id: 'struggles', label: 'Struggles' },
  { id: 'wins', label: 'Wants' },
  { id: 'diet', label: 'Diet' },
  { id: 'activity', label: 'Activity' },
]

export function FunnelPage({ r }: { r: Report }) {
  const [ans, setAns] = useState<AnswerKey>('goal')
  const pw = r.paywall
  // Screen order, not index, so older and newer versions of the quiz line up.
  const order = Object.keys(STEP_LABEL)
  const steps = [...r.steps].sort((x, y) => (order.indexOf(x.step) + 1 || 99) - (order.indexOf(y.step) + 1 || 99))
  return (
    <>
      <PageHead title="Funnel" sub="From a tap on Instagram to a paying subscriber. Counted as people (installs), not page views." />

      <div className="a-grid-2">
        <Card title="The whole funnel" sub="Step-to-step conversion, and the share of everyone who started">
          <Funnel steps={r.funnel} />
          <div className="a-note">
            Without a short link (typed in, shared, store search): {fmt.full(r.direct.visitors)} visitors and {fmt.full(r.direct.signups)} sign-ups. Trials and
            payments come from Google Play, so they're counted per account.
            {r.ignored && ` Left out: ${fmt.full(r.ignored.accounts)} of our own accounts and ${fmt.full(r.ignored.clicks)} link taps by preview bots.`}
          </div>
        </Card>
        <Card title="Onboarding quiz" sub="People who saw each screen, and how many dropped there">
          {steps.length ? (
            <div className="a-steps">
              {steps.map((s, i) => {
                const next = steps[i + 1]
                const drop = next ? 1 - next.n / (s.n || 1) : null
                const max = steps[0].n || 1
                return (
                  <div key={s.step} className="a-step">
                    <div className="a-step-label">{STEP_LABEL[s.step] ?? s.step}</div>
                    <div className="bar-track">
                      <div className="bar-fill" style={{ width: `${Math.max(0.6, (s.n / max) * 100)}%` }} />
                      <span className="bar-val num">{fmt.full(s.n)}</span>
                    </div>
                    <div className={`a-step-drop num ${drop !== null && drop > 0.15 ? 'warn' : 'faint'}`}>{drop !== null && drop > 0 ? `−${fmt.pct(drop)}` : ''}</div>
                  </div>
                )
              })}
            </div>
          ) : (
            <div className="empty">No onboarding visits yet.</div>
          )}
        </Card>
      </div>

      <DeviceCard rows={r.devices ?? []} />

      <Card title="Paywall" sub="What people do once they reach the paywall">
        <div className="a-stats compact">
          <Stat label="Saw the paywall" value={fmt.n(pw.views)} />
          <Stat label="Tapped start trial" value={fmt.n(pw.purchaseStart)} sub={`${fmt.pct(ratio(pw.purchaseStart, pw.views))} of viewers`} />
          <Stat label="Finished purchase" value={fmt.n(pw.purchaseDone)} sub={`${fmt.pct(ratio(pw.purchaseDone, pw.purchaseStart))} of those who tapped`} />
          <Stat label="Backed out at Google" value={fmt.n(pw.purchaseCancelled)} upIsGood={false} sub={pw.purchaseFailed ? `${fmt.n(pw.purchaseFailed)} errors` : 'no errors'} />
          <Stat label="Sent from web to Play" value={fmt.n(pw.toPlay)} sub="web paywall → Android app" />
        </div>
        <div className="a-grid-2 mt">
          <div>
            <div className="a-mini-title">Plan started</div>
            <Split a={{ label: 'Yearly', n: pw.startedYearly }} b={{ label: 'Monthly', n: pw.startedMonthly }} />
          </div>
          <div>
            <div className="a-mini-title">Plan tapped on the paywall</div>
            <Split a={{ label: 'Switched to yearly', n: pw.chooseYearly }} b={{ label: 'Switched to monthly', n: pw.chooseMonthly }} />
            <div className="a-note">Yearly is preselected, so these only count taps that changed the choice.</div>
          </div>
        </div>
      </Card>

      <SourceCard s={r.sources} />

      <Card title="Who converts" sub="New accounts by quiz answer, and how many went on to a trial and to paying" action={<Pills value={ans} onChange={setAns} options={ANSWER_TABS} />}>
        <AnswerTable rows={r.answers[ans]} kind={ans} />
      </Card>

      <div className="a-grid-2">
        <Card title="Weekly sign-up cohorts" sub="Of each week's new accounts: trial, paying, still paying today">
          {r.cohorts.length ? (
            <table className="a-table">
              <thead>
                <tr>
                  <th>Week of</th>
                  <th className="r">Sign-ups</th>
                  <th className="r">Trial</th>
                  <th className="r">Paid</th>
                  <th className="r">Still paying</th>
                </tr>
              </thead>
              <tbody>
                {r.cohorts.map((c) => (
                  <tr key={c.week}>
                    <td>{new Date(`${c.week}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</td>
                    <td className="r num">{fmt.full(c.signups)}</td>
                    <Heat v={ratio(c.trials, c.signups)} />
                    <Heat v={ratio(c.paid, c.signups)} />
                    <Heat v={ratio(c.active, c.signups)} />
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="empty">No sign-ups in this period.</div>
          )}
        </Card>
        <Card title="Where visitors come from">
          <div className="a-mini-title">Platform</div>
          <Bars rows={r.platforms.map((x) => ({ key: x.k, label: x.k === 'web' ? 'Web (gramwell.app)' : x.k === 'android' ? 'Android app' : x.k, value: x.n }))} empty="No visitors yet." />
          {r.utm.length > 0 && (
            <>
              <div className="a-mini-title mt">Campaign tags (utm)</div>
              <Bars rows={r.utm.map((x) => ({ key: x.k, label: x.k, value: x.n }))} />
            </>
          )}
        </Card>
      </div>
    </>
  )
}

/** The funnel per kind of device: iPhones can't buy yet, and Google sign-in doesn't work inside Instagram, so they behave differently. */
function DeviceCard({ rows }: { rows: DeviceRow[] }) {
  const name = (x: DeviceRow) => (x.k === 'android-app' ? 'Android app' : `${DEVICE_LABEL[x.k] ?? x.k}${x.inApp ? ` in ${APP_LABEL[x.inApp] ?? x.inApp}` : ' browser'}`)
  return (
    <Card title="Funnel by device" sub="People who got to each step. Recorded from December 26, 2026, so earlier visits aren't here.">
      {rows.length ? (
        <div className="a-table-wrap">
          <table className="a-table">
            <thead>
              <tr>
                <th>Device</th>
                <th className="r">Opened</th>
                <th className="r">Answered first</th>
                <th className="r">Saw plan</th>
                <th className="r">Account</th>
                <th className="r">Paywall</th>
                <th className="r">Tapped to buy</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((x) => (
                <tr key={`${x.k}-${x.inApp}`}>
                  <td>{name(x)}</td>
                  <td className="r num">{fmt.full(x.opened)}</td>
                  <td className="r num">
                    {fmt.full(x.started)} <span className="faint small">{fmt.pct(ratio(x.started, x.opened), 0)}</span>
                  </td>
                  <td className="r num">{fmt.full(x.plan)}</td>
                  <td className="r num">{fmt.full(x.signups)}</td>
                  <td className="r num">{fmt.full(x.paywall)}</td>
                  <td className="r num">{fmt.full(x.tapped)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="empty">No visits with a device recorded in this period yet.</div>
      )}
    </Card>
  )
}

function Heat({ v }: { v: number | null }) {
  return (
    <td className="r num heat" style={{ ['--h' as string]: v ?? 0 }}>
      {fmt.pct(v, 0)}
    </td>
  )
}

function AnswerTable({ rows, kind }: { rows: AnswerRow[]; kind: AnswerKey }) {
  if (!rows.length) return <div className="empty">No answers in this period.</div>
  const label = (k: string) => (kind === 'goal' ? (GOAL_LABEL[k] ?? k) : kind === 'activity' ? (ACTIVITY_LABEL[k] ?? k) : k)
  const total = rows.reduce((a, x) => a + x.n, 0)
  const best = Math.max(...rows.filter((x) => x.n >= 10).map((x) => x.paid / x.n), 0)
  return (
    <table className="a-table">
      <thead>
        <tr>
          <th>Answer</th>
          <th className="r">Accounts</th>
          <th className="r">→ Trial</th>
          <th className="r">→ Paying</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((x) => (
          <tr key={x.k}>
            <td>
              {label(x.k)} {x.n >= 10 && x.paid / x.n === best && best > 0 && <span className="a-badge">best</span>}
              {kind !== 'struggles' && kind !== 'wins' && <span className="faint small"> · {fmt.pct(x.n / total, 0)}</span>}
            </td>
            <td className="r num">{fmt.full(x.n)}</td>
            <td className="r num">{fmt.pct(ratio(x.trials, x.n))}</td>
            <td className="r num">
              <b>{fmt.pct(ratio(x.paid, x.n))}</b>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

const KIND_LABEL: Record<SourceRow['kind'], string> = { link: 'Short link', answer: 'Quiz answer', utm: 'Campaign tag', unknown: '' }

function sourceLabel(x: SourceRow) {
  if (x.kind === 'link') return `gramwell.app/go/${x.k}`
  if (x.kind === 'answer') return HEARD_FROM_LABEL[x.k] ?? x.k
  if (x.kind === 'unknown') return 'Not known (no link, skipped or older app)'
  return x.k
}

/** Sign-ups by where they came from: the short link if there was one, otherwise their "Who sent you?" answer. */
function SourceCard({ s }: { s: Sources | null }) {
  const [view, setView] = useState<'all' | 'creators'>('all')
  if (!s) {
    return (
      <Card title="Funnel by source">
        <div className="empty">Needs the latest database update. Re-run "Deploy Supabase" in GitHub Actions.</div>
      </Card>
    )
  }
  const rows =
    view === 'all'
      ? s.rows.map((x) => ({ ...x, label: sourceLabel(x), tag: KIND_LABEL[x.kind] }))
      : s.creators.map((x) => ({ ...x, label: x.k, tag: '', answered: null as number | null }))
  return (
    <Card
      title="Funnel by source"
      sub="New accounts in this period by where they came from: their short link, or their quiz answer when there wasn't one. Trials, paying and proceeds are to date."
      action={
        <Pills
          value={view}
          onChange={setView}
          options={[
            { id: 'all', label: 'All sources' },
            { id: 'creators', label: 'Creators named' },
          ]}
        />
      }
    >
      {rows.length ? (
        <table className="a-table">
          <thead>
            <tr>
              <th>Source</th>
              <th className="r">Accounts</th>
              <th className="r">→ Trial</th>
              <th className="r">→ Paying</th>
              <th className="r">Paying</th>
              <th className="r">Your proceeds</th>
              <th className="r" title="Proceeds so far divided by accounts: what one sign-up from this source has been worth">
                Per account
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((x) => (
              <tr key={`${x.tag}-${x.k}`}>
                <td>
                  {x.label} {x.tag && <span className="faint small">· {x.tag}</span>}
                  {x.answered ? <span className="faint small"> · {fmt.full(x.answered)} picked it in the quiz</span> : null}
                </td>
                <td className="r num">{fmt.full(x.signups)}</td>
                <td className="r num">{fmt.pct(ratio(x.trials, x.signups))}</td>
                <td className="r num">
                  <b>{fmt.pct(ratio(x.paid, x.signups))}</b>
                </td>
                <td className="r num">{fmt.full(x.paid)}</td>
                <td className="r num">{fmt.usd(x.proceeds)}</td>
                <td className="r num">{x.signups ? fmt.usd(x.proceeds / x.signups) : '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="empty">{view === 'all' ? 'No sign-ups in this period.' : 'Nobody has named a creator yet.'}</div>
      )}
      {view === 'all' && s.other.length > 0 && (
        <div className="a-note">
          "Something else" answers: {s.other.slice(0, 12).map((o) => `${o.k} (${o.n})`).join(', ')}
        </div>
      )}
      <div className="a-note">
        The quiz only asks people who didn't come through a short link, so nobody is counted twice. Creator names are typed by people, so one creator can show up
        spelled a few ways.
      </div>
    </Card>
  )
}
