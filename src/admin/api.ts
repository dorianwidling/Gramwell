import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { SUPABASE_ANON_KEY, SUPABASE_URL } from '../lib/config'
import { demoFeedback, demoLink, demoPerson, demoReport } from './demo'

// Same project and same saved session as the app, so being signed in on gramwell.app signs you in here too.
export const sb: SupabaseClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } })

export const DEMO = new URLSearchParams(window.location.search).has('demo')
export const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'

export interface Kpis {
  clicks: number
  uniqueClicks: number
  visitors: number
  activeUsers: number
  onboardingStarted: number
  signups: number
  paywallViews: number
  trials: number
  newPaid: number
  renewals: number
  revenue: number
  refunds: number
  proceeds: number
  trialsEnded: number
  trialsConverted: number
  trialsPending: number
  trialCancels: number
  paidCancels: number
  churned: number
  billingIssues: number
  surveys: number
  mrr: number
  subscribers: number
  activeTrials: number
  yearlySubs: number
  monthlySubs: number
  subscribersAtStart: number
  mrrAtStart: number
}
export interface KN {
  k: string
  n: number
}
export interface AnswerRow extends KN {
  trials: number
  paid: number
}
export interface SeriesRow {
  d: string
  clicks: number
  uniqueClicks: number
  visitors: number
  signups: number
  trials: number
  paid: number
  revenue: number
  churned: number
  mrr: number
  subscribers: number
}
export interface LinkRow {
  slug: string
  label: string | null
  channel: string
  campaign: string | null
  destination: string
  archived: boolean
  created_at: string
  clicks: number
  uniqueClicks: number
  allTimeClicks: number
  visitors: number
  signups: number
  trials: number
  paid: number
  revenue: number
  mrr: number
}
export interface SurveyRow {
  at: string
  reason: string
  details: string | null
  comeback: string | null
  source: string | null
  cancelled: boolean
  link: string | null
  plan: string | null
  days: number | null
}
export interface RecentRow {
  created_at: string
  email: string | null
  first_name: string | null
  link: string | null
  platform: string | null
  goal: string | null
  diet: string | null
  status: string
  plan: string | null
  marketing_consent: boolean
  /** one of our own accounts, left out of every number */
  internal?: boolean
}
export interface DeviceRow {
  /** 'ios', 'android', 'desktop', 'other', or 'android-app' for the installed app */
  k: string
  inApp: string | null
  opened: number
  started: number
  plan: number
  signups: number
  paywall: number
  tapped: number
}
export interface SourceRow {
  /** 'link' (a short link), 'answer' (the quiz's "Who sent you?"), 'utm' (campaign tags) or 'unknown' */
  kind: 'link' | 'answer' | 'utm' | 'unknown'
  k: string
  signups: number
  trials: number
  paid: number
  revenue: number
  proceeds: number
  /** quiz answers given in the window, including people who didn't sign up */
  answered?: number | null
}
export interface Sources {
  rows: SourceRow[]
  creators: Omit<SourceRow, 'kind' | 'answered'>[]
  other: KN[]
  answered: KN[]
}
export interface AiFeatureRow {
  k: string
  requests: number
  users: number
  cost: number
  perRequest: number
  inTokens: number
  outTokens: number
  perUserDay: number
}
export interface AiCosts {
  days: number
  months: number
  cost: number
  requests: number
  users: number
  paidCost: number
  paidUsers: number
  trialCost: number
  trialUsers: number
  otherCost: number
  avgSubscribers: number
  avgTrials: number
  userMonth: { p50: number; p90: number; max: number }
  features: AiFeatureRow[]
  models: (KN & { cost: number })[]
  series: { d: string; cost: number; coach: number }[]
}
export interface Report {
  bucket: 'day' | 'week'
  kpis: Kpis
  previous: Kpis
  funnel: { id: string; label: string; n: number }[]
  steps: { step: string; n: number }[]
  paywall: Record<'views' | 'chooseYearly' | 'chooseMonthly' | 'purchaseStart' | 'purchaseDone' | 'purchaseCancelled' | 'purchaseFailed' | 'toPlay' | 'startedYearly' | 'startedMonthly', number>
  series: SeriesRow[]
  links: LinkRow[]
  direct: { visitors: number; signups: number }
  clickDevices: KN[]
  clickApps: KN[]
  clickCountries: KN[]
  platforms: KN[]
  utm: KN[]
  answers: Record<'goal' | 'diet' | 'activity' | 'struggles' | 'wins', AnswerRow[]>
  cohorts: { week: string; signups: number; trials: number; paid: number; active: number }[]
  reasons: (KN & { saved: number; yearly: number; monthly: number })[]
  storeReasons: KN[]
  cancelTiming: KN[]
  surveyList: SurveyRow[]
  recent: RecentRow[]
  /** Missing until the Dec 26 migration is applied. Only has visits from after it. */
  devices?: DeviceRow[]
  ignored?: { clicks: number; accounts: number }
  /** null until the source and AI-cost migration is applied */
  sources: Sources | null
  ai: AiCosts | null
  /** New (untriaged) bug reports and feature requests. null until the feedback migration is applied. */
  feedbackNew?: number | null
}
export interface LinkDetail {
  link: Omit<LinkRow, 'clicks' | 'uniqueClicks' | 'allTimeClicks' | 'visitors' | 'signups' | 'trials' | 'paid' | 'revenue' | 'mrr'>
  series: { d: string; clicks: number; uniqueClicks: number }[]
  hours: { k: number; n: number }[]
  devices: KN[]
  apps: KN[]
  countries: KN[]
  referrers: KN[]
}
export interface Person {
  profile: {
    email: string
    firstName: string | null
    createdAt: string
    platform: string | null
    link: string | null
    utm: string
    goal: string | null
    diet: string | null
    struggles: string[] | null
    wins: string[] | null
    marketingConsent: boolean
    status: string
    internal?: boolean
  }
  subscription: { status: string; product_id: string | null; period_months: number | null; price_usd: number | null; trial_started_at: string | null; first_paid_at: string | null; cancelled_at: string | null; expires_at: string | null } | null
  billing: { at: string; type: string; product: string | null; period: string | null; price: number | null; reason: string | null; environment: string | null }[]
  surveys: { at: string; reason: string; details: string | null; comeback: string | null; cancelled: boolean }[]
  events: { at: string; name: string; props: Record<string, unknown>; platform: string | null }[]
}

