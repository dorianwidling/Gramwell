// Made-up numbers for previewing the dashboard (gramwell.app/admin?demo) before real data exists.
// Every screen shows a "Sample data" banner while this is on.
import type { AiCosts, FeedbackList, FeedbackRow, FeedbackStatus, Filters, LinkDetail, Person, Report, SeriesRow, Sources } from './api'
import { CANCEL_REASONS } from '../lib/cancelReasons'

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296
    return seed / 4294967296
  }
}
const day = (d: Date) => d.toISOString().slice(0, 10)

const LINKS = [
  { slug: 'bio', label: 'Instagram bio link', channel: 'ig-bio', w: 0.42 },
  { slug: 'story', label: 'Stories (weekly)', channel: 'ig-story', w: 0.26 },
  { slug: 'reel-tofu', label: 'Crispy tofu reel', channel: 'ig-reel', w: 0.14 },
  { slug: 'dm-protein', label: 'Comment "PROTEIN" DM', channel: 'ig-dm', w: 0.12 },
  { slug: 'play', label: 'Straight to Google Play', channel: 'other', w: 0.06 },
]

function series(f: Filters, r: () => number, scale: number): SeriesRow[] {
  const days = Math.max(1, Math.ceil((f.to.getTime() - f.from.getTime()) / 864e5))
  const week = days > 120
  const out: SeriesRow[] = []
  let mrr = 1450 * scale
  let subs = 260 * scale
  for (let t = f.from.getTime(); t < f.to.getTime(); t += (week ? 7 : 1) * 864e5) {
    const mult = week ? 7 : 1
    const d = new Date(t)
    const spike = d.getUTCDay() === 2 || d.getUTCDay() === 5 ? 2.1 : 1 // post days
    const clicks = Math.round((380 + r() * 260) * spike * mult * scale)
    const visitors = Math.round(clicks * (0.62 + r() * 0.08))
    const signups = Math.round(visitors * (0.2 + r() * 0.05))
    const trials = Math.round(signups * (0.31 + r() * 0.08))
    const paid = Math.round(trials * (0.38 + r() * 0.1) * 0.8)
    const churned = Math.round(subs * 0.0011 * mult * (0.5 + r()))
    subs += paid - churned
    mrr += paid * 5.6 - churned * 5.4
    out.push({
      d: day(d),
      clicks,
      uniqueClicks: Math.round(clicks * 0.81),
      visitors,
      signups,
      trials,
      paid,
      revenue: Math.round((paid * 0.62 * 49.99 + paid * 0.38 * 7.99 + subs * 0.016 * mult * 7.99) * 100) / 100,
      churned,
      mrr: Math.round(mrr * 100) / 100,
      subscribers: Math.round(subs),
    })
  }
  return out
}

