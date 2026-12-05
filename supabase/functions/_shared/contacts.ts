// Sends each person's email, onboarding answers and subscription status to GoHighLevel (GHL) as tags,
// so emails can go to just the people they fit ("struggles to hit protein", "on a trial", ...).
//
// Needs two function secrets, set by the Deploy Supabase workflow from GitHub secrets:
//   GHL_API_TOKEN    a Private Integration token (GHL → Settings → Private Integrations), scope contacts.write
//   GHL_LOCATION_ID  the sub-account's Location ID (GHL → Settings → Business Profile)
// Without them, everything is still saved in `contact_profiles`, and is sent the next time the person changes.
//
// Only people who ticked the opt-in box get the `gramwell marketing-ok` tag. Marketing emails must only go to that tag.
import { admin } from './pro.ts'

const GHL = 'https://services.leadconnectorhq.com'
const TAG_PREFIX = 'gramwell'
export const CONSENT_TAG = `${TAG_PREFIX} marketing-ok`
export type SubStatus = 'signed-up' | 'trial' | 'subscriber' | 'cancelled' | 'billing-issue' | 'expired'
const STATUSES: SubStatus[] = ['signed-up', 'trial', 'subscriber', 'cancelled', 'billing-issue', 'expired']
const statusTag = (s: string) => `${TAG_PREFIX} status: ${s}`

// Short, readable tag names for the quiz answers. Body stats (age, height, weight, sex) are never sent.
const GOAL: Record<string, string> = { muscle: 'build muscle', lose: 'lose fat', sport: 'perform better', health: 'eat healthier' }
const STRUGGLE: Record<string, string> = {
  'I never know if I ate enough protein': 'unsure if enough protein',
  "I don't know which plant foods are high in protein": 'unsure which foods are high protein',
  'High-protein meals blow my calories': 'protein blows calories',
  'I eat the same few things and get bored': 'bored of same foods',
  "I worry I'm missing complete protein": 'worried about complete protein',
  'Tracking feels like a chore': 'tracking is a chore',
}
const WIN: Record<string, string> = {
  'More energy through the day': 'more energy',
  'Visible muscle': 'visible muscle',
  'Faster recovery after training': 'faster recovery',
  'Feeling full, fewer cravings': 'fewer cravings',
  'Proof that plants are enough': 'proof plants are enough',
  'Stop worrying about deficiencies': 'no more deficiency worries',
}
const HEARD_FROM: Record<string, string> = {
  instagram: 'instagram',
  creator: 'a creator',
  friend: 'a friend',
  'play-search': 'google play search',
  'tiktok-youtube': 'tiktok or youtube',
  other: 'something else',
}
const ACTIVITY: Record<string, string> = { desk: 'mostly sitting', light: 'lightly active', active: 'active', athlete: 'very active' }

export interface ContactProfile {
  user_id: string
  email: string | null
  first_name: string | null
  answers: Record<string, unknown>
  platform: string | null
  marketing_consent: boolean
  subscription_status: string
  ghl_contact_id: string | null
  first_link?: string | null
  heard_from?: string | null
  heard_from_detail?: string | null
}

const clean = (s: string) => s.toLowerCase().replace(/[^a-z0-9 :-]/g, '').trim().slice(0, 60)
const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])

export function tagsFor(p: ContactProfile): string[] {
  const a = p.answers ?? {}
  const tags = [TAG_PREFIX, statusTag(p.subscription_status)]
  if (p.marketing_consent) tags.push(CONSENT_TAG)
  if (typeof a.goal === 'string') tags.push(`${TAG_PREFIX} goal: ${GOAL[a.goal] ?? a.goal}`)
  if (typeof a.diet === 'string') tags.push(`${TAG_PREFIX} diet: ${a.diet}`)
  for (const x of list(a.avoid)) tags.push(`${TAG_PREFIX} avoids: ${x}`)
  for (const x of list(a.struggles)) tags.push(`${TAG_PREFIX} struggle: ${STRUGGLE[x] ?? x}`)
  for (const x of list(a.wins)) tags.push(`${TAG_PREFIX} wants: ${WIN[x] ?? x}`)
  if (typeof a.activity === 'string') tags.push(`${TAG_PREFIX} activity: ${ACTIVITY[a.activity] ?? a.activity}`)
  if (p.platform) tags.push(`${TAG_PREFIX} platform: ${p.platform}`)
  // The short link they first came through (gramwell.app/go/<link>), to email people by where they found Gramwell.
  if (p.first_link) tags.push(`${TAG_PREFIX} source: ${p.first_link}`)
  // Or, without a link, what they answered to "Who sent you?" in the quiz (and the creator's name, if they gave one).
  else if (p.heard_from) tags.push(`${TAG_PREFIX} heard from: ${HEARD_FROM[p.heard_from] ?? p.heard_from}`)
  if (p.heard_from === 'creator' && p.heard_from_detail) tags.push(`${TAG_PREFIX} creator: ${p.heard_from_detail}`)
  return [...new Set(tags.map(clean))]
}

