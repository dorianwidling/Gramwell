import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { FeedbackSheet } from '../components/FeedbackSheet'
import { ArrowLeft, Check, Dumbbell, Flame, HeartPulse, Leaf, Trophy } from 'lucide-react'
import { APP_NAME, PRIVACY_URL, publicOrigin } from '../lib/brand'
import { closeTheGap } from '../lib/plant'
import { LIBRARY } from '../lib/veganRecipes'
import { saveDiet, saveGoals } from '../lib/hooks'
import { saveWeighIn } from '../lib/energy'
import { todayISO, fmtG } from '../lib/nutrition'
import { getSupabase, syncNow } from '../lib/sync'
import { googleAvailable, inAppBrowser, signInWithGoogle } from '../lib/googleAuth'
import { EMAIL_OPT_IN_SENDER, EMAIL_OPT_IN_TEXT, queueProfile } from '../lib/profile'
import { getAttribution, track } from '../lib/analytics'
import {
  buildPlan,
  cmToFtIn,
  dietFromAnswers,
  ftInToCm,
  getOnboarding,
  kgToLb,
  lbToKg,
  saveOnboarding,
  type Activity,
  type Answers,
  type DietKind,
  type GoalKind,
  type HeardFrom,
} from '../lib/plan'

/*
 * Onboarding, in the order that builds commitment:
 * 1. the first question right away, under a one-line promise (a welcome screen lost most visitors), 2. small easy choices about them, 3. the pain in their words, 4. what changes when it's fixed,
 * 5. the numbers we need (and, if no link told us, one tap on who sent them), 6. a visible "building your plan" moment, 7. their plan, with the gap closer working on it,
 * 8. save it to an account. The paywall comes right after, framed around the plan they just built.
 */

const GOALS: { id: GoalKind; icon: typeof Leaf; title: string; sub: string }[] = [
  { id: 'muscle', icon: Dumbbell, title: 'Build muscle', sub: 'Get stronger on plants' },
  { id: 'lose', icon: Flame, title: 'Lose fat', sub: 'Keep muscle while you lean out' },
  { id: 'sport', icon: Trophy, title: 'Perform better', sub: 'Train hard and recover faster' },
  { id: 'health', icon: HeartPulse, title: 'Eat healthier', sub: 'More energy, fewer gaps' },
]
const DIETS: { id: DietKind; sub: string }[] = [
  { id: 'Vegan', sub: 'No animal products' },
  { id: 'Vegetarian', sub: 'Plants, plus eggs or dairy' },
  { id: 'Mostly plants', sub: 'Plant-based, flexible' },
]
const AVOID = ['Soy-free', 'Gluten-free', 'Nut allergy', 'Low FODMAP']
const STRUGGLES = [
  'I never know if I ate enough protein',
  "I don't know which plant foods are high in protein",
  'High-protein meals blow my calories',
  'I eat the same few things and get bored',
  "I worry I'm missing complete protein",
  'Tracking feels like a chore',
]
const WINS = ['More energy through the day', 'Visible muscle', 'Faster recovery after training', 'Feeling full, fewer cravings', 'Proof that plants are enough', 'Stop worrying about deficiencies']
const ACTIVITIES: { id: Activity; title: string; sub: string }[] = [
  { id: 'desk', title: 'Mostly sitting', sub: 'Desk job, little exercise' },
  { id: 'light', title: 'Lightly active', sub: 'Walks, training 1-3 times a week' },
  { id: 'active', title: 'Active', sub: 'Training 4-5 times a week' },
  { id: 'athlete', title: 'Very active', sub: 'Hard training most days or a physical job' },
]

// "Who sent you?", for people who didn't come through one of our short links (Play Store search, a friend, a creator
// who mentioned us without a link). One tap; only the two that need a name show a box for it.
const SOURCES: { id: HeardFrom; title: string; ask?: string }[] = [
  { id: 'instagram', title: 'Instagram' },
  { id: 'creator', title: 'A creator I follow', ask: 'Who? Their name or @handle' },
  { id: 'friend', title: 'A friend or family member' },
  { id: 'play-search', title: 'Searching Google Play' },
  { id: 'tiktok-youtube', title: 'TikTok or YouTube' },
  { id: 'other', title: 'Something else', ask: 'Where? (optional)' },
]

