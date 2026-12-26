import type { ReactNode } from 'react'
import { ArrowDownRight, ArrowUpRight } from 'lucide-react'
import { Spark, fmt } from './charts'

/** A headline number with its change against the period before. */
export function Stat({
  label,
  value,
  now,
  before,
  sub,
  spark,
  upIsGood = true,
  hero,
  hint,
  onClick,
}: {
  label: string
  value: string
  now?: number | null
  before?: number | null
  sub?: ReactNode
  spark?: number[]
  upIsGood?: boolean
  hero?: boolean
  hint?: string
  onClick?: () => void
}) {
  let delta: ReactNode = null
  if (now !== undefined && now !== null && before !== undefined && before !== null && isFinite(now) && isFinite(before)) {
    const d = before === 0 ? (now === 0 ? 0 : null) : (now - before) / Math.abs(before)
    if (d !== null && Math.abs(d) >= 0.005) {
      const good = d > 0 === upIsGood
      delta = (
        <span className={`a-delta ${good ? 'good' : 'bad'}`} title="Compared with the same length of time just before">
          {d > 0 ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}
          {fmt.pct(Math.abs(d), 0)}
        </span>
      )
    } else if (d === null) delta = <span className="a-delta good">new</span>
  }
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag className={`a-stat${hero ? ' hero' : ''}${onClick ? ' click' : ''}`} onClick={onClick} title={hint}>
      <div className="a-stat-label">{label}</div>
      <div className="a-stat-row">
        <div className="a-stat-value num">{value}</div>
        {spark && <Spark values={spark} />}
      </div>
      <div className="a-stat-sub">
        {delta}
        {sub && <span className="faint">{sub}</span>}
      </div>
    </Tag>
  )
}

export function Card({ title, sub, action, children, className = '' }: { title?: ReactNode; sub?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`a-card ${className}`}>
      {(title || action) && (
        <header className="a-card-head">
          <div>
            {title && <h2>{title}</h2>}
            {sub && <div className="a-card-sub">{sub}</div>}
          </div>
          {action}
        </header>
      )}
      {children}
    </section>
  )
}

export function Pills<T extends string>({ value, options, onChange }: { value: T; options: { id: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="a-pills" role="group">
      {options.map((o) => (
        <button key={o.id} aria-pressed={value === o.id} onClick={() => onChange(o.id)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function PageHead({ title, sub }: { title: string; sub?: ReactNode }) {
  return (
    <div className="a-head">
      <h1>{title}</h1>
      {sub && <div className="muted">{sub}</div>}
    </div>
  )
}

export const STATUS_LABEL: Record<string, string> = {
  'signed-up': 'Signed up',
  trial: 'In trial',
  subscriber: 'Paying',
  active: 'Paying',
  cancelled: 'Cancelled',
  'billing-issue': 'Billing issue',
  expired: 'Ended',
  comp: 'Free Pro',
}
export function StatusPill({ s }: { s: string }) {
  return <span className={`a-status st-${s}`}>{STATUS_LABEL[s] ?? s}</span>
}

export const GOAL_LABEL: Record<string, string> = { muscle: 'Build muscle', lose: 'Lose fat', sport: 'Perform better', health: 'Eat healthier' }
export const ACTIVITY_LABEL: Record<string, string> = { desk: 'Mostly sitting', light: 'Lightly active', active: 'Active', athlete: 'Very active' }
export const STEP_LABEL: Record<string, string> = {
  // Welcome and goal are one screen since Dec 26, 2026.
  welcome: 'First screen (goal)',
  goal: 'Goal',
  diet: 'Diet',
  struggles: 'Struggles',
  wins: 'What they want',
  body: 'Body stats',
  activity: 'Activity',
  source: 'Who sent you?',
  building: 'Building plan',
  plan: 'Plan reveal',
  account: 'Create account',
}
export const HEARD_FROM_LABEL: Record<string, string> = {
  instagram: 'Instagram',
  creator: 'A creator',
  friend: 'A friend or family',
  'play-search': 'Google Play search',
  'tiktok-youtube': 'TikTok or YouTube',
  other: 'Something else',
}
export const CHANNEL_LABEL: Record<string, string> = {
  'ig-bio': 'IG bio',
  'ig-story': 'IG story',
  'ig-reel': 'IG reel',
  'ig-post': 'IG post',
  'ig-dm': 'IG DM',
  'ig-ad': 'IG ad',
  email: 'Email',
  qr: 'QR code',
  recipe: 'Recipe page',
  other: 'Other',
}
export const COUNTRY = (code: string) => {
  try {
    return code === '??' ? 'Unknown' : (new Intl.DisplayNames(undefined, { type: 'region' }).of(code) ?? code)
  } catch {
    return code
  }
}
export const DEVICE_LABEL: Record<string, string> = { ios: 'iPhone / iPad', android: 'Android', desktop: 'Computer', other: 'Other' }
export const APP_LABEL: Record<string, string> = { instagram: 'Instagram app', facebook: 'Facebook app', threads: 'Threads app', tiktok: 'TikTok app', browser: 'Normal browser' }

export function when(iso: string) {
  const d = new Date(iso)
  const diff = (Date.now() - d.getTime()) / 1000
  if (diff < 60) return 'just now'
  if (diff < 3600) return `${Math.floor(diff / 60)} min ago`
  if (diff < 86400) return `${Math.floor(diff / 3600)} h ago`
  if (diff < 7 * 86400) return `${Math.floor(diff / 86400)} d ago`
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' })
}