const configured = () => !!(Deno.env.get('GHL_API_TOKEN') && Deno.env.get('GHL_LOCATION_ID'))

async function ghl(path: string, method: string, body?: unknown) {
  const res = await fetch(`${GHL}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${Deno.env.get('GHL_API_TOKEN')}`,
      Version: '2021-07-28',
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`GoHighLevel ${method} ${path.split('?')[0]}: ${res.status} ${text.slice(0, 300)}`)
  return text ? JSON.parse(text) : {}
}

/**
 * Creates or updates the person's GHL contact. Tags you add by hand in GHL are kept:
 * we only add our tags, and remove our own status / consent tags when they no longer apply.
 */
export async function syncContact(userId: string): Promise<void> {
  if (!configured()) return
  const { data, error } = await admin.from('contact_profiles').select('*').eq('user_id', userId).maybeSingle()
  if (error) throw error
  const p = data as ContactProfile | null
  if (!p?.email) return
  try {
    const up = await ghl('/contacts/upsert', 'POST', {
      locationId: Deno.env.get('GHL_LOCATION_ID'),
      email: p.email,
      ...(p.first_name ? { firstName: p.first_name } : {}),
      source: 'Gramwell app',
    })
    const id: string = up.contact?.id
    if (!id) throw new Error('GoHighLevel did not return a contact id')
    const want = tagsFor(p)
    const stale = [...STATUSES.map(statusTag), CONSENT_TAG].map(clean).filter((t) => !want.includes(t))
    if (stale.length) await ghl(`/contacts/${id}/tags`, 'DELETE', { tags: stale })
    await ghl(`/contacts/${id}/tags`, 'POST', { tags: want })
    await admin
      .from('contact_profiles')
      .update({
        ghl_contact_id: id,
        ...(up.new === true && !p.ghl_contact_id ? { ghl_created: true } : {}),
        ghl_synced_at: new Date().toISOString(),
        ghl_error: null,
      })
      .eq('user_id', userId)
  } catch (e) {
    await admin.from('contact_profiles').update({ ghl_error: String((e as Error).message ?? e).slice(0, 500) }).eq('user_id', userId)
    throw e
  }
}

/** Records a subscription change and passes it on to GHL. Never throws: a GHL hiccup must not fail the RevenueCat webhook. */
export async function setSubscriptionStatus(userId: string, status: SubStatus) {
  try {
    const { data } = await admin
      .from('contact_profiles')
      .update({ subscription_status: status, updated_at: new Date().toISOString() })
      .eq('user_id', userId)
      .select('user_id')
    if (data?.length) await syncContact(userId)
  } catch (e) {
    console.error('contact status sync failed', e)
  }
}

/**
 * Account deletion: remove the person from GHL too. If the contact was already in GHL before Gramwell
 * (matched by email, for example a customer of another business in the same account), only Gramwell's tags are removed.
 */
export async function deleteContact(userId: string) {
  if (!configured()) return
  const { data } = await admin.from('contact_profiles').select('*').eq('user_id', userId).maybeSingle()
  const p = data as (ContactProfile & { ghl_created: boolean }) | null
  if (!p?.ghl_contact_id) return
  if (p.ghl_created) await ghl(`/contacts/${p.ghl_contact_id}`, 'DELETE')
  else await ghl(`/contacts/${p.ghl_contact_id}/tags`, 'DELETE', { tags: [...tagsFor(p), ...STATUSES.map(statusTag), CONSENT_TAG].map(clean) })
}