/** True when a short link or campaign tag already says where they came from, so the question is skipped. */
function sourceKnown() {
  const at = getAttribution()
  // Google Play fills in "google-play / organic" for store searches: that's exactly who we want to ask.
  return !!at.link || (!!at.utm_source && at.utm_source !== 'google-play')
}

// 'welcome' and 'goal' show the same screen: the goal question. 'goal' stays in the list so a half-finished quiz
// saved by an older version resumes in the right place.
const STEPS = ['welcome', 'goal', 'diet', 'struggles', 'wins', 'body', 'activity', 'source', 'building', 'plan', 'account'] as const
type Step = (typeof STEPS)[number]

export function Onboarding({ onSignedIn }: { onSignedIn: () => void }) {
  const [a, setA] = useState<Answers>()
  const [i, setI] = useState(0)
  useEffect(
    () =>
      void getOnboarding().then((s) => {
        setA(s.answers)
        // Resume where they left off, but never inside the "building" animation.
        setI(s.step === STEPS.indexOf('building') ? STEPS.indexOf('plan') : Math.min(s.step, STEPS.length - 1))
      }),
    [],
  )
  // Every screen seen, for the onboarding drop-off chart in the dashboard.
  useEffect(() => {
    if (a) track('onboarding_step', { step: STEPS[i], index: i })
  }, [i, !!a]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!a) return <div className="ob" />

  const step: Step = STEPS[i]
  const update = (patch: Partial<Answers>) => {
    const next = { ...a, ...patch }
    setA(next)
    void saveOnboarding({ done: false, answers: next, step: i })
    return next
  }
  const go = (n: number, answers = a) => {
    // Step over "Who sent you?" (either way) when a link already told us.
    if (STEPS[n] === 'source' && sourceKnown()) n += n >= i ? 1 : -1
    setI(n)
    void saveOnboarding({ done: false, answers, step: n })
    window.scrollTo({ top: 0 })
  }
  const next = (answers = a) => go(Math.min(STEPS.length - 1, i + 1), answers)
  const back = () => go(i <= STEPS.indexOf('diet') ? 0 : i - 1)
  const progress = i === 0 ? 0 : Math.round((i / (STEPS.length - 1)) * 100)

  return (
    <div className="ob">
      {step !== 'welcome' && step !== 'goal' && step !== 'building' && (
        <div className="ob-top">
          <button className="icon-btn" onClick={back} aria-label="Back">
            <ArrowLeft size={20} />
          </button>
          <div className="ob-progress" aria-hidden>
            <div style={{ width: `${progress}%` }} />
          </div>
        </div>
      )}
      {(step === 'welcome' || step === 'goal') && (
        <FirstQuestion goal={a.goal} onPick={(goal) => go(STEPS.indexOf('diet'), update({ goal }))} onSignIn={() => go(STEPS.indexOf('account'))} />
      )}
      {step === 'diet' && (
        <Question
          title="How do you eat?"
          sub="Every suggestion will fit this."
          footer={
            <button className="btn btn-accent btn-block ob-cta" disabled={!a.diet} onClick={() => next()}>
              Continue
            </button>
          }
        >
          {DIETS.map((d) => (
            <Option key={d.id} icon={<Leaf size={20} />} title={d.id} sub={d.sub} on={a.diet === d.id} onClick={() => update({ diet: d.id })} />
          ))}
          <div className="eyebrow mt-16">Anything to avoid?</div>
          <div className="row wrap gap-8">
            {AVOID.map((t) => (
              <button key={t} className="chip" aria-pressed={a.avoid.includes(t)} onClick={() => update({ avoid: toggle(a.avoid, t) })}>
                {t}
              </button>
            ))}
          </div>
        </Question>
      )}
      {step === 'struggles' && (
        <Question title="What makes protein hard for you?" sub="Pick all that sound like you." footer={<Continue disabled={!a.struggles.length} onClick={() => next()} />}>
          {STRUGGLES.map((s) => (
            <Option key={s} title={s} multi on={a.struggles.includes(s)} onClick={() => update({ struggles: toggle(a.struggles, s) })} />
          ))}
        </Question>
      )}
      {step === 'wins' && (
        <Question title="Picture hitting your protein every day. What changes?" sub="Pick the ones that matter most." footer={<Continue disabled={!a.wins.length} onClick={() => next()} />}>
          {WINS.map((s) => (
            <Option key={s} title={s} multi on={a.wins.includes(s)} onClick={() => update({ wins: toggle(a.wins, s) })} />
          ))}
        </Question>
      )}
      {step === 'body' && <Body a={a} update={update} onNext={() => next()} />}
      {step === 'activity' && (
        <Question title="How active are you?" sub="This sets your calories.">
          {ACTIVITIES.map((x) => (
            <Option key={x.id} title={x.title} sub={x.sub} on={a.activity === x.id} onClick={() => next(update({ activity: x.id }))} />
          ))}
        </Question>
      )}
      {step === 'source' && <Source a={a} update={update} onNext={next} />}
      {step === 'building' && <Building onDone={() => next()} />}
      {step === 'plan' && <PlanReveal a={a} onNext={() => next()} />}
      {step === 'account' && <SaveAccount a={a} onSignedIn={onSignedIn} onNew={() => go(0)} />}
    </div>
  )
}