export function demoReport(f: Filters): Report {
  const r = rng(f.from.getUTCDate() * 31 + (f.link ? f.link.length * 7 : 0) + (f.platform ? 3 : 0))
  const scale = f.link ? (LINKS.find((l) => l.slug === f.link)?.w ?? 0.05) : f.platform === 'android' ? 0.55 : f.platform === 'web' ? 0.45 : 1
  const s = series(f, r, scale)
  const sum = (k: keyof SeriesRow) => s.reduce((a, x) => a + (x[k] as number), 0)
  const last = s[s.length - 1]
  const kp = (m: number) => {
    const clicks = Math.round(sum('clicks') * m)
    const visitors = Math.round(sum('visitors') * m)
    const signups = Math.round(sum('signups') * m)
    const trials = Math.round(sum('trials') * m)
    const newPaid = Math.round(sum('paid') * m)
    const revenue = Math.round(sum('revenue') * m * 100) / 100
    const subs = Math.round(last.subscribers * (m === 1 ? 1 : 0.88))
    return {
      clicks,
      uniqueClicks: Math.round(clicks * 0.81),
      visitors,
      activeUsers: Math.round(subs * 0.7 + visitors * 0.3),
      onboardingStarted: Math.round(visitors * 0.74),
      signups,
      paywallViews: Math.round(signups * 0.97),
      trials,
      newPaid,
      renewals: Math.round(subs * 0.05),
      revenue,
      refunds: Math.round(revenue * 0.012 * 100) / 100,
      proceeds: Math.round(revenue * 0.85 * 0.988 * 100) / 100,
      trialsEnded: Math.round(trials * 0.8),
      trialsConverted: Math.round(newPaid * 0.8),
      trialsPending: Math.round(trials * 0.2),
      trialCancels: Math.round(trials * 0.44),
      paidCancels: Math.round(subs * 0.045),
      churned: Math.round(sum('churned') * m),
      billingIssues: Math.round(subs * 0.008),
      surveys: Math.round(trials * 0.44 * 0.35),
      mrr: m === 1 ? last.mrr : Math.round(last.mrr * 0.88),
      subscribers: subs,
      activeTrials: Math.round(trials * 0.2),
      yearlySubs: Math.round(subs * 0.64),
      monthlySubs: Math.round(subs * 0.36),
      subscribersAtStart: Math.round(s[0].subscribers),
      mrrAtStart: s[0].mrr,
    }
  }
  const k = kp(1)
  const steps = ['welcome', 'diet', 'struggles', 'wins', 'body', 'activity', 'source', 'building', 'plan', 'account']
  let n = k.visitors
  const drop = [1, 0.7, 0.96, 0.97, 0.86, 0.97, 0.99, 0.99, 0.98, 0.9]
  const reasonsW = [0.27, 0.19, 0.08, 0.13, 0.07, 0.09, 0.04, 0.05, 0.02, 0.04, 0.02]
  const surveysN = Math.max(12, k.surveys)
  const details = [
    'Wish it had more Indian dishes',
    'Honestly just forgot to use it after the first week',
    'Hit 120 g every day now, I know what to eat',
    'Barcode scanner missed a few Canadian brands',
    'Too much for me right now, maybe later',
    'Logging takes me a while at dinner',
    'Would love an Apple Watch app',
    null,
    null,
  ]
  return {
    bucket: s.length && f.to.getTime() - f.from.getTime() > 120 * 864e5 ? 'week' : 'day',
    kpis: k,
    previous: kp(0.86),
    funnel: [
      { id: 'click', label: 'Link clicks', n: k.uniqueClicks },
      { id: 'visit', label: 'Opened Gramwell', n: k.visitors },
      { id: 'start', label: 'Answered the first question', n: k.onboardingStarted },
      { id: 'plan', label: 'Saw their plan', n: Math.round(k.onboardingStarted * 0.71) },
      { id: 'signup', label: 'Created an account', n: k.signups },
      { id: 'paywall', label: 'Saw the paywall', n: k.paywallViews },
      { id: 'trial', label: 'Started a trial', n: k.trials },
      { id: 'paid', label: 'Became paying', n: k.newPaid },
    ],
    steps: steps.map((step, i) => ((n = Math.round(n * drop[i])), { step, n })),
    paywall: {
      views: k.paywallViews,
      chooseYearly: Math.round(k.paywallViews * 0.03),
      chooseMonthly: Math.round(k.paywallViews * 0.11),
      purchaseStart: Math.round(k.trials * 1.35),
      purchaseDone: k.trials,
      purchaseCancelled: Math.round(k.trials * 0.3),
      purchaseFailed: Math.round(k.trials * 0.04),
      toPlay: Math.round(k.paywallViews * 0.18),
      startedYearly: Math.round(k.trials * 0.66),
      startedMonthly: Math.round(k.trials * 0.34),
    },
    series: s,
    links: LINKS.map((l, i) => {
      const c = Math.round(sum('clicks') * l.w)
      const tr = Math.round(k.trials * l.w * (i === 3 ? 1.4 : 1))
      const pd = Math.round(k.newPaid * l.w * (i === 3 ? 1.5 : 1))
      return {
        slug: l.slug,
        label: l.label,
        channel: l.channel,
        campaign: i === 2 ? 'tofu-week' : null,
        destination: l.slug === 'play' ? 'https://play.google.com/store/apps/details?id=app.gramwell' : 'https://gramwell.app/',
        archived: false,
        created_at: new Date(Date.now() - (40 - i * 6) * 864e5).toISOString(),
        clicks: c,
        uniqueClicks: Math.round(c * 0.8),
        allTimeClicks: Math.round(c * 2.6),
        visitors: Math.round(c * 0.64),
        signups: Math.round(k.signups * l.w),
        trials: tr,
        paid: pd,
        revenue: Math.round(pd * 38.5 * 100) / 100,
        mrr: Math.round(k.mrr * l.w * 100) / 100,
      }
    }),
    devices: (
      [
        ['ios', 'instagram', 0.42],
        ['android', 'instagram', 0.12],
        ['ios', null, 0.09],
        ['desktop', null, 0.05],
        ['android-app', null, 0.32],
      ] as [string, string | null, number][]
    ).map(([d, inApp, w]) => {
      const opened = Math.round(k.visitors * w)
      const started = Math.round(opened * 0.7)
      const signups = Math.round(started * 0.5)
      return { k: d, inApp, opened, started, plan: Math.round(started * 0.71), signups, paywall: signups, tapped: Math.round(signups * (d === 'android-app' ? 0.45 : 0.18)) }
    }),
    ignored: { clicks: Math.round(k.clicks * 0.3), accounts: 4 },
    direct: { visitors: Math.round(k.visitors * 0.09), signups: Math.round(k.signups * 0.07) },
    clickDevices: [
      { k: 'ios', n: Math.round(k.clicks * 0.55) },
      { k: 'android', n: Math.round(k.clicks * 0.41) },
      { k: 'desktop', n: Math.round(k.clicks * 0.04) },
    ],
    clickApps: [
      { k: 'instagram', n: Math.round(k.clicks * 0.88) },
      { k: 'browser', n: Math.round(k.clicks * 0.09) },
      { k: 'threads', n: Math.round(k.clicks * 0.03) },
    ],
    clickCountries: [
      ['US', 0.46],
      ['CA', 0.14],
      ['GB', 0.11],
      ['AU', 0.07],
      ['DE', 0.05],
      ['IN', 0.04],
      ['NL', 0.03],
    ].map(([c, w]) => ({ k: c as string, n: Math.round(k.clicks * (w as number)) })),
    platforms: [
      { k: 'web', n: Math.round(k.visitors * 0.62) },
      { k: 'android', n: Math.round(k.visitors * 0.38) },
    ],
    utm: [{ k: 'google-play / organic', n: Math.round(k.visitors * 0.05) }],
    answers: {
      goal: [
        ['muscle', 0.38, 0.36, 0.45],
        ['lose', 0.31, 0.3, 0.37],
        ['health', 0.21, 0.24, 0.31],
        ['sport', 0.1, 0.34, 0.47],
      ].map(([g, w, t, p]) => ({ k: g as string, n: Math.round(k.signups * (w as number)), trials: Math.round(k.signups * (w as number) * (t as number)), paid: Math.round(k.signups * (w as number) * (t as number) * (p as number)) })),
      diet: [
        ['Vegan', 0.71, 0.34, 0.44],
        ['Vegetarian', 0.17, 0.27, 0.36],
        ['Mostly plants', 0.12, 0.22, 0.3],
      ].map(([g, w, t, p]) => ({ k: g as string, n: Math.round(k.signups * (w as number)), trials: Math.round(k.signups * (w as number) * (t as number)), paid: Math.round(k.signups * (w as number) * (t as number) * (p as number)) })),
      activity: [
        ['active', 0.39, 0.37, 0.45],
        ['light', 0.33, 0.3, 0.4],
        ['athlete', 0.16, 0.38, 0.5],
        ['desk', 0.12, 0.2, 0.3],
      ].map(([g, w, t, p]) => ({ k: g as string, n: Math.round(k.signups * (w as number)), trials: Math.round(k.signups * (w as number) * (t as number)), paid: Math.round(k.signups * (w as number) * (t as number) * (p as number)) })),
      struggles: [
        ['I never know if I ate enough protein', 0.64, 0.36],
        ["I don't know which plant foods are high in protein", 0.41, 0.33],
        ['High-protein meals blow my calories', 0.37, 0.39],
        ['I eat the same few things and get bored', 0.33, 0.29],
        ["I worry I'm missing complete protein", 0.28, 0.35],
        ['Tracking feels like a chore', 0.22, 0.21],
      ].map(([g, w, t]) => ({ k: g as string, n: Math.round(k.signups * (w as number)), trials: Math.round(k.signups * (w as number) * (t as number)), paid: Math.round(k.signups * (w as number) * (t as number) * 0.42) })),
      wins: [
        ['Visible muscle', 0.44],
        ['More energy through the day', 0.41],
        ['Proof that plants are enough', 0.33],
        ['Feeling full, fewer cravings', 0.29],
        ['Faster recovery after training', 0.24],
        ['Stop worrying about deficiencies', 0.21],
      ].map(([g, w]) => ({ k: g as string, n: Math.round(k.signups * (w as number)), trials: Math.round(k.signups * (w as number) * 0.32), paid: Math.round(k.signups * (w as number) * 0.13) })),
    },
    cohorts: Array.from({ length: Math.min(12, Math.ceil(s.length / (s.length > 120 ? 1 : 7))) }, (_, i) => {
      const su = Math.round((k.signups / Math.max(1, Math.ceil(s.length / 7))) * (0.85 + r() * 0.3))
      const t = Math.round(su * 0.33)
      const p = i > 1 ? Math.round(t * 0.42) : Math.round(t * 0.42 * (i === 0 ? 0.2 : 0.7))
      return { week: day(new Date(f.from.getTime() + i * 7 * 864e5)), signups: su, trials: t, paid: p, active: Math.round(p * (0.97 - (11 - i) * 0.01)) }
    }),
    reasons: CANCEL_REASONS.map((c, i) => {
      const nn = Math.round(surveysN * reasonsW[i])
      return { k: c.id, n: nn, saved: Math.round(nn * (c.id === 'too-expensive' ? 0.14 : 0.04)), yearly: Math.round(nn * 0.35), monthly: nn - Math.round(nn * 0.35) }
    }).sort((a, b) => b.n - a.n),
    storeReasons: [
      { k: 'UNSUBSCRIBE', n: k.trialCancels + k.paidCancels },
      { k: 'BILLING_ERROR', n: k.billingIssues },
      { k: 'CUSTOMER_SUPPORT', n: Math.max(1, Math.round(k.paidCancels * 0.06)) },
    ],
    cancelTiming: [
      { k: 'During the trial', n: k.trialCancels },
      { k: 'First month paid', n: Math.round(k.paidCancels * 0.42) },
      { k: 'Months 2 to 3', n: Math.round(k.paidCancels * 0.31) },
      { k: 'Months 4 to 12', n: Math.round(k.paidCancels * 0.22) },
      { k: 'After a year', n: Math.round(k.paidCancels * 0.05) },
    ],
    surveyList: Array.from({ length: Math.min(40, surveysN) }, (_, i) => {
      const reason = CANCEL_REASONS[Math.floor(r() * 7)].id
      return {
        at: new Date(f.to.getTime() - i * 0.7 * 864e5 - r() * 4e7).toISOString(),
        reason,
        details: details[Math.floor(r() * details.length)],
        comeback: r() < 0.3 ? (reason === 'too-expensive' ? 'A cheaper monthly price' : 'More recipes I can batch cook') : null,
        source: r() < 0.5 ? 'manage' : 'cancelled',
        cancelled: r() > 0.07,
        link: LINKS[Math.floor(r() * 4)].slug,
        plan: r() < 0.65 ? 'Monthly' : 'Yearly',
        days: Math.round(r() * 120),
      }
    }),
    recent: Array.from({ length: 30 }, (_, i) => {
      const names = ['Maya', 'Jordan', 'Priya', 'Lucas', 'Aisha', 'Noah', 'Chloé', 'Sam', 'Elena', 'Kofi']
      const st = ['trial', 'subscriber', 'signed-up', 'subscriber', 'trial', 'cancelled', 'signed-up'][Math.floor(r() * 7)]
      return {
        created_at: new Date(f.to.getTime() - i * 3.1e6 - r() * 3e6).toISOString(),
        email: `${names[i % 10].toLowerCase()}${i}@example.com`,
        first_name: names[i % 10],
        link: r() < 0.9 ? LINKS[Math.floor(r() * 4)].slug : null,
        platform: r() < 0.6 ? 'web' : 'android',
        goal: ['muscle', 'lose', 'health', 'sport'][Math.floor(r() * 4)],
        diet: ['Vegan', 'Vegetarian', 'Mostly plants'][Math.floor(r() * 3)],
        status: st,
        plan: st === 'signed-up' ? null : r() < 0.65 ? 'Yearly' : 'Monthly',
        marketing_consent: r() < 0.58,
      }
    }),
    sources: demoSources(k.signups, r),
    ai: demoAi(f, s, r),
    feedbackNew: 3,
  }
}

