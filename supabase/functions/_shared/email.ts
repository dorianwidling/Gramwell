// Sends email through Amazon SES (the v2 HTTP API, signed with AWS Signature V4).
// Function secrets: AWS_SES_ACCESS_KEY_ID, AWS_SES_SECRET_ACCESS_KEY, AWS_SES_REGION (e.g. ca-central-1),
// and SES_FROM_EMAIL, an address or domain verified in SES (e.g. "Gramwell <reports@gramwell.app>").
import { AwsClient } from 'npm:aws4fetch@1.0.20'

export interface Mail {
  to: string[]
  subject: string
  text: string
  html?: string
  replyTo?: string
}

export function emailConfigured(): boolean {
  return !!(Deno.env.get('AWS_SES_ACCESS_KEY_ID') && Deno.env.get('AWS_SES_SECRET_ACCESS_KEY') && Deno.env.get('SES_FROM_EMAIL'))
}

/** Throws with SES's own message when sending fails. */
export async function sendEmail(m: Mail): Promise<void> {
  const accessKeyId = Deno.env.get('AWS_SES_ACCESS_KEY_ID')
  const secretAccessKey = Deno.env.get('AWS_SES_SECRET_ACCESS_KEY')
  const from = Deno.env.get('SES_FROM_EMAIL')
  if (!accessKeyId || !secretAccessKey || !from) throw new Error('Amazon SES is not set up (AWS_SES_ACCESS_KEY_ID, AWS_SES_SECRET_ACCESS_KEY, SES_FROM_EMAIL).')
  const region = Deno.env.get('AWS_SES_REGION') || 'us-east-1'
  const aws = new AwsClient({ accessKeyId, secretAccessKey, region, service: 'ses' })
  const res = await aws.fetch(`https://email.${region}.amazonaws.com/v2/email/outbound-emails`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      FromEmailAddress: from,
      Destination: { ToAddresses: m.to },
      ...(m.replyTo ? { ReplyToAddresses: [m.replyTo] } : {}),
      Content: {
        Simple: {
          Subject: { Data: m.subject, Charset: 'UTF-8' },
          Body: { Text: { Data: m.text, Charset: 'UTF-8' }, ...(m.html ? { Html: { Data: m.html, Charset: 'UTF-8' } } : {}) },
        },
      },
    }),
  })
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    throw new Error(`SES ${res.status}: ${body.slice(0, 300)}`)
  }
}