export type FeedbackStatus = 'new' | 'in_progress' | 'done'
export interface FeedbackRow {
  id: number
  at: string
  user_id: string | null
  email: string | null
  kind: 'bug' | 'feature'
  message: string
  screenshot_url: string | null
  app_version: string | null
  platform: string | null
  os: string | null
  device: string | null
  source: string | null
  screen: string | null
  viewport: string | null
  locale: string | null
  plan_status: string | null
  status: FeedbackStatus
  note: string | null
  updated_at: string
  emailed_at: string | null
  email_error: string | null
}
export interface FeedbackList {
  rows: FeedbackRow[]
  counts: Record<FeedbackStatus, number>
}

export interface Filters {
  from: Date
  to: Date
  link: string
  platform: string
  sandbox: boolean
}

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await sb.functions.invoke('admin', { body })
  if (error) {
    // The function's own message ("isn't an admin", ...) is more useful than "non-2xx status".
    const ctx = (error as { context?: Response }).context
    const msg = ctx ? await ctx.json().then((j: { error?: string }) => j.error, () => null) : null
    throw new Error(msg || error.message)
  }
  return data as T
}

const range = (f: Pick<Filters, 'from' | 'to'>) => ({ from: f.from.toISOString(), to: f.to.toISOString(), tz: TZ })

export const api = {
  whoami: () => (DEMO ? Promise.resolve({ email: 'demo' }) : call<{ email: string }>({ action: 'whoami' })),
  report: (f: Filters) => (DEMO ? Promise.resolve(demoReport(f)) : call<Report>({ action: 'report', ...range(f), link: f.link || null, platform: f.platform || null, sandbox: f.sandbox })),
  link: (slug: string, f: Filters) => (DEMO ? Promise.resolve(demoLink(slug, f)) : call<LinkDetail>({ action: 'link', slug, ...range(f) })),
  person: (email: string) => (DEMO ? Promise.resolve(demoPerson(email)) : call<Person | null>({ action: 'person', email })),
  markInternal: (email: string, internal: boolean) => (DEMO ? Promise.resolve({ ok: true as const }) : call<{ ok: true }>({ action: 'mark-internal', email, internal })),
  saveLink: (l: { slug: string; destination: string; label?: string; channel?: string; campaign?: string; archived?: boolean; create?: boolean }) =>
    DEMO ? Promise.resolve({ ok: true, slug: l.slug }) : call<{ ok: true; slug: string }>({ action: 'save-link', ...l }),
  feedback: (q: { status?: FeedbackStatus | ''; kind?: 'bug' | 'feature' | '' }) =>
    DEMO ? Promise.resolve(demoFeedback(q)) : call<FeedbackList>({ action: 'feedback', status: q.status || null, kind: q.kind || null }),
  updateFeedback: (id: number, patch: { status?: FeedbackStatus; note?: string }) =>
    DEMO ? Promise.resolve({ ok: true }) : call<{ ok: true }>({ action: 'feedback-update', id, ...patch }),
  deleteFeedback: (id: number) => (DEMO ? Promise.resolve({ ok: true }) : call<{ ok: true }>({ action: 'feedback-delete', id })),
}

export const SHORT_BASE = 'https://gramwell.app/go/'
