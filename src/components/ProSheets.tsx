import { useEffect, useState } from 'react'
import { BookOpen, Camera, Check, Dna, ShieldCheck, Target, MessageCircle } from 'lucide-react'
import type { PurchasesPackage } from '@revenuecat/purchases-capacitor'
import { Sheet } from './ui'
import { buy, closePrompt, getPackages, purchasesAvailable, restore, usePro, usePrompt, type ProFeature } from '../lib/pro'
import { APP_NAME, PRIVACY_URL, PRO_NAME, TERMS_URL, isNativeApp } from '../lib/brand'
import { track } from '../lib/analytics'

/** Renders the paywall or the AI consent screen when a feature asks for one. Mounted once in App. */
export function ProSheets() {
  const p = usePrompt()
  if (!p) return null
  return p.kind === 'paywall' ? <Paywall feature={p.feature} /> : <AIConsent />
}

const FEATURES: { id: ProFeature; also?: ProFeature[]; icon: typeof Camera; title: string; sub: string }[] = [
  { id: 'gap', icon: Target, title: 'Protein gap closer', sub: 'The plant foods and recipes that hit your protein for the fewest calories.' },
  { id: 'amino', icon: Dna, title: 'Complete-protein check', sub: 'See if today covers lysine and methionine, and what to add if not.' },
  { id: 'coach', icon: MessageCircle, title: 'Your plant protein coach', sub: 'Ask what to eat, what to limit and how to hit your targets. It knows your goals and today.' },
  { id: 'library', icon: BookOpen, title: 'Every Gramwell recipe', sub: 'The full library of high-protein vegan meals, quick and special.' },
  { id: 'meal', also: ['label', 'recipe', 'suggest'], icon: Camera, title: 'AI tools', sub: 'Meal photo estimates, label scanning and recipe import from a link or photo.' },
]
export const PERIOD: Record<string, string> = { P1M: 'month', P1Y: 'year', P1W: 'week', P3M: '3 months', P6M: '6 months' }

export function trialDays(pkg: PurchasesPackage): number | null {
  const free = pkg.product.defaultOption?.freePhase ?? null
  if (free?.billingPeriod?.iso8601) {
    const m = free.billingPeriod.iso8601.match(/P(\d+)([DW])/)
    if (m) return Number(m[1]) * (m[2] === 'W' ? 7 : 1)
  }
  if (pkg.product.introPrice && pkg.product.introPrice.price === 0) return pkg.product.introPrice.periodNumberOfUnits * (pkg.product.introPrice.periodUnit === 'WEEK' ? 7 : 1)
  return null
}

