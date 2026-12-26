// What signed-in people can do with their own account.
// 'billing' gives a link to their card billing page.
// 'delete' deletes the account and everything tied to it (both app stores require this).
// Their logs, targets, weigh-ins, wearable links and usage go with it. Foods and recipes they
// shared with a household stay with the household.
import { admin, userFromRequest } from '../_shared/pro.ts'
import { deleteContact } from '../_shared/contacts.ts'
import { billingPageUrl } from '../_shared/billingPage.ts'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405)
  const user = await userFromRequest(req)
  if (!user) return json({ error: 'Please sign in again.' }, 401)
  const { action } = (await req.json().catch(() => ({}))) as { action?: string }
  if (action === 'billing') {
    const url = await billingPageUrl(user.id, Deno.env.get('REVENUECAT_V2_KEY')).catch((e) => {
      console.error('billing page:', (e as Error).message)
      return null
    })
    return json({ url })
  }
  if (action !== 'delete') return json({ error: 'Unknown action' }, 400)

  // Their email-list contact goes too (GoHighLevel). If that fails, still delete the account, and log it to clean up by hand.
  await deleteContact(user.id).catch((e) => console.error('GoHighLevel contact not removed for', user.id, e))
  // Screenshots attached to their bug reports (the reports themselves go with the account).
  const { data: shots } = await admin.from('feedback_reports').select('screenshot_path').eq('user_id', user.id).not('screenshot_path', 'is', null)
  const paths = (shots ?? []).map((r) => r.screenshot_path as string)
  if (paths.length) await admin.storage.from('feedback').remove(paths).catch((e) => console.error('feedback screenshots not removed for', user.id, e))
  const { error } = await admin.auth.admin.deleteUser(user.id)
  if (error) return json({ error: error.message }, 500)
  return json({ ok: true })
})
