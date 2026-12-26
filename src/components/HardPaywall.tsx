import { useEffect, useMemo, useState } from 'react'
import { BookOpen, Sparkles, Check, Crown, Dna, Lock, MessageCircle, Target, Unlock } from 'lucide-react'
import type { PurchasesPackage } from '@revenuecat/purchases-capacitor'
import { buy, buyOnWeb, getPackages, getProState, getWebPlans, purchasesAvailable, refreshPro, restore } from '../lib/pro'
import { webBillingAvailable, type WebPlan } from '../lib/webBilling'
import { useGoals } from '../lib/hooks'
import { getSupabase } from '../lib/sync'
import { getOnboarding } from '../lib/plan'
import { APP_NAME, DISPLAY_PRICES, PLAY_URL, PRIVACY_URL, PRO_NAME, TERMS_URL, isNativeApp } from '../lib/brand'
import { trialDays } from './ProSheets'
import { getAttribution, track } from '../lib/analytics'
import { CancelSurvey, useSubscriberState } from './CancelSurvey'
import { FeedbackSheet } from './FeedbackSheet'

/*
 * The hard paywall. Nothing in the app opens without an active subscription or trial.
 * It leans on the plan they just built (the endowment effect), answers their own struggles,
 * makes the trial feel safe with a clear timeline, and prices with confidence:
 * yearly first, framed per week, with the saving against monthly spelled out.
 */

const BENEFITS: { icon: typeof Target; title: string; sub: string; for: string[] }[] = [
  {
    icon: Target,
    title: 'Close your protein gap in one tap',
    sub: 'Short at 6 pm? See the plant foods and recipes that fill it for the fewest calories.',
    for: ['I never know if I ate enough protein', 'High-protein meals blow my calories'],
  },
  {
    icon: Dna,
    title: 'Complete protein, checked for you',
    sub: 'Know your day covers lysine and methionine, and what to add if it doesn’t.',
    for: ["I worry I'm missing complete protein"],
  },
  {
    icon: BookOpen,
    title: 'High-protein vegan recipes, ready to log',
    sub: 'Quick meals and special ones, all with protein per serving worked out.',
    for: ['I eat the same few things and get bored', "I don't know which plant foods are high in protein"],
  },
  {
    icon: MessageCircle,
    title: 'A plant protein coach in your pocket',
    sub: 'Ask what to eat next. It knows your targets and what you logged today.',
    for: ["I don't know which plant foods are high in protein", 'Tracking feels like a chore'],
  },
]

const money = (n: number, currency: string) => {
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency, maximumFractionDigits: 2 }).format(n)
  } catch {
    return `${n.toFixed(2)} ${currency}`
  }
}

interface Option {
  id: string
  kind: 'annual' | 'monthly'
  price: number
  currency: string
  priceString: string
  trial: number | null
  pkg?: PurchasesPackage
  /** Card checkout on the web */
  web?: WebPlan
}

function fromPackage(p: PurchasesPackage): Option | null {
  const period = p.product.subscriptionPeriod ?? ''
  const kind = p.packageType === 'ANNUAL' || period === 'P1Y' ? 'annual' : p.packageType === 'MONTHLY' || period === 'P1M' ? 'monthly' : null
  if (!kind) return null
  return { id: p.identifier, kind, price: p.product.price, currency: p.product.currencyCode, priceString: p.product.priceString, trial: trialDays(p), pkg: p }
}

/** What the store will charge, or the list prices from brand.config.json when the store can't be reached (web, emulator). */
function fallbackOptions(): Option[] {
  const { currency, annual, monthly, trialDays: t } = DISPLAY_PRICES
  return [
    { id: 'annual', kind: 'annual', price: annual, currency, priceString: money(annual, currency), trial: t },
    { id: 'monthly', kind: 'monthly', price: monthly, currency, priceString: money(monthly, currency), trial: null },
  ]
}

