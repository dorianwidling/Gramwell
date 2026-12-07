import { useCallback, useEffect, useState } from 'react'
import { Bug, Lightbulb, Mail, RefreshCw, Trash2 } from 'lucide-react'
import { api, DEMO, type FeedbackList, type FeedbackRow, type FeedbackStatus } from './api'
import { Card, PageHead, Pills, StatusPill, when } from './parts'

const STATUSES: { id: FeedbackStatus; label: string }[] = [
  { id: 'new', label: 'New' },
  { id: 'in_progress', label: 'In progress' },
  { id: 'done', label: 'Done' },
]
const SOURCE: Record<string, string> = {
  settings: 'Settings',
  paywall: 'the paywall',
  'sign-in': 'the sign-in screen',
}

/** Bug reports and feature requests sent from the app (Settings → Help & feedback, the paywall, the sign-in screen). */
export function FeedbackPage({ onChanged }: { onChanged: () => void }) {
  const [status, setStatus] = useState<FeedbackStatus | ''>('new')
  const [kind, setKind] = useState<'bug' | 'feature' | ''>('')
  const [data, setData] = useState<FeedbackList>()
  const [error, setError] = useState<string>()
  const [loading, setLoading] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(undefined)
    try {
      setData(await api.feedback({ status, kind }))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [status, kind])
  useEffect(() => void load(), [load])

  const changed = () => {
    void load()
    onChanged()
  }
  const counts = data?.counts
  const total = counts ? counts.new + counts.in_progress + counts.done : 0

  return (
    <>
      <PageHead title="Feedback" sub="Bug reports and feature requests from the app. Each new one is also emailed to you. App version, phone and subscription come with every report." />
      <div className="row wrap gap-s" style={{ marginBottom: 14, alignItems: 'center' }}>
        <Pills
          value={status || 'all'}
          options={[
            ...STATUSES.map((s) => ({
              id: s.id,
              label: `${s.label}${counts ? ` (${counts[s.id]})` : ''}`,
            })),
            { id: 'all', label: `All${counts ? ` (${total})` : ''}` },
          ]}
          onChange={(v) => setStatus(v === 'all' ? '' : (v as FeedbackStatus))}
        />
        <Pills
          value={kind || 'all'}
          options={[
            { id: 'all', label: 'Bugs and ideas' },
            { id: 'bug', label: 'Bugs' },
            { id: 'feature', label: 'Ideas' },
          ]}
          onChange={(v) => setKind(v === 'all' ? '' : (v as 'bug' | 'feature'))}
        />
        <div className="grow" />
        <button className="a-icon" title="Refresh" onClick={() => void load()}>
          <RefreshCw size={15} className={loading ? 'spin' : ''} />
        </button>
      </div>
      {error && <div className="a-error-box">{error}</div>}
      {!data && !error && (
        <div className="a-center" style={{ minHeight: 240 }}>
          <span className="a-spinner" />
        </div>
      )}
      {data &&
        (data.rows.length ? (
          <div className={`col gap ${loading ? 'a-stale' : ''}`}>
            {data.rows.map((r) => (
              <Report key={r.id} r={r} onChanged={changed} />
            ))}
          </div>
        ) : (
          <Card>
            <div className="empty">{status === 'new' ? 'Nothing new. People can send reports from Settings → Help & feedback, the paywall and the sign-in screen.' : 'Nothing here.'}</div>
          </Card>
        ))}
    </>
  )
}

function Report({ r, onChanged }: { r: FeedbackRow; onChanged: () => void }) {
  const [note, setNote] = useState(r.note ?? '')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string>()
  const [big, setBig] = useState(false)
  useEffect(() => setNote(r.note ?? ''), [r.note])

  const save = async (patch: { status?: FeedbackStatus; note?: string }) => {
    setBusy(true)
    setErr(undefined)
    try {
      await api.updateFeedback(r.id, patch)
      onChanged()
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const Icon = r.kind === 'bug' ? Bug : Lightbulb
  const device = [r.device, r.os].filter(Boolean).join(' · ')
  const subject = encodeURIComponent(`Re: your Gramwell ${r.kind === 'bug' ? 'bug report' : 'idea'}`)
  const quoted = encodeURIComponent(`\n\n> ${r.message.split('\n').join('\n> ')}`)

  return (
    <Card
      title={
        <>
          <Icon size={16} /> {r.kind === 'bug' ? 'Bug' : 'Idea'}{' '}
          <span className="faint small" style={{ fontWeight: 500 }}>
            #{r.id} · {when(r.at)}
          </span>
        </>
      }
      sub={
        <>
          {r.email ?? (r.user_id ? 'Signed in' : 'Signed out, no email')}
          {r.plan_status && r.plan_status !== 'signed-out' && (
            <>
              {' '}
              <StatusPill s={r.plan_status === 'none' ? 'signed-up' : r.plan_status} />
            </>
          )}
        </>
      }
      action={
        <div className="row gap-s">
          <select className="a-input sm" value={r.status} disabled={busy || DEMO} onChange={(e) => void save({ status: e.target.value as FeedbackStatus })} aria-label="Status">
            {STATUSES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
          {r.email && (
            <a className="a-btn sm" href={`mailto:${r.email}?subject=${subject}&body=${quoted}`}>
              <Mail size={14} /> Reply
            </a>
          )}
          <button
            className="a-icon"
            title="Delete report"
            disabled={busy || DEMO}
            onClick={async () => {
              if (!window.confirm(`Delete report #${r.id}? This can't be undone.`)) return
              setBusy(true)
              try {
                await api.deleteFeedback(r.id)
                onChanged()
              } catch (e) {
                setErr((e as Error).message)
                setBusy(false)
              }
            }}
          >
            <Trash2 size={15} />
          </button>
        </div>
      }
    >
      <div className="row gap" style={{ alignItems: 'flex-start' }}>
        <div className="grow" style={{ minWidth: 0 }}>
          <p style={{ whiteSpace: 'pre-wrap', margin: 0, fontSize: 14.5 }}>{r.message}</p>
          <div className="faint small mt-s">
            {[
              r.app_version && `v${r.app_version}`,
              device,
              r.platform,
              r.source && `from ${SOURCE[r.source] ?? r.source}${r.screen && r.screen !== r.source ? ` (${r.screen} tab)` : ''}`,
              r.viewport,
              r.locale,
            ]
              .filter(Boolean)
              .join(' · ')}
          </div>
          {r.email_error && <div className="small warn mt-s">Email to you failed: {r.email_error}</div>}
          <textarea
            className="a-input mt"
            style={{
              height: 'auto',
              minHeight: 56,
              padding: '8px 12px',
              resize: 'vertical',
            }}
            placeholder="Private note (what you found, what you replied)…"
            maxLength={2000}
            value={note}
            disabled={DEMO}
            onChange={(e) => setNote(e.target.value)}
            onBlur={() => note !== (r.note ?? '') && void save({ note })}
          />
          {err && <div className="a-error mt-s">{err}</div>}
        </div>
        {r.screenshot_url && (
          <button onClick={() => setBig(!big)} title={big ? 'Smaller' : 'Bigger'} style={{ flex: 'none' }}>
            <img
              src={r.screenshot_url}
              alt="Screenshot"
              style={{
                width: big ? 360 : 120,
                maxWidth: '40vw',
                borderRadius: 10,
                boxShadow: '0 0 0 1px var(--line)',
                display: 'block',
              }}
            />
          </button>
        )}
      </div>
    </Card>
  )
}
