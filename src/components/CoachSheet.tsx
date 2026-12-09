import { useEffect, useRef, useState } from 'react'
import { Send, Trash2 } from 'lucide-react'
import { Sheet } from './ui'
import { useDiet, useFoods } from '../lib/hooks'
import { getKV, setKV } from '../lib/db'
import { askCoach, type CoachTurn } from '../lib/ai'
import { dietForAI, suggestableNames } from '../lib/plant'
import { ProRequiredError } from '../lib/labelScan'
import type { Goals, LogEntry, Macros } from '../lib/types'

const STARTERS = ['What should I eat to hit my protein today?', 'Which plant proteins are complete?', 'What should I eat less of for my goals?', 'Give me a high-protein vegan dinner idea.']
const r = (n: number) => Math.round(n)

/** Pro: a chat with the coach, who sees the user's targets, today's log and diet. */
export function CoachSheet({ logs, total, goals, onClose }: { logs: LogEntry[]; total: Macros; goals: Goals; onClose: () => void }) {
  const diet = useDiet()
  const foods = useFoods()
  const [chat, setChat] = useState<CoachTurn[]>([])
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const end = useRef<HTMLDivElement>(null)

  useEffect(() => void getKV<CoachTurn[]>('coachChat').then((c) => c && setChat(c)), [])
  // Braces matter: newer browsers return a Promise from scrollIntoView, and React would call it as a cleanup and crash.
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' })
  }, [chat, busy])

  function profile() {
    return {
      local_time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      targets: goals,
      eaten_today: { kcal: r(total.kcal), protein: r(total.protein), carbs: r(total.carbs), fat: r(total.fat), fiber: r(total.fiber ?? 0), sugar: r(total.sugar ?? 0) },
      left_today: { kcal: r(goals.kcal - total.kcal), protein: r(goals.protein - total.protein) },
      logged_today: logs.slice(0, 40).map((l) => `${l.name} ${r(l.grams)} g`),
      diet_and_preferences: dietForAI(diet),
      recent_foods: suggestableNames(
        foods
          .filter((f) => f.lastUsedAt || f.favorite)
          .sort((a, b) => (b.lastUsedAt ?? 0) - (a.lastUsedAt ?? 0))
          .map((f) => f.name),
        diet,
      ).slice(0, 25),
    }
  }

  async function send(text: string) {
    const q = text.trim()
    if (!q || busy) return
    const next: CoachTurn[] = [...chat, { role: 'user', content: q.slice(0, 1500) }]
    setChat(next)
    setDraft('')
    setError(undefined)
    setBusy(true)
    try {
      const reply = await askCoach(next, profile())
      const done: CoachTurn[] = [...next, { role: 'assistant', content: reply }]
      setChat(done)
      await setKV('coachChat', done.slice(-30))
    } catch (e) {
      setChat(chat)
      setDraft(q)
      if (!(e instanceof ProRequiredError)) setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function clear() {
    setChat([])
    await setKV('coachChat', null)
  }

  return (
    <Sheet
      title="Coach"
      tall
      onClose={onClose}
      headerRight={
        chat.length > 0 && (
          <button className="icon-btn" onClick={() => void clear()} aria-label="Clear the conversation">
            <Trash2 size={18} />
          </button>
        )
      }
      footer={
        <form
          className="row gap-8"
          onSubmit={(e) => {
            e.preventDefault()
            void send(draft)
          }}
        >
          <input className="input grow" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Ask about food, protein or your targets" maxLength={1500} />
          <button className="btn btn-primary" disabled={busy || !draft.trim()} aria-label="Send">
            <Send size={18} />
          </button>
        </form>
      }
    >
      <div className="col gap-12">
        <div className="coach-note tiny">
          General nutrition information, not dietary or medical advice. For a health condition, pregnancy, medication or an eating disorder, talk to your doctor or a registered dietitian.
        </div>
        {chat.length === 0 && (
          <div className="col gap-8">
            <div className="small muted">The coach sees your targets, what you've logged today and your food preferences. Try:</div>
            {STARTERS.map((s) => (
              <button key={s} className="btn btn-soft" style={{ justifyContent: 'flex-start', textAlign: 'left' }} onClick={() => void send(s)}>
                {s}
              </button>
            ))}
          </div>
        )}
        <div className="col gap-8">
          {chat.map((t, i) => (
            <div key={i} className={`coach-msg ${t.role === 'user' ? 'me' : 'ai'}`}>
              {t.content}
            </div>
          ))}
          {busy && <div className="coach-msg ai muted">Thinking…</div>}
        </div>
        {error && <div className="card flat small">{error}</div>}
        <div ref={end} />
      </div>
    </Sheet>
  )
}