const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v])

function Continue({ disabled, onClick, label = 'Continue' }: { disabled?: boolean; onClick: () => void; label?: string }) {
  return (
    <button className="btn btn-accent btn-block ob-cta" disabled={disabled} onClick={onClick}>
      {label}
    </button>
  )
}

function Question({ title, sub, children, footer }: { title: string; sub?: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <>
      <div className="ob-body">
        <h1 className="h1 ob-title">{title}</h1>
        {sub && <div className="muted mt-8">{sub}</div>}
        <div className="col gap-8 mt-24">{children}</div>
      </div>
      {footer && <div className="ob-foot">{footer}</div>}
    </>
  )
}

function Option({ icon, title, sub, on, multi, onClick }: { icon?: ReactNode; title: string; sub?: string; on: boolean; multi?: boolean; onClick: () => void }) {
  return (
    <button className="ob-option" aria-pressed={on} onClick={onClick}>
      {icon && <span className="ob-option-icon">{icon}</span>}
      <span className="grow">
        <span className="ob-option-title">{title}</span>
        {sub && <span className="small muted">{sub}</span>}
      </span>
      {multi && <span className="plan-check">{on && <Check size={15} />}</span>}
    </button>
  )
}

/** The first thing anyone sees: what Gramwell does for them in one line, and a question they can answer with one tap. */
function FirstQuestion({ goal, onPick, onSignIn }: { goal?: GoalKind; onPick: (g: GoalKind) => void; onSignIn: () => void }) {
  return (
    <>
      <div className="ob-body">
        <div className="ob-brand">
          <img src="/logo.svg" width={30} height={30} alt="" /> {APP_NAME}
        </div>
        <h1 className="h1 ob-title mt-16">Hit your protein on plants, every day.</h1>
        <div className="muted mt-8">Get your daily protein target and what to eat to reach it.</div>
        <h2 className="ob-ask mt-24">What's your main goal?</h2>
        <div className="col gap-8 mt-8">
          {GOALS.map((g) => (
            <Option key={g.id} icon={<g.icon size={20} />} title={g.title} sub={g.sub} on={goal === g.id} onClick={() => onPick(g.id)} />
          ))}
        </div>
      </div>
      <div className="ob-foot col">
        <button className="btn btn-ghost btn-sm" onClick={onSignIn}>
          I already have an account
        </button>
      </div>
    </>
  )
}