function demoSources(signups: number, r: () => number): Sources {
  const row = (kind: 'link' | 'answer' | 'utm' | 'unknown', key: string, w: number, conv: number) => {
    const n = Math.round(signups * w)
    const trials = Math.round(n * (0.3 + r() * 0.1) * conv)
    const paid = Math.round(trials * (0.4 + r() * 0.1))
    const revenue = Math.round(paid * (0.62 * 49.99 + 0.38 * 7.99) * 100) / 100
    return { kind, k: key, signups: n, trials, paid, revenue, proceeds: Math.round(revenue * 85) / 100, answered: kind === 'answer' ? Math.round(n * 1.35) : null }
  }
  const creator = (k: string, w: number, conv: number) => {
    const { kind: _kind, answered: _a, ...x } = row('answer', k, w, conv)
    return { ...x, k }
  }
  return {
    rows: [
      row('link', 'bio', 0.31, 1),
      row('link', 'story', 0.19, 0.95),
      row('answer', 'play-search', 0.12, 1.2),
      row('answer', 'creator', 0.09, 1.35),
      row('link', 'reel-tofu', 0.08, 0.9),
      row('answer', 'instagram', 0.07, 0.85),
      row('link', 'dm-protein', 0.06, 1.1),
      row('answer', 'friend', 0.04, 1.4),
      row('answer', 'tiktok-youtube', 0.02, 0.8),
      row('unknown', 'unknown', 0.015, 0.7),
      row('answer', 'other', 0.01, 0.9),
    ].sort((a, b) => b.signups - a.signups),
    creators: [creator('@plantpoweredjen', 0.035, 1.5), creator('vegan gains', 0.022, 1.3), creator('@tofu.tom', 0.014, 1.2), creator('(no name given)', 0.019, 1)],
    other: [
      { k: 'a podcast', n: 3 },
      { k: 'reddit', n: 2 },
    ],
    answered: [],
  }
}