function Paywall({ feature }: { feature?: ProFeature }) {
  const pro = usePro()
  const [packages, setPackages] = useState<PurchasesPackage[]>()
  const [chosen, setChosen] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string>()
  const canBuy = purchasesAvailable() && pro.signedIn
  useEffect(() => track('paywall_view', { source: 'sheet', feature: feature ?? 'none' }), [feature])

  useEffect(() => {
    if (!canBuy) return setPackages([])
    getPackages().then(
      (p) => {
        // Annual first: it's the better deal and carries the trial.
        const sorted = [...p].sort((a, b) => (b.packageType === 'ANNUAL' ? 1 : 0) - (a.packageType === 'ANNUAL' ? 1 : 0))
        setPackages(sorted)
        setChosen(sorted[0]?.identifier)
      },
      () => {
        setPackages([])
        setMsg("Couldn't reach Google Play. Check your connection and try again.")
      },
    )
  }, [canBuy])

  // Bought or restored: close and carry on with what they were doing.
  useEffect(() => {
    if (pro.pro) closePrompt(true)
  }, [pro.pro])

  const pkg = packages?.find((p) => p.identifier === chosen)
  const trial = pkg ? trialDays(pkg) : null

  async function run(fn: () => Promise<boolean>, failMsg: string) {
    setBusy(true)
    setMsg(undefined)
    try {
      const ok = await fn()
      if (ok) closePrompt(true)
      else setMsg(failMsg)
    } catch (e) {
      setMsg((e as Error).message || 'Something went wrong. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  const match = (f: (typeof FEATURES)[number]) => f.id === feature || !!f.also?.includes(feature!)
  const ordered = feature ? [...FEATURES.filter(match), ...FEATURES.filter((f) => !match(f))] : FEATURES

  return (
    <Sheet
      title={PRO_NAME}
      onClose={() => closePrompt(false)}
      footer={
        canBuy ? (
          <div className="col gap-8">
            <button className="btn btn-accent btn-block" style={{ height: 50 }} disabled={busy || !pkg} onClick={() => pkg && void run(() => buy(pkg), '')}>
              {busy ? <span className="spinner" /> : trial ? `Start ${trial}-day free trial` : 'Subscribe'}
            </button>
            <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void run(restore, 'No active subscription found for this Google account.')}>
              Restore purchases
            </button>
          </div>
        ) : undefined
      }
    >
      <div className="col gap-16">
        <div className="small muted">{PRO_NAME} is how you hit your protein on plants, every day:</div>
        <div className="col gap-12">
          {ordered.map((f) => (
            <div className="row gap-12" key={f.id} style={{ alignItems: 'flex-start' }}>
              <span className="pro-feature-icon">
                <f.icon size={17} />
              </span>
              <div>
                <div style={{ fontWeight: 600 }}>{f.title}</div>
                <div className="small muted">{f.sub}</div>
              </div>
            </div>
          ))}
        </div>

        {!pro.signedIn ? (
          <div className="card flat small">
            Sign in first (Settings), so Pro follows you to every device.
            <div className="mt-8">
              <button
                className="btn btn-soft btn-sm"
                onClick={() => {
                  closePrompt(false)
                  window.location.hash = 'settings'
                }}
              >
                Go to Settings
              </button>
            </div>
          </div>
        ) : !isNativeApp() ? (
          <div className="card flat small">Get {PRO_NAME} in the {APP_NAME} Android app. It's tied to your account, so it works here too once you subscribe.</div>
        ) : !purchasesAvailable() ? (
          <div className="card flat small">Purchases aren't set up in this build yet.</div>
        ) : packages === undefined ? (
          <div className="col gap-8">
            <div className="skeleton" style={{ height: 64 }} />
            <div className="skeleton" style={{ height: 64 }} />
          </div>
        ) : (
          <div className="col gap-8">
            {packages.map((p) => {
              const days = trialDays(p)
              const per = PERIOD[p.product.subscriptionPeriod ?? ''] ?? ''
              return (
                <button key={p.identifier} className="plan" aria-pressed={chosen === p.identifier} onClick={() => setChosen(p.identifier)}>
                  <div className="grow" style={{ textAlign: 'left' }}>
                    <div style={{ fontWeight: 600 }}>
                      {p.packageType === 'ANNUAL' ? 'Yearly' : p.packageType === 'MONTHLY' ? 'Monthly' : p.product.title}
                      {days ? <span className="pro-tag">{days}-day free trial</span> : null}
                    </div>
                    <div className="small muted num">
                      {p.product.priceString}
                      {per && ` / ${per}`}
                      {p.packageType === 'ANNUAL' && p.product.pricePerMonthString ? ` · ${p.product.pricePerMonthString} a month` : ''}
                    </div>
                  </div>
                  <span className="plan-check">{chosen === p.identifier && <Check size={16} />}</span>
                </button>
              )
            })}
            {packages.length === 0 && !msg && <div className="small muted">No plans are available right now.</div>}
          </div>
        )}

        {msg && <div className="small" style={{ color: 'var(--danger)' }}>{msg}</div>}

        {canBuy && (
          <div className="tiny faint">
            {trial ? `After the ${trial}-day free trial, ` : ''}
            {pkg ? `${pkg.product.priceString} is charged to your Google Play account ${trial ? '' : 'now and '}every ${PERIOD[pkg.product.subscriptionPeriod ?? ''] ?? 'period'}. ` : ''}
            The subscription renews automatically unless you cancel at least 24 hours before the period ends. Cancel any time in Google Play → Subscriptions. AI results are estimates, not medical advice.{' '}
            <a href={PRIVACY_URL} target="_blank" rel="noreferrer">Privacy</a> · <a href={TERMS_URL} target="_blank" rel="noreferrer">Terms</a>
          </div>
        )}
      </div>
    </Sheet>
  )
}

function AIConsent() {
  return (
    <Sheet
      title="Before you use AI"
      onClose={() => closePrompt(false)}
      footer={
        <div className="col gap-8">
          <button className="btn btn-accent btn-block" style={{ height: 50 }} onClick={() => closePrompt(true)}>
            I agree
          </button>
          <button className="btn btn-ghost btn-sm" onClick={() => closePrompt(false)}>
            Not now
          </button>
        </div>
      }
    >
      <div className="col gap-16">
        <div className="row gap-12" style={{ alignItems: 'flex-start' }}>
          <span className="pro-feature-icon">
            <ShieldCheck size={17} />
          </span>
          <div className="small">
            {APP_NAME}'s AI features are powered by <b>Claude, made by Anthropic</b>. When you use one, we send Anthropic only what that feature needs:
          </div>
        </div>
        <ul className="small muted consent-list">
          <li>the photo you take of a meal, nutrition label or recipe</li>
          <li>the recipe link or text you import</li>
          <li>for macro ideas and the coach: today's totals and log, your targets, foods you log often and your food preferences, plus your questions to the coach</li>
        </ul>
        <div className="small muted">
          Your email and account details are never sent. Anthropic processes the request to give you an answer and doesn't use it to train its models. Nothing is sent until you tap a feature, and you can turn this off in Settings any time.
        </div>
        <div className="small">
          <a href={PRIVACY_URL} target="_blank" rel="noreferrer">Privacy policy</a>
        </div>
      </div>
    </Sheet>
  )
}
