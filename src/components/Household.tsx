import { useEffect, useState } from 'react'
import { Copy, Share2, Users } from 'lucide-react'
import { useToast } from './ui'
import { APP_NAME, publicOrigin } from '../lib/brand'
import { getKV, setKV } from '../lib/db'
import { createHousehold, getHousehold, joinHousehold, leaveHousehold, onHouseholdChange, type HouseholdInfo } from '../lib/sync'

export function Household({ email }: { email: string }) {
  const toast = useToast()
  const [info, setInfo] = useState<HouseholdInfo | null | undefined>(undefined)
  const [code, setCode] = useState('')
  const [name, setName] = useState('Our kitchen')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const [pending, setPending] = useState(false)

  const refresh = () =>
    getHousehold()
      .then(setInfo)
      .catch(() => setInfo(null))

  useEffect(() => {
    void refresh()
    void getKV<string>('pendingJoin').then((c) => {
      if (c) {
        setCode(c)
        setPending(true)
      }
    })
    return onHouseholdChange(() => void refresh())
  }, [])

  async function run(fn: () => Promise<void>, done: string) {
    setBusy(true)
    setError(undefined)
    try {
      await fn()
      await setKV('pendingJoin', null)
      setPending(false)
      await refresh()
      toast(done)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (info === undefined) return null
  const link = info ? `${publicOrigin()}/app#join=${info.invite_code}` : ''

  if (info)
    return (
      <section className="card mt-24 col gap-16">
        <div className="row">
          <div className="brand-mark" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>
            <Users size={17} />
          </div>
          <div className="grow">
            <div className="h3">{info.name}</div>
            <div className="small muted">Foods and recipes are shared. Logs, presets and targets stay personal.</div>
          </div>
        </div>
        <div className="list">
          {info.member_emails.map((m) => (
            <div key={m} className="list-item small">
              <span className="grow ellipsis">{m}</span>
              {m === email && <span className="badge">You</span>}
            </div>
          ))}
        </div>
        {info.member_emails.length < 2 && <div className="small muted">Invite someone with this code or link. They sign up in {APP_NAME} and join from Settings.</div>}
        <div className="row wrap">
          <div className="num" style={{ fontFamily: 'var(--display)', fontSize: 30, letterSpacing: '0.12em', fontWeight: 560 }}>{info.invite_code}</div>
          <div className="grow" />
          <button
            className="btn btn-soft btn-sm"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(link)
                toast('Invite link copied')
              } catch {
                toast(link)
              }
            }}
          >
            <Copy /> Copy link
          </button>
          {'share' in navigator && (
            <button
              className="btn btn-primary btn-sm"
              onClick={() => void navigator.share({ title: `Join me on ${APP_NAME}`, text: `Join my ${APP_NAME} household to share foods and recipes. Code: ${info.invite_code}`, url: link }).catch(() => {})}
            >
              <Share2 /> Share invite
            </button>
          )}
        </div>
        <button
          className="btn btn-ghost btn-sm btn-danger"
          style={{ alignSelf: 'flex-start' }}
          disabled={busy}
          onClick={() => {
            if (window.confirm('Leave this household? Foods and recipes you already have stay on your devices.')) void run(leaveHousehold, 'You left the household')
          }}
        >
          Leave household
        </button>
        {error && <div className="small" style={{ color: 'var(--danger)' }}>{error}</div>}
      </section>
    )

  return (
    <section className="card mt-24 col gap-16" style={pending ? { boxShadow: '0 0 0 2px var(--accent), var(--shadow)' } : undefined}>
      <div>
        <div className="h2">Share with your household</div>
        <div className="small muted mt-8">
          Share foods and recipes with someone you cook with. When either of you adds a recipe, the other sees it too. Each person keeps their own log, presets and targets.
        </div>
      </div>
      <form
        className="col gap-8"
        onSubmit={(e) => {
          e.preventDefault()
          void run(() => joinHousehold(code), 'Joined. Shared foods and recipes are on their way.')
        }}
      >
        <div className="field">
          <span>{pending ? 'You were invited. Join with this code:' : 'Have an invite code?'}</span>
          <div className="row gap-8">
            <input
              className="input num"
              style={{ letterSpacing: '0.15em', textTransform: 'uppercase', fontWeight: 600 }}
              placeholder="ABC123"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
            />
            <button className="btn btn-primary" disabled={busy || code.length !== 6}>
              Join
            </button>
          </div>
        </div>
      </form>
      {!pending && (
        <>
          <div className="row gap-8 small faint">
            <hr className="sep grow" style={{ margin: 0 }} /> or <hr className="sep grow" style={{ margin: 0 }} />
          </div>
          <div className="row gap-8">
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} aria-label="Household name" />
            <button className="btn btn-soft" disabled={busy || !name.trim()} onClick={() => void run(() => createHousehold(name), 'Household created. Share the invite.')}>
              Create
            </button>
          </div>
        </>
      )}
      {error && <div className="small" style={{ color: 'var(--danger)' }}>{error}</div>}
    </section>
  )
}