function demoAi(f: Filters, s: SeriesRow[], r: () => number): AiCosts {
  const days = Math.max(1, (Math.min(f.to.getTime(), Date.now()) - f.from.getTime()) / 864e5)
  const subs = s.length ? s.reduce((a, x) => a + x.subscribers, 0) / s.length : 260
  const series = s.map((x) => {
    const coach = Math.round(x.subscribers * (0.034 + r() * 0.012) * 10000) / 10000
    return { d: x.d, coach, cost: Math.round((coach * 1.45 + r() * 0.4) * 10000) / 10000 }
  })
  const cost = series.reduce((a, x) => a + x.cost, 0)
  const coachCost = series.reduce((a, x) => a + x.coach, 0)
  const feature = (k: string, c: number, perRequest: number, inTokens: number, outTokens: number, people: number, perUserDay: number) => ({
    k,
    cost: Math.round(c * 100) / 100,
    requests: Math.round(c / perRequest),
    users: Math.round(people),
    perRequest,
    inTokens,
    outTokens,
    perUserDay,
  })
  const rest = cost - coachCost
  return {
    days: Math.round(days * 10) / 10,
    months: days / 30.44,
    cost: Math.round(cost * 100) / 100,
    requests: Math.round(coachCost / 0.0094 + rest / 0.012),
    users: Math.round(subs * 0.78),
    paidCost: Math.round(cost * 0.82 * 100) / 100,
    paidUsers: Math.round(subs * 0.7),
    trialCost: Math.round(cost * 0.16 * 100) / 100,
    trialUsers: Math.round(subs * 0.24),
    otherCost: Math.round(cost * 0.02 * 100) / 100,
    avgSubscribers: Math.round(subs),
    avgTrials: Math.round(subs * 0.13),
    userMonth: { p50: 0.58, p90: 2.35, max: 6.1 },
    features: [
      feature('coach', coachCost, 0.0094, 2350, 310, subs * 0.61, 2.4),
      feature('meal', rest * 0.46, 0.0215, 2900, 560, subs * 0.38, 1.7),
      feature('label', rest * 0.21, 0.0081, 1650, 180, subs * 0.27, 1.3),
      feature('suggest', rest * 0.19, 0.0073, 1200, 240, subs * 0.33, 1.1),
      feature('recipe', rest * 0.14, 0.031, 3800, 1100, subs * 0.12, 1.2),
    ],
    models: [{ k: 'claude-opus-5-5', n: Math.round(coachCost / 0.0094 + rest / 0.012), cost: Math.round(cost * 100) / 100 }],
    series,
  }
}

