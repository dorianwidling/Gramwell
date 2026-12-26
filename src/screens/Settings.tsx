import { useEffect, useState } from 'react'
import { Bug, Cloud, Download, Lightbulb, LogOut, Mail, Sparkles, Trash2 } from 'lucide-react'
import { NumberInput, useToast } from '../components/ui'
import { saveDiet, saveGoals, useDiet, useGoals } from '../lib/hooks'
import { db, getKV, setKV } from '../lib/db'
import { getSupabase, onSyncState, syncConfigured, syncNow, type SyncState } from '../lib/sync'
import type { Goals } from '../lib/types'
import { macrosFromCalories } from '../lib/plan'
import { Household } from '../components/Household'
import { APP_NAME, PRO_NAME, SUPPORT_EMAIL, isNativeApp, publicOrigin } from '../lib/brand'
import { webBillingAvailable } from '../lib/webBilling'
import { hasAIConsent, loadManageUrl, openManage, openPaywall, refreshPro, setAIConsent, usePro } from '../lib/pro'
import { track } from '../lib/analytics'
import { CancelSurvey, useSubscriberState } from '../components/CancelSurvey'
import { FeedbackSheet } from '../components/FeedbackSheet'
import type { FeedbackKind } from '../lib/feedback'

export function Settings() {
  const goals = useGoals()
  const toast = useToast()
  const [g, setG] = useState<Goals>(goals)
  const [importScale, setImportScale] = useState(1)
  useEffect(() => setG(goals), [goals])
  useEffect(() => void getKV<number>('importScale').then((v) => v && setImportScale(v)), [])

  const macroKcal = g.protein * 4 + g.carbs * 4 + g.fat * 9
  const dirty = JSON.stringify(g) !== JSON.stringify(goals)

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="h1">Settings</h1>
      </div>

      <Account />

      <ProCard />

      <section className="card mt-24 col gap-16">
        <div className="h2">Daily targets</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 12 }}>
          {(
            [
              ['kcal', 'Calories'],
              ['protein', 'Protein (g)'],
              ['carbs', 'Carbs (g)'],
              ['fat', 'Fat (g)'],
            ] as [keyof Goals, string][]
          ).map(([k, label]) => (
            <label className="field" key={k}>
              <span>{label}</span>
              <NumberInput value={g[k]} onChange={(n) => setG({ ...g, [k]: Math.round(n) })} />
            </label>
          ))}
        </div>
        <div>
          <div className="eyebrow" style={{ marginBottom: 10 }}>Optional</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 12 }}>
            {(
              [
                ['fiber', 'Fibre, at least (g)'],
                ['sugar', 'Sugars, at most (g)'],
                ['satFat', 'Sat. fat, at most (g)'],
              ] as [keyof Goals, string][]
            ).map(([k, label]) => (
              <label className="field" key={k}>
                <span>{label}</span>
                <NumberInput value={g[k]} placeholder="No target" onChange={(n) => setG({ ...g, [k]: n ? Math.round(n) : undefined })} />
              </label>
            ))}
          </div>
        </div>
        <div className="small faint num">
          Your macros add up to {Math.round(macroKcal).toLocaleString()} kcal
          {Math.abs(macroKcal - g.kcal) > 50 && ` (${macroKcal > g.kcal ? '+' : ''}${Math.round(macroKcal - g.kcal)} vs. your calorie target)`}.
        </div>
        <div className="small faint" style={{ marginTop: -8 }}>
          Know your calories but not your macros? Enter calories, tap Set macros from calories (it keeps your protein target), then adjust anything before saving.
        </div>
        <div className="row wrap gap-8">
          <button className="btn btn-soft btn-sm" disabled={!g.kcal} onClick={() => setG({ ...g, ...macrosFromCalories(g.kcal, g.protein), fiber: g.fiber ?? macrosFromCalories(g.kcal, g.protein).fiber })}>
            Set macros from calories
          </button>
          <button className="btn btn-ghost btn-sm" onClick={() => setG({ ...g, kcal: Math.round(macroKcal) })}>
            Set calories from macros
          </button>
          <div className="grow" />
          <button
            className="btn btn-primary btn-sm"
            disabled={!dirty}
            onClick={async () => {
              await saveGoals(g)
              toast('Targets saved')
            }}
          >
            Save targets
          </button>
        </div>
      </section>

      <DietPrefs />

      <section className="card mt-24 col gap-16">
        <div>
          <div className="h2">Recipe imports</div>
          <div className="small muted mt-8">Automatically scale imported recipes, for example ×2 if you always double them. You can still change it on the review screen.</div>
        </div>
        <div className="seg" style={{ alignSelf: 'flex-start' }}>
          {[1, 1.5, 2, 3].map((f) => (
            <button
              key={f}
              aria-pressed={importScale === f}
              onClick={async () => {
                setImportScale(f)
                await setKV('importScale', f)
              }}
            >
              ×{f}
            </button>
          ))}
        </div>
      </section>

      <HelpFeedback />

      <section className="card mt-24 col gap-8">
        <div className="h2">Your data</div>
        <div className="small muted">Download everything as a JSON file.</div>
        <button
          className="btn btn-soft btn-sm"
          style={{ alignSelf: 'flex-start', marginTop: 8 }}
          onClick={async () => {
            const data = {
              exportedAt: new Date().toISOString(),
              foods: await db.foods.toArray(),
              recipes: await db.recipes.toArray(),
              presets: await db.presets.toArray(),
              logs: await db.logs.toArray(),
              settings: await db.settings.toArray(),
            }
            const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
            const a = document.createElement('a')
            a.href = url
            a.download = `tare-export-${data.exportedAt.slice(0, 10)}.json`
            a.click()
            URL.revokeObjectURL(url)
          }}
        >
          <Download /> Export
        </button>
      </section>
      <div className="tiny faint mt-24" style={{ textAlign: 'center' }}>
        {APP_NAME} · version {new Date(__BUILD_TIME__).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} · Packaged food data from Open Food Facts (ODbL)
      </div>
    </div>
  )
}