function Body({ a, update, onNext }: { a: Answers; update: (p: Partial<Answers>) => void; onNext: () => void }) {
  const imperial = a.units === 'imperial'
  const [ft, inch] = a.heightCm ? cmToFtIn(a.heightCm) : [undefined, undefined]
  const num = (v: string) => (v === '' ? undefined : Number(v))
  const ok = a.sex && a.age && a.age >= 13 && a.age <= 100 && a.heightCm && a.heightCm > 120 && a.weightKg && a.weightKg > 30
  return (
    <Question title="A bit about you" sub="Protein needs scale with your body. Only used for your plan." footer={<Continue disabled={!ok} onClick={onNext} />}>
      <div className="row between wrap gap-8">
        <div className="seg">
          {(['female', 'male'] as const).map((s) => (
            <button key={s} aria-pressed={a.sex === s} onClick={() => update({ sex: s })}>
              {s === 'female' ? 'Female' : 'Male'}
            </button>
          ))}
        </div>
        <div className="seg">
          <button aria-pressed={!imperial} onClick={() => update({ units: 'metric' })}>kg · cm</button>
          <button aria-pressed={imperial} onClick={() => update({ units: 'imperial' })}>lb · ft</button>
        </div>
      </div>
      <label className="ob-field">
        <span>Age</span>
        <input className="input" inputMode="numeric" value={a.age ?? ''} onChange={(e) => update({ age: num(e.target.value) })} placeholder="30" />
      </label>
      {imperial ? (
        <div className="row gap-8">
          <label className="ob-field grow">
            <span>Height, ft</span>
            <input className="input" inputMode="numeric" value={ft ?? ''} onChange={(e) => update({ heightCm: ftInToCm(num(e.target.value) ?? 0, inch ?? 0) })} placeholder="5" />
          </label>
          <label className="ob-field grow">
            <span>in</span>
            <input className="input" inputMode="numeric" value={inch ?? ''} onChange={(e) => update({ heightCm: ftInToCm(ft ?? 0, num(e.target.value) ?? 0) })} placeholder="8" />
          </label>
        </div>
      ) : (
        <label className="ob-field">
          <span>Height, cm</span>
          <input className="input" inputMode="numeric" value={a.heightCm ? Math.round(a.heightCm) : ''} onChange={(e) => update({ heightCm: num(e.target.value) })} placeholder="172" />
        </label>
      )}
      <label className="ob-field">
        <span>Weight, {imperial ? 'lb' : 'kg'}</span>
        <input
          className="input"
          inputMode="decimal"
          value={a.weightKg ? Math.round(imperial ? kgToLb(a.weightKg) : a.weightKg) : ''}
          onChange={(e) => {
            const v = num(e.target.value)
            update({ weightKg: v === undefined ? undefined : imperial ? lbToKg(v) : v })
          }}
          placeholder={imperial ? '160' : '72'}
        />
      </label>
    </Question>
  )
}

function Source({ a, update, onNext }: { a: Answers; update: (p: Partial<Answers>) => Answers; onNext: (answers?: Answers) => void }) {
  const pick = SOURCES.find((x) => x.id === a.heardFrom)
  const choose = (id: HeardFrom) => {
    const next = update({ heardFrom: id, heardFromName: id === a.heardFrom ? a.heardFromName : undefined })
    track('source_answer', { source: id })
    // One tap for most answers; a creator or "something else" gets a box for the name first.
    if (!SOURCES.find((x) => x.id === id)?.ask) onNext(next)
  }
  return (
    <Question
      title="Who sent you our way?"
      sub="One tap. It helps us thank the right people."
      footer={pick?.ask ? <Continue onClick={() => onNext()} label={a.heardFromName?.trim() ? 'Continue' : 'Skip the name'} /> : undefined}
    >
      {SOURCES.map((x) => (
        <Option key={x.id} title={x.title} on={a.heardFrom === x.id} onClick={() => choose(x.id)} />
      ))}
      {pick?.ask && (
        <label className="ob-field mt-8">
          <span>{pick.ask}</span>
          <input
            className="input"
            autoFocus
            maxLength={60}
            autoCapitalize="words"
            enterKeyHint="next"
            value={a.heardFromName ?? ''}
            onChange={(e) => update({ heardFromName: e.target.value })}
            onKeyDown={(e) => e.key === 'Enter' && onNext()}
            placeholder={pick.id === 'creator' ? '@plantpowered' : 'A blog, a podcast, a poster…'}
          />
        </label>
      )}
    </Question>
  )
}

const BUILD_STEPS = ['Working out your calories', 'Setting a plant-aware protein target', 'Matching foods to your diet', 'Picking your high-protein recipes']

function Building({ onDone }: { onDone: () => void }) {
  const [n, setN] = useState(0)
  useEffect(() => {
    if (n >= BUILD_STEPS.length) {
      const t = setTimeout(onDone, 500)
      return () => clearTimeout(t)
    }
    const t = setTimeout(() => setN(n + 1), 750)
    return () => clearTimeout(t)
  }, [n, onDone])
  return (
    <div className="ob-body ob-center">
      <div className="ob-ring">
        <div className="spinner" style={{ width: 34, height: 34, color: 'var(--accent)' }} />
      </div>
      <h1 className="h1 ob-title mt-24">Building your plan</h1>
      <div className="col gap-12 mt-24" style={{ alignSelf: 'stretch' }}>
        {BUILD_STEPS.map((s, k) => (
          <div key={s} className={`row gap-12 ob-build ${k < n ? 'done' : ''}`}>
            <span className="plan-check">{k < n && <Check size={15} />}</span>
            {s}
          </div>
        ))}
      </div>
    </div>
  )
}

