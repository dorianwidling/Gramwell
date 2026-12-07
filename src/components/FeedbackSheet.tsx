import { useEffect, useRef, useState } from 'react'
import { Bug, ImagePlus, Lightbulb, MessageSquare, X } from 'lucide-react'
import { Sheet, useToast } from './ui'
import { usePro } from '../lib/pro'
import { APP_NAME, SUPPORT_EMAIL } from '../lib/brand'
import { sendFeedback, shrinkImage, type FeedbackKind, type FeedbackSource } from '../lib/feedback'

/*
 * "Report a bug / Request a feature". Opens from Settings, the paywall and the sign-in screen, so it works
 * without a subscription and without an account. The app version, device, OS and account come along automatically;
 * the person only writes what happened (and can add a screenshot).
 */
export function FeedbackSheet({ kind: initial = 'bug', source, onClose }: { kind?: FeedbackKind; source: FeedbackSource; onClose: () => void }) {
  const pro = usePro()
  const toast = useToast()
  const [kind, setKind] = useState<FeedbackKind>(initial)
  const [message, setMessage] = useState('')
  const [email, setEmail] = useState('')
  const [shot, setShot] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string>()
  const fileRef = useRef<HTMLInputElement>(null)
  const signedOut = !pro.signedIn

  // Keep a half-written report if the sheet is closed by accident.
  useEffect(() => {
    const draft = sessionStorage.getItem('gw_feedback_draft')
    if (draft) setMessage(draft)
  }, [])
  useEffect(() => {
    if (message) sessionStorage.setItem('gw_feedback_draft', message)
    else sessionStorage.removeItem('gw_feedback_draft')
  }, [message])

  async function pick(file?: File) {
    if (!file) return
    setMsg(undefined)
    try {
      setShot(await shrinkImage(file))
    } catch (e) {
      setMsg((e as Error).message)
    }
  }

  async function submit() {
    setBusy(true)
    setMsg(undefined)
    try {
      await sendFeedback({
        kind,
        message: message.trim(),
        email: signedOut ? email.trim() || undefined : undefined,
        screenshot: shot,
        source,
      })
      sessionStorage.removeItem('gw_feedback_draft')
      toast(kind === 'bug' ? 'Thanks! Your report was sent.' : 'Thanks! Your idea was sent.')
      onClose()
    } catch (e) {
      setMsg((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const ready = message.trim().length >= 3 && !busy
  return (
    <Sheet
      title={kind === 'bug' ? 'Report a bug' : 'Request a feature'}
      onClose={onClose}
      footer={
        <button className="btn btn-accent btn-block" disabled={!ready} onClick={() => void submit()}>
          {busy ? <span className="spinner" /> : 'Send'}
        </button>
      }
    >
      <div className="seg" role="group" aria-label="What is it?">
        <button aria-pressed={kind === 'bug'} onClick={() => setKind('bug')}>
          <Bug size={15} style={{ verticalAlign: -2, marginRight: 6 }} />
          Something's wrong
        </button>
        <button aria-pressed={kind === 'feature'} onClick={() => setKind('feature')}>
          <Lightbulb size={15} style={{ verticalAlign: -2, marginRight: 6 }} />I have an idea
        </button>
      </div>

      <textarea
        className="input mt-16"
        autoFocus
        maxLength={4000}
        aria-label={kind === 'bug' ? 'What happened?' : 'What would you like?'}
        placeholder={
          kind === 'bug'
            ? 'What happened, and what did you expect? The steps to make it happen again help a lot.'
            : `What would make ${APP_NAME} better for you? A food that's missing, a feature, anything.`
        }
        value={message}
        onChange={(e) => setMessage(e.target.value)}
      />

      {signedOut && (
        <label className="field mt-16">
          <span>Your email (optional, so we can reply)</span>
          <input className="input" type="email" autoComplete="email" inputMode="email" maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
      )}

      <div className="mt-16">
        {shot ? (
          <div className="row gap-8" style={{ alignItems: 'flex-start' }}>
            <img
              src={shot}
              alt="Your screenshot"
              style={{
                maxHeight: 140,
                maxWidth: 120,
                borderRadius: 10,
                boxShadow: '0 0 0 1px var(--line)',
              }}
            />
            <button className="btn btn-ghost btn-sm" onClick={() => setShot(undefined)}>
              <X /> Remove
            </button>
          </div>
        ) : (
          <button className="btn btn-soft btn-sm" onClick={() => fileRef.current?.click()}>
            <ImagePlus /> Add a screenshot
          </button>
        )}
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            void pick(e.target.files?.[0])
            e.target.value = ''
          }}
        />
      </div>

      <div className="tiny faint mt-16">
        <MessageSquare size={12} style={{ verticalAlign: -2, marginRight: 4 }} />
        Goes straight to the person who builds {APP_NAME}. Your app version, phone model and {signedOut ? 'email (if you add it)' : 'account'} are included so we can look into it. Never your food log.
        {SUPPORT_EMAIL ? ` You can also email ${SUPPORT_EMAIL}.` : ''}
      </div>

      {msg && (
        <div className="small mt-8" style={{ color: 'var(--danger)' }}>
          {msg}
        </div>
      )}
    </Sheet>
  )
}