export function demoLink(slug: string, f: Filters): LinkDetail {
  const r = rng(slug.length * 97)
  const l = LINKS.find((x) => x.slug === slug) ?? LINKS[0]
  const s = []
  for (let t = f.from.getTime(); t < f.to.getTime(); t += 864e5) {
    const d = new Date(t)
    const c = Math.round((380 + r() * 260) * l.w * (d.getUTCDay() === 2 || d.getUTCDay() === 5 ? 2.1 : 1))
    s.push({ d: day(d), clicks: c, uniqueClicks: Math.round(c * 0.8) })
  }
  const total = s.reduce((a, x) => a + x.clicks, 0)
  return {
    link: { slug: l.slug, label: l.label, channel: l.channel, campaign: null, destination: 'https://gramwell.app/', archived: false, created_at: new Date(Date.now() - 30 * 864e5).toISOString() },
    series: s,
    hours: Array.from({ length: 24 }, (_, h) => ({ k: h, n: Math.round(total * (0.01 + Math.max(0, Math.sin(((h - 6) / 24) * Math.PI * 2)) * 0.055 + (h >= 18 && h <= 21 ? 0.03 : 0))) })),
    devices: [
      { k: 'ios', n: Math.round(total * 0.55) },
      { k: 'android', n: Math.round(total * 0.41) },
      { k: 'desktop', n: Math.round(total * 0.04) },
    ],
    apps: [
      { k: 'instagram', n: Math.round(total * 0.9) },
      { k: 'browser', n: Math.round(total * 0.1) },
    ],
    countries: [
      { k: 'US', n: Math.round(total * 0.46) },
      { k: 'CA', n: Math.round(total * 0.14) },
      { k: 'GB', n: Math.round(total * 0.11) },
      { k: 'AU', n: Math.round(total * 0.07) },
    ],
    referrers: [
      { k: 'l.instagram.com', n: Math.round(total * 0.71) },
      { k: 'none', n: Math.round(total * 0.29) },
    ],
  }
}