function PlanReveal({ a, onNext }: { a: Answers; onNext: () => void }) {
  const plan = useMemo(() => buildPlan(a), [a])
  const g = plan.goals
  const diet = dietFromAnswers(a)
  // An illustration on their own numbers: a typical day lands about a quarter short.
  const gap = Math.max(20, Math.round(g.protein * 0.25 / 5) * 5)
  const ideas = useMemo(
    () =>
      closeTheGap({ gap, kcalLeft: Math.round(g.kcal * 0.2), foods: [], library: LIBRARY.map((r) => ({ id: r.id, name: r.name, servingGrams: r.servingGrams, per100: r.per100, plantBased: r.plantBased })), diet }).slice(0, 3),
    [gap, g.kcal, diet],
  )
  const goalWord = GOALS.find((x) => x.id === a.goal)?.title.toLowerCase() ?? 'feel your best'
  return (
    <>
      <div className="ob-body">
        <div className="eyebrow">Your plan</div>
        <h1 className="h1 ob-title mt-8">
          <span style={{ color: 'var(--protein)' }}>{g.protein} g</span> of protein a day
        </h1>
        <div className="muted mt-8">
          That's {plan.proteinPerKg} g per kg, set a little higher because plant protein digests slightly less completely. It's what it takes to {goalWord}.
        </div>
        <div className="ob-macros mt-24">
          <Stat label="Calories" value={g.kcal.toLocaleString()} />
          <Stat label="Protein" value={`${g.protein} g`} accent />
          <Stat label="Carbs" value={`${g.carbs} g`} />
          <Stat label="Fat" value={`${g.fat} g`} />
        </div>
        <div className="card mt-24 col gap-12">
          <div className="small">
            <b>Most days you'll be short somewhere.</b> Say it's 6 pm and you're {gap} g under. {APP_NAME} shows you the fewest-calorie way to close it:
          </div>
          {ideas.map((o) => (
            <div key={o.key} className="row between small">
              <span>
                {o.name} <span className="faint">· {o.amount === `${Math.round(o.grams)} g` ? `${fmtG(o.grams)} g` : o.amount}</span>
              </span>
              <span className="num" style={{ color: 'var(--protein)', fontWeight: 650, whiteSpace: 'nowrap' }}>
                +{Math.round(o.protein)} g · {Math.round(o.kcal)} kcal
              </span>
            </div>
          ))}
        </div>
        {a.wins.length > 0 && (
          <div className="small muted mt-16">
            Built for what you want: <b className="ink">{a.wins.slice(0, 2).join(' and ').toLowerCase()}</b>.
          </div>
        )}
      </div>
      <div className="ob-foot">
        <Continue onClick={onNext} label="Save my plan" />
      </div>
    </>
  )
}

function Stat({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="ob-stat">
      <div className="num" style={{ fontWeight: 650, fontSize: 20, color: accent ? 'var(--protein)' : undefined }}>
        {value}
      </div>
      <div className="tiny faint">{label}</div>
    </div>
  )
}

/** Saves the plan into the app and to an account, so the plan and the subscription follow them to every device. */
async function applyPlan(a: Answers) {
  if (!a.goal) return // signing in to an existing account: keep their saved goals
  await saveGoals(buildPlan(a).goals)
  await saveDiet(dietFromAnswers(a))
  if (a.weightKg) await saveWeighIn(todayISO(), a.weightKg)
}

/** Once signed in: save the plan they built (if any), mark onboarding done and sync. Also runs after the web Google redirect. */
let finishing: Promise<void> | null = null
export function finishOnboarding(a?: Answers): Promise<void> {
  // The sign-in form and the app's auth listener can both get here; do the work once.
  finishing ??= doFinish(a).finally(() => (finishing = null))
  return finishing
}
async function doFinish(a?: Answers) {
  const answers = a ?? (await getOnboarding()).answers
  await applyPlan(answers)
  await saveOnboarding({ done: true, answers, step: 0 })
  // A new account from the quiz: send their answers and email choice to the server (and on to the email list).
  if (answers.goal) void queueProfile(answers)
  void syncNow()
}