export function HardPaywall() {
  const goals = useGoals()
  const [struggles, setStruggles] = useState<string[]>([])
  const [options, setOptions] = useState<Option[]>()
  const [chosen, setChosen] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string>()
  const native = isNativeApp()
  const canBuy = purchasesAvailable()
  const byCard = webBillingAvailable()

  const sub = useSubscriberState()
  const [survey, setSurvey] = useState(false)
  const [report, setReport] = useState(false)
  useEffect(() => void getOnboarding().then((s) => setStruggles(s.answers.struggles)), [])
  useEffect(() => track('paywall_view', { source: 'gate' }), [])

  const [loadTry, setLoadTry] = useState(0)
  useEffect(() => {
    const done = (list: Option[]) => {
      const sorted = [...list].sort((x, y) => (x.kind === y.kind ? 0 : x.kind === 'annual' ? -1 : 1))
      setOptions(sorted)
      setChosen(sorted[0]?.id)
    }
    if (byCard) {
      getWebPlans().then(
        (plans) => done(plans.length ? plans.map((p) => ({ ...p, pkg: undefined, web: p })) : fallbackOptions()),
        (e: unknown) => {
          const detail = storeErrorText(e)
          setMsg(`Couldn't load the checkout. ${detail}`)
          track('paywall_plans_error', { detail: detail.slice(0, 200) })
          done(fallbackOptions())
        },
      )
      return
    }
    if (!canBuy) return done(fallbackOptions())
    getPackages().then(
      (p) => {
        const list = p.map(fromPackage).filter((o): o is Option => !!o)
        if (!list.length) {
          setMsg('Google Play returned no plans for this account yet. Please try again in a minute.')
          track('paywall_no_plans', { packages: p.length })
        }
        done(list.length ? list : fallbackOptions())
      },
      (e: unknown) => {
        const detail = storeErrorText(e)
        setMsg(`Couldn't load plans from Google Play. ${detail}`)
        track('paywall_plans_error', { detail: detail.slice(0, 200) })
        done(fallbackOptions())
      },
    )
  }, [canBuy, byCard, loadTry])

  const annual = options?.find((o) => o.kind === 'annual')
  const monthly = options?.find((o) => o.kind === 'monthly')
  const save = annual && monthly && monthly.price > 0 ? Math.round((1 - annual.price / (monthly.price * 12)) * 100) : 0
  const pick = options?.find((o) => o.id === chosen)
  const trial = pick?.trial ?? null
  const purchasable = (canBuy && !!pick?.pkg) || !!pick?.web

  // Their own struggles first, so the paywall answers what they told us.
  const benefits = useMemo(() => {
    const hit = (b: (typeof BENEFITS)[number]) => b.for.some((s) => struggles.includes(s))
    return [...BENEFITS.filter(hit), ...BENEFITS.filter((b) => !hit(b))]
  }, [struggles])

  async function run(fn: () => Promise<boolean>, failMsg: string) {
    setBusy(true)
    setMsg(undefined)
    try {
      const ok = await fn()
      if (!ok && failMsg) setMsg(failMsg)
      // On success the app opens by itself: the gate is watching Pro.
    } catch (e) {
      setMsg((e as Error).message || 'Something went wrong. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  async function signOut() {
    const sb = await getSupabase()
    await sb?.auth.signOut()
  }

  const perWeek = (o: Option) => money(o.kind === 'annual' ? o.price / 52 : (o.price * 12) / 52, o.currency)

  return (
    <div className="ob pw">
      <div className="ob-body">
        <div className="pw-badge">
          <Crown size={15} /> {PRO_NAME}
        </div>
        <h1 className="h1 ob-title mt-16">
          Your <span style={{ color: 'var(--protein)' }}>{goals.protein} g</span> protein plan is ready.
        </h1>
        <div className="muted mt-8">Unlock it and {APP_NAME} shows you what to eat to hit it, every day.</div>

        <div className="col gap-16 mt-24">
          {benefits.slice(0, 3).map((b) => (
            <div className="row gap-12" key={b.title} style={{ alignItems: 'flex-start' }}>
              <span className="pro-feature-icon">
                <b.icon size={17} />
              </span>
              <div>
                <div style={{ fontWeight: 600 }}>{b.title}</div>
                <div className="small muted">{b.sub}</div>
              </div>
            </div>
          ))}
        </div>


        <div className="col gap-8 mt-24" role="radiogroup" aria-label="Choose a plan">
          {!options ? (
            <>
              <div className="skeleton" style={{ height: 72 }} />
              <div className="skeleton" style={{ height: 72 }} />
            </>
          ) : (
            options.map((o) => (
              <button
                key={o.id}
                role="radio"
                className="plan pw-plan"
                aria-pressed={chosen === o.id}
                aria-checked={chosen === o.id}
                onClick={() => {
                  if (chosen !== o.id) track('plan_select', { plan: o.kind })
                  setChosen(o.id)
                }}
              >
                {o.kind === 'annual' && <span className="pw-ribbon">Best value{save > 0 ? ` · save ${save}%` : ''}</span>}
                <div className="grow" style={{ textAlign: 'left' }}>
                  <div style={{ fontWeight: 650 }}>
                    {o.kind === 'annual' ? 'Yearly' : 'Monthly'}
                    {o.trial ? <span className="pro-tag">{o.trial} days free</span> : null}
                  </div>
                  <div className="small muted num">
                    {o.priceString} / {o.kind === 'annual' ? 'year' : 'month'}
                    {o.kind === 'annual' && monthly ? <s className="faint" style={{ marginLeft: 6 }}>{money(monthly.price * 12, o.currency)}</s> : null}
                  </div>
                </div>
                <div className="pw-week num">
                  <b>{perWeek(o)}</b>
                  <span className="tiny faint">per week</span>
                </div>
                <span className="plan-check">{chosen === o.id && <Check size={16} />}</span>
              </button>
            ))
          )}
        </div>

        {msg && (
          <div className="small mt-16" style={{ color: 'var(--danger)' }}>
            {msg}
          </div>
        )}

        {trial ? (
          <div className="pw-timeline mt-24" aria-label="How your free trial works">
            <TimelineRow icon={<Unlock size={15} />} title="Today" sub="Full access to everything. No charge today." on />
            <TimelineRow icon={<Sparkles size={15} />} title={`Days 1 to ${trial}`} sub="Hit your protein with the gap closer, recipes and coach. See the difference for yourself." />
            <TimelineRow
              icon={<Lock size={15} />}
              title={`Day ${trial}`}
              sub={`Your subscription starts${pick ? ` at ${pick.priceString} a ${pick.kind === 'annual' ? 'year' : 'month'}` : ''}. Cancel before then and you pay nothing.`}
            />
          </div>
        ) : null}

        <div className="tiny faint mt-16">
          {trial ? `Free for ${trial} days, then ` : ''}
          {pick ? `${pick.priceString} a ${pick.kind === 'annual' ? 'year' : 'month'}, charged to your ${byCard ? 'card' : 'Google Play account'}${trial ? ' when the trial ends' : ''}. ` : ''}
          {byCard ? 'Renews automatically until you cancel. Cancel any time in Settings → Manage, or from the link in your receipt. Works on the web and in the Android app.' : 'Renews automatically unless you cancel at least 24 hours before the period ends. Cancel any time in Google Play → Subscriptions.'} Coach and AI answers are general information, not medical advice.
        </div>
        <div className="row wrap gap-8 mt-8 tiny">
          {canBuy && (
            <button
              className="link"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const ok = await restore()
                  track('restore', { ok })
                  return ok
                }, 'No active subscription found for this Google account.')
              }
            >
              Restore purchases
            </button>
          )}
          <a href={TERMS_URL} target="_blank" rel="noreferrer">Terms</a>
          <a href={PRIVACY_URL} target="_blank" rel="noreferrer">Privacy</a>
          <button className="link" onClick={() => void signOut()}>
            Sign out
          </button>
          {sub && sub.status === 'expired' && (
            <button className="link" onClick={() => setSurvey(true)}>
              Tell us why you left
            </button>
          )}
          <button className="link" onClick={() => setReport(true)}>
            Report a problem
          </button>
        </div>
      </div>

      <div className="ob-foot col gap-8">
        {purchasable ? (
          <>
            <button className="btn btn-accent btn-block ob-cta" disabled={busy || !pick} onClick={() => pick && void run(() => purchase(pick), '')}>
              {busy ? <span className="spinner" /> : trial ? `Start my ${trial}-day free trial` : 'Subscribe'}
            </button>
            <div className="tiny faint center">{trial ? 'No charge today. Cancel any time.' : 'Cancel any time.'}</div>
            {byCard && (
              <div className="row wrap gap-16 tiny" style={{ justifyContent: 'center' }}>
                <button className="link" disabled={busy} onClick={() => void run(checkAgain, `No active ${PRO_NAME} on this account yet.`)}>
                  I've subscribed, check again
                </button>
                {/Android/i.test(navigator.userAgent) && (
                  <a href={playUrl()} target="_blank" rel="noreferrer" onClick={() => track('play_redirect')}>
                    Use Google Play instead
                  </a>
                )}
              </div>
            )}
          </>
        ) : byCard && !options ? (
          <button className="btn btn-accent btn-block ob-cta" disabled aria-label="Loading plans">
            <span className="spinner" />
          </button>
        ) : (native && canBuy) || byCard ? (
          <button className="btn btn-accent btn-block ob-cta" disabled={busy} onClick={() => { setMsg(undefined); setLoadTry((n) => n + 1) }}>
            Plans didn't load. Try again
          </button>
        ) : native ? (
          <div className="small muted center">Purchases aren't set up in this build yet.</div>
        ) : (
          <>
            <a className="btn btn-accent btn-block ob-cta" href={playUrl()} target="_blank" rel="noreferrer" onClick={() => track('play_redirect')}>
              Start your free trial in the Android app
            </a>
            <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void run(checkAgain, `No active ${PRO_NAME} on this account yet.`)}>
              I've subscribed, check again
            </button>
          </>
        )}
      </div>
      {survey && <CancelSurvey source="lapsed" onClose={() => setSurvey(false)} />}
      {report && <FeedbackSheet source="paywall" onClose={() => setReport(false)} />}
    </div>
  )
}