function Account() {
  const toast = useToast()
  const [email, setEmail] = useState<string | null>(null)
  const [state, setState] = useState<SyncState>({ status: 'off' })
  const [form, setForm] = useState({ email: '', password: '' })
  const [mode, setMode] = useState<'in' | 'up'>('in')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string>()
  const [pendingInvite, setPendingInvite] = useState(false)
  useEffect(
    () =>
      void getKV<string>('pendingJoin').then((c) => {
        setPendingInvite(!!c)
        if (c) setMode('up')
      }),
    [],
  )

  useEffect(() => onSyncState(setState), [])
  useEffect(() => {
    let unsub: (() => void) | undefined
    void getSupabase().then((sb) => {
      if (!sb) return
      void sb.auth.getSession().then(({ data }) => setEmail(data.session?.user.email ?? null))
      const { data } = sb.auth.onAuthStateChange((_e, s) => setEmail(s?.user.email ?? null))
      unsub = () => data.subscription.unsubscribe()
    })
    return () => unsub?.()
  }, [])

  if (!syncConfigured()) return null

  if (email)
    return (
      <>
      <section className="card col gap-16">
        <div className="row">
          <div className="brand-mark" style={{ background: 'var(--accent)', color: 'var(--accent-ink)' }}>
            <Cloud size={17} />
          </div>
          <div className="grow">
            <div className="h3">Sync is on</div>
            <div className="small muted ellipsis">
              {email} ·{' '}
              {state.status === 'synced' && state.at ? `synced ${new Date(state.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : state.status}
            </div>
          </div>
          <button className="btn btn-soft btn-sm" onClick={() => void syncNow()}>Sync now</button>
        </div>
        {state.status === 'error' && <div className="small" style={{ color: 'var(--danger)' }}>{state.message}</div>}
        <button
          className="btn btn-ghost btn-sm"
          style={{ alignSelf: 'flex-start' }}
          onClick={async () => {
            const sb = await getSupabase()
            await sb?.auth.signOut()
            toast('Signed out. Your data stays on this device.')
          }}
        >
          <LogOut /> Sign out
        </button>
        <DeleteAccount />
      </section>
      <Household email={email} />
      </>
    )

  return (
    <section className="card col gap-16">
      <div>
        <div className="h2">Sync your devices</div>
        <div className="small muted mt-8">{pendingInvite && <b style={{ color: 'var(--accent)' }}>You've been invited to share foods and recipes. Create your account or sign in to join. </b>}Sign in with the same account on your phone and your Mac. Everything you log stays in sync.</div>
      </div>
      <form
        className="col gap-8"
        onSubmit={async (e) => {
          e.preventDefault()
          setBusy(true)
          setMsg(undefined)
          const sb = await getSupabase()
          if (!sb) return
          const res =
            mode === 'in'
              ? await sb.auth.signInWithPassword({ email: form.email.trim(), password: form.password })
              : await sb.auth.signUp({ email: form.email.trim(), password: form.password, options: { emailRedirectTo: `${publicOrigin()}/app` } })
          setBusy(false)
          if (res.error) return setMsg(res.error.message)
          if (mode === 'up' && !res.data.session) setMsg('Check your email to confirm your account, then sign in here.')
          else {
            toast('Signed in. Syncing…')
            void syncNow()
          }
        }}
      >
        <input className="input" type="email" autoComplete="email" placeholder="Email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        <input className="input" type="password" autoComplete={mode === 'in' ? 'current-password' : 'new-password'} placeholder="Password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        {msg && <div className="small" style={{ color: msg.startsWith('Check') ? 'var(--accent)' : 'var(--danger)' }}>{msg}</div>}
        <div className="row mt-8">
          <button className="btn btn-primary" disabled={busy || !form.email || form.password.length < 6}>
            {busy ? <span className="spinner" /> : mode === 'in' ? 'Sign in' : 'Create account'}
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setMode(mode === 'in' ? 'up' : 'in')}>
            {mode === 'in' ? 'New here? Create an account' : 'I already have an account'}
          </button>
        </div>
      </form>
    </section>
  )
}

const DIETS = ['Vegan', 'Vegetarian', 'Dairy-free', 'Gluten-free', 'Soy-free', 'Nut allergy', 'Low FODMAP', 'Halal', 'Kosher']

function DietPrefs() {
  const diet = useDiet()
  const [note, setNote] = useState(diet.note ?? '')
  useEffect(() => setNote(diet.note ?? ''), [diet.note])
  const toggle = (t: string) =>
    void saveDiet({ ...diet, tags: diet.tags.includes(t) ? diet.tags.filter((x) => x !== t) : [...diet.tags, t] })
  return (
    <section className="card mt-24 col gap-16">
      <div>
        <div className="h2">Food preferences</div>
        <div className="small muted mt-8">Macro ideas will only suggest foods that fit. Just for you, not your household.</div>
      </div>
      <div className="row wrap gap-8">
        {DIETS.map((t) => (
          <button key={t} className="chip" aria-pressed={diet.tags.includes(t)} onClick={() => toggle(t)}>
            {t}
          </button>
        ))}
      </div>
      <label className="field">
        <span>Anything else</span>
        <input
          className="input"
          placeholder="e.g. no mushrooms, love Greek yogurt"
          value={note}
          maxLength={200}
          onChange={(e) => setNote(e.target.value)}
          onBlur={() => note !== (diet.note ?? '') && void saveDiet({ ...diet, note: note.trim() })}
        />
      </label>
    </section>
  )
}

function ProCard() {
  const pro = usePro()
  const [consent, setConsent] = useState<boolean>()
  useEffect(() => void hasAIConsent().then(setConsent), [pro.pro])
  if (pro.loading) return null
  return (
    <section className="card mt-24 col gap-16">
      <div className="row">
        <div className="brand-mark" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>
          <Sparkles size={17} />
        </div>
        <div className="grow">
          <div className="h3">{pro.pro ? `You have ${PRO_NAME}` : PRO_NAME}</div>
          <div className="small muted">
            {pro.pro
              ? pro.source === 'comp'
                ? 'Included with your account.'
                : pro.expires
                  ? `Renews or ends ${new Date(pro.expires).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}.`
                  : 'Active.'
              : 'Meal photos, macro ideas, label scanning and AI recipe import.'}
          </div>
        </div>
        {!pro.pro ? (
          <button className="btn btn-accent btn-sm" onClick={() => void openPaywall()}>
            See Pro
          </button>
        ) : (
          pro.source === 'store' &&
          (isNativeApp() || webBillingAvailable()) && (
            <ManageButton />
          )
        )}
      </div>
      {pro.pro && consent !== undefined && (
        <div className="row small">
          <div className="grow muted">
            {consent ? 'AI features may send photos and food details to Anthropic (Claude) when you use them.' : "AI features are off on this device until you agree to send data to Anthropic (Claude)."}
          </div>
          {consent && (
            <button
              className="btn btn-ghost btn-sm"
              onClick={async () => {
                await setAIConsent(false)
                setConsent(false)
              }}
            >
              Turn off
            </button>
          )}
        </div>
      )}
      {!pro.pro && pro.signedIn && (
        <button className="btn btn-ghost btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => void refreshPro()}>
          Already subscribed? Refresh
        </button>
      )}
    </section>
  )
}

function DeleteAccount() {
  const toast = useToast()
  const [step, setStep] = useState<'idle' | 'confirm' | 'busy'>('idle')
  const [msg, setMsg] = useState<string>()
  if (step === 'idle')
    return (
      <button className="btn btn-ghost btn-sm btn-danger" style={{ alignSelf: 'flex-start' }} onClick={() => setStep('confirm')}>
        <Trash2 /> Delete account
      </button>
    )
  return (
    <div className="card flat col gap-8">
      <div className="small">
        This permanently deletes your account and your synced logs, targets, presets and weigh-ins. Foods and recipes you shared with a household stay with the household. Your subscription isn't cancelled automatically, so cancel it first (Manage, under {PRO_NAME}).
      </div>
      {msg && <div className="small" style={{ color: 'var(--danger)' }}>{msg}</div>}
      <div className="row gap-8">
        <button
          className="btn btn-sm btn-danger btn-soft"
          disabled={step === 'busy'}
          onClick={async () => {
            setStep('busy')
            setMsg(undefined)
            const sb = await getSupabase()
            const { error } = (await sb?.functions.invoke('account', { body: { action: 'delete' } })) ?? { error: new Error('Not signed in') }
            if (error) {
              setMsg('Could not delete the account. Check your connection and try again.')
              return setStep('confirm')
            }
            await sb?.auth.signOut()
            await db.delete()
            toast('Your account was deleted.')
            setTimeout(() => window.location.reload(), 800)
          }}
        >
          {step === 'busy' ? <span className="spinner" /> : 'Delete permanently'}
        </button>
        <button className="btn btn-ghost btn-sm" onClick={() => setStep('idle')}>
          Cancel
        </button>
      </div>
    </div>
  )
}

/** Manage subscription: opens Google Play, or the billing page for cards. Asks why first when they might be cancelling (answers go to the dashboard). */
function ManageButton() {
  const [survey, setSurvey] = useState(false)
  const sub = useSubscriberState()
  usePro() // re-renders once the link is known
  useEffect(() => void loadManageUrl(), [])
  // Already cancelled: just the store (to resubscribe or check the date).
  if (sub?.status === 'cancelled' || sub?.status === 'expired')
    return (
      <button
        className="btn btn-soft btn-sm"
        onClick={() => {
          track('manage_subscription')
          void openManage()
        }}
      >
        Manage
      </button>
    )
  return (
    <>
      <button
        className="btn btn-soft btn-sm"
        onClick={() => {
          track('manage_subscription')
          setSurvey(true)
        }}
      >
        Manage
      </button>
      {survey && <CancelSurvey source="manage" onClose={() => setSurvey(false)} />}
    </>
  )
}

/** Report a bug / Request a feature. Goes to the admin dashboard's Feedback tab and the admins' inbox. */
function HelpFeedback() {
  const [open, setOpen] = useState<FeedbackKind | null>(null)
  return (
    <section className="card mt-24 col gap-8">
      <div className="h2">Help & feedback</div>
      <div className="small muted">Found a bug, or wish {APP_NAME} did something? Tell us. It goes straight to the person who builds it.</div>
      <div className="row wrap gap-8" style={{ marginTop: 8 }}>
        <button className="btn btn-soft btn-sm" onClick={() => setOpen('bug')}>
          <Bug /> Report a bug
        </button>
        <button className="btn btn-soft btn-sm" onClick={() => setOpen('feature')}>
          <Lightbulb /> Request a feature
        </button>
        {SUPPORT_EMAIL && (
          <a className="btn btn-ghost btn-sm" href={`mailto:${SUPPORT_EMAIL}`}>
            <Mail /> Email us
          </a>
        )}
      </div>
      {open && <FeedbackSheet kind={open} source="settings" onClose={() => setOpen(null)} />}
    </section>
  )
}
