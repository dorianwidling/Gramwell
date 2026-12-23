// Sends the onboarding answers and the email opt-in to the server once, right after the account is created.
// Kept in a queue until it gets through, so a dropped connection at sign-up doesn't lose anyone.
import { Capacitor } from '@capacitor/core'
import { getKV, setKV } from './db'
import { getSupabase } from './sync'
import type { Answers } from './plan'
import { APP_NAME, COMPANY, COMPANY_ADDRESS, SUPPORT_EMAIL } from './brand'
import { anonId, getAttribution, type Attribution } from './analytics'

/** The opt-in wording. It names trial reminders, so people who sign up but don't start a trial can be emailed about it. */
export const EMAIL_OPT_IN_TEXT = `Email me protein tips, recipes, offers and free trial reminders from ${APP_NAME}. Unsubscribe anytime.`
/**
 * Who is asking. Canada's anti-spam rules (SOR/2012-36, section 4) want the business name, mailing address and a
 * contact in the request itself; a link to the privacy page isn't enough.
 */
export const EMAIL_OPT_IN_SENDER = `Sent by ${COMPANY}, ${COMPANY_ADDRESS}. ${SUPPORT_EMAIL}`

interface Pending {
  answers: Answers
  marketingConsent: boolean
  consentText: string
  platform: string
  attribution?: Attribution & { anon: string }
}

export async function queueProfile(a: Answers) {
  const { emailOptIn, ...answers } = a
  await setKV('profilePending', {
    answers,
    marketingConsent: emailOptIn === true,
    // Everything the person saw is stored with their consent, as proof of what they agreed to.
    consentText: `${EMAIL_OPT_IN_TEXT} ${EMAIL_OPT_IN_SENDER}`,
    platform: Capacitor.getPlatform(),
    // Where they came from (short link, utm tags), so trials and revenue are credited to it in the dashboard.
    attribution: { ...getAttribution(), anon: anonId() },
  } satisfies Pending)
  await flushProfile()
}

let flushing = false
export async function flushProfile() {
  if (flushing) return
  flushing = true
  try {
    const p = await getKV<Pending | null>('profilePending')
    if (!p) return
    const sb = await getSupabase()
    const { data } = (await sb?.auth.getSession()) ?? { data: { session: null } }
    if (!sb || !data.session) return
    const { error } = await sb.functions.invoke('profile', { body: p })
    if (!error) await setKV('profilePending', null)
  } catch {
    // Offline: try again next time the app opens.
  } finally {
    flushing = false
  }
}