/** Buys a plan, recording each step for the paywall conversion numbers. */
async function purchase(o: Option): Promise<boolean> {
  const plan = o.kind
  track('purchase_start', { plan })
  try {
    const ok = o.web ? await buyOnWeb(o.web) : await buy(o.pkg!)
    track(ok ? 'purchase_success' : 'purchase_cancel', { plan })
    return ok
  } catch (e) {
    track('purchase_error', { plan, message: String((e as Error).message ?? e).slice(0, 100) })
    throw e
  }
}

/** Asks our server, then the card checkout, whether this account is Pro. */
async function checkAgain(): Promise<boolean> {
  if ((await refreshPro()).pro) return true
  if (webBillingAvailable()) await getWebPlans()
  return getProState().pro
}

/** The Play listing, carrying the link they came from so the install is credited to it. */
function playUrl(): string {
  const { link } = getAttribution()
  if (!link) return PLAY_URL
  return `${PLAY_URL}&referrer=${encodeURIComponent(`gw=${link}&utm_source=gramwell-web`)}`
}

function TimelineRow({ icon, title, sub, on }: { icon: React.ReactNode; title: string; sub: string; on?: boolean }) {
  return (
    <div className={`pw-step ${on ? 'on' : ''}`}>
      <span className="pw-dot">{icon}</span>
      <div>
        <div style={{ fontWeight: 600 }}>{title}</div>
        <div className="small muted">{sub}</div>
      </div>
    </div>
  )
}

/** The store's own words, so a failed load says why instead of a generic line. */
function storeErrorText(e: unknown): string {
  const err = (e ?? {}) as { message?: string; code?: string | number; underlyingErrorMessage?: string; readableErrorCode?: string }
  const parts = [err.readableErrorCode ?? err.code, err.underlyingErrorMessage ?? err.message].filter(Boolean)
  return parts.length ? `(${parts.join(': ')})` : ''
}