export function SaveAccount({ a, onSignedIn, onNew, title }: { a?: Answers; onSignedIn: () => void; onNew?: () => void; title?: string }) {
  const [mode, setMode] = useState<'up' | 'in'>(a?.goal ? 'up' : 'in')
  const [form, setForm] = useState({ email: '', password: '' })
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string>()
  const [optIn, setOptIn] = useState(false)
  const [report, setReport] = useState(false)
  const newAccount = mode === 'up' && !!a?.goal
  // The opt-in rides along with the answers, saved before leaving for Google so it survives the redirect.
  const withOptIn = async () => {
    if (!a) return a
    const answers = { ...a, emailOptIn: newAccount && optIn }
    const s = await getOnboarding()
    await saveOnboarding({ ...s, answers })
    return answers
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setMsg(undefined)
    const answers = await withOptIn()
    const sb = await getSupabase()
    if (!sb) return setBusy(false)
    const res =
      mode === 'in'
        ? await sb.auth.signInWithPassword({ email: form.email.trim(), password: form.password })
        : await sb.auth.signUp({ email: form.email.trim(), password: form.password, options: { emailRedirectTo: `${publicOrigin()}/app` } })
    setBusy(false)
    if (res.error) return setMsg(res.error.message)
    if (mode === 'up' && !res.data.session) {
      setMode('in')
      return setMsg('Check your email to confirm your account, then sign in here.')
    }
    track(mode === 'up' ? 'sign_up' : 'sign_in', { method: 'email' })
    await finishOnboarding(answers)
    onSignedIn()
  }

  async function google() {
    setBusy(true)
    setMsg(undefined)
    try {
      const answers = await withOptIn()
      if (await signInWithGoogle()) {
        track(newAccount ? 'sign_up' : 'sign_in', { method: 'google' })
        await finishOnboarding(answers)
        onSignedIn()
      }
    } catch (e) {
      setMsg((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <form className="ob-body" onSubmit={submit} id="ob-account">
        <h1 className="h1 ob-title">{title ?? (mode === 'up' ? 'Save your plan' : 'Welcome back')}</h1>
        <div className="muted mt-8">{mode === 'up' ? 'Create your account so your plan and your log follow you to every device.' : 'Sign in to pick up where you left off.'}</div>
        {googleAvailable() && (
          <>
            <button type="button" className="btn btn-google btn-block mt-24" disabled={busy} onClick={() => void google()}>
              <GoogleG /> Continue with Google
            </button>
            <div className="ob-or">or with email</div>
          </>
        )}
        <div className={`col gap-8 ${googleAvailable() ? '' : 'mt-24'}`}>
          <input className="input" type="email" autoComplete="email" placeholder="Email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          <input
            className="input"
            type="password"
            autoComplete={mode === 'in' ? 'current-password' : 'new-password'}
            placeholder={mode === 'up' ? 'Password (6+ characters)' : 'Password'}
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
          />
          {msg && <div className="small" style={{ color: msg.startsWith('Check') ? 'var(--accent)' : 'var(--danger)' }}>{msg}</div>}
        </div>
        {mode === 'in' && !!inAppBrowser() && (
          <div className="small muted mt-16">
            Signed up with Google? Google sign-in doesn't work inside {inAppBrowser()}. Open <b className="ink">gramwell.app/app</b> in Safari or Chrome instead.
          </div>
        )}
        {newAccount && (
          <label className="ob-optin mt-16">
            <input type="checkbox" checked={optIn} onChange={(e) => setOptIn(e.target.checked)} />
            <span>
              {EMAIL_OPT_IN_TEXT}{' '}
              <a href={`${PRIVACY_URL}#email`} target="_blank" rel="noreferrer">
                Details
              </a>
              <span className="tiny faint" style={{ display: 'block', marginTop: 4 }}>{EMAIL_OPT_IN_SENDER}</span>
            </span>
          </label>
        )}
      </form>
      <div className="ob-foot col gap-8">
        <button className="btn btn-accent btn-block ob-cta" form="ob-account" disabled={busy || !form.email || form.password.length < 6}>
          {busy ? <span className="spinner" /> : mode === 'up' ? 'Create account' : 'Sign in'}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => (mode === 'in' && !a?.goal && onNew ? onNew() : (setMode(mode === 'in' ? 'up' : 'in'), setMsg(undefined)))}>
          {mode === 'in' ? (a?.goal ? 'New here? Create an account' : 'New here? Build my plan first') : 'I already have an account'}
        </button>
        {mode === 'in' && (
          <button type="button" className="link tiny" style={{ alignSelf: 'center' }} onClick={() => setReport(true)}>
            Trouble signing in? Tell us
          </button>
        )}
      </div>
      {report && <FeedbackSheet source="sign-in" onClose={() => setReport(false)} />}
    </>
  )
}

function GoogleG() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  )
}