export function demoPerson(email: string): Person {
  const now = Date.now()
  const iso = (dAgo: number) => new Date(now - dAgo * 864e5).toISOString()
  return {
    profile: {
      email,
      firstName: 'Maya',
      createdAt: iso(41),
      platform: 'web',
      link: 'reel-tofu',
      utm: '',
      goal: 'muscle',
      diet: 'Vegan',
      struggles: ['I never know if I ate enough protein', 'High-protein meals blow my calories'],
      wins: ['Visible muscle'],
      internal: false,
      marketingConsent: true,
      status: 'subscriber',
    },
    subscription: { status: 'active', product_id: 'gramwell_pro_yearly', period_months: 12, price_usd: 49.99, trial_started_at: iso(40), first_paid_at: iso(33), cancelled_at: null, expires_at: iso(-332) },
    billing: [
      { at: iso(33), type: 'RENEWAL', product: 'gramwell_pro_yearly', period: 'NORMAL', price: 49.99, reason: null, environment: 'PRODUCTION' },
      { at: iso(40), type: 'INITIAL_PURCHASE', product: 'gramwell_pro_yearly', period: 'TRIAL', price: 0, reason: null, environment: 'PRODUCTION' },
    ],
    surveys: [],
    events: [
      { at: iso(40), name: 'purchase_success', props: { plan: 'annual' }, platform: 'android' },
      { at: iso(40), name: 'purchase_start', props: { plan: 'annual' }, platform: 'android' },
      { at: iso(40), name: 'paywall_view', props: { source: 'gate' }, platform: 'android' },
      { at: iso(40.5), name: 'play_redirect', props: {}, platform: 'web' },
      { at: iso(41), name: 'sign_up', props: { method: 'google' }, platform: 'web' },
      { at: iso(41), name: 'onboarding_step', props: { step: 'plan', index: 8 }, platform: 'web' },
      { at: iso(41), name: 'onboarding_step', props: { step: 'goal', index: 1 }, platform: 'web' },
      { at: iso(41), name: 'first_open', props: {}, platform: 'web' },
    ],
  }
}

const FEEDBACK: Omit<FeedbackRow, 'id' | 'at' | 'updated_at' | 'user_id' | 'screenshot_url' | 'emailed_at' | 'email_error' | 'viewport' | 'locale'>[] = [
  { kind: 'bug', status: 'new', message: 'Scanning the barcode on my Silk soy milk shows "not found" but it is definitely on Open Food Facts.', email: 'maya.t@example.com', app_version: '1.0.57 (57)', platform: 'android', os: 'Android 14', device: 'Pixel 7', source: 'settings', screen: 'today', plan_status: 'trial', note: null },
  { kind: 'feature', status: 'new', message: 'Could you add a widget for the home screen with protein left today?', email: 'jordan@example.com', app_version: '1.0.57 (57)', platform: 'android', os: 'Android 15', device: 'SM-S921W', source: 'settings', screen: 'settings', plan_status: 'active', note: null },
  { kind: 'bug', status: 'new', message: "Google sign-in spins forever on my phone, can't get past the welcome screen.", email: null, app_version: '1.0.55 (55)', platform: 'android', os: 'Android 13', device: 'moto g power', source: 'sign-in', screen: 'sign-in', plan_status: 'signed-out', note: null },
  { kind: 'bug', status: 'in_progress', message: 'The coach answer gets cut off at the bottom on my small phone.', email: 'sam@example.com', app_version: '1.0.54 (54)', platform: 'android', os: 'Android 12', device: 'Galaxy A13', source: 'settings', screen: 'today', plan_status: 'active', note: 'Reproduced on 360px wide. Fix in next build.' },
  { kind: 'feature', status: 'in_progress', message: 'Please add more Indian dishes: dal makhani, chana masala, palak tofu.', email: 'priya@example.com', app_version: '1.0.54 (54)', platform: 'web', os: 'macOS', device: 'Safari', source: 'settings', screen: 'recipes', plan_status: 'active', note: 'Adding 6 recipes.' },
  { kind: 'bug', status: 'done', message: 'Paywall said $7.99 but Play charged CA$10.99?', email: 'lee@example.com', app_version: '1.0.50 (50)', platform: 'android', os: 'Android 14', device: 'Pixel 8a', source: 'paywall', screen: 'paywall', plan_status: 'none', note: 'Store price in local currency; replied.' },
  { kind: 'feature', status: 'done', message: 'Dark mode please!', email: 'alex@example.com', app_version: '1.0.48 (48)', platform: 'android', os: 'Android 14', device: 'OnePlus 12', source: 'settings', screen: 'settings', plan_status: 'active', note: 'It follows the phone setting; replied.' },
]

export function demoFeedback(q: { status?: FeedbackStatus | ''; kind?: 'bug' | 'feature' | '' }): FeedbackList {
  const now = Date.now()
  const all: FeedbackRow[] = FEEDBACK.map((f, i) => ({
    ...f,
    id: 40 - i,
    at: new Date(now - (i * 19 + 3) * 3600e3).toISOString(),
    updated_at: new Date(now - i * 9 * 3600e3).toISOString(),
    user_id: f.plan_status === 'signed-out' ? null : `demo-${i}`,
    screenshot_url: i === 0 || i === 3 ? '/pwa-512.png' : null,
    emailed_at: new Date(now - (i * 19 + 3) * 3600e3).toISOString(),
    email_error: null,
    viewport: '412x915',
    locale: 'en-CA',
  }))
  const byKind = all.filter((r) => !q.kind || r.kind === q.kind)
  const counts = { new: 0, in_progress: 0, done: 0 } as Record<FeedbackStatus, number>
  for (const r of byKind) counts[r.status]++
  return { rows: byKind.filter((r) => !q.status || r.status === q.status), counts }
}
