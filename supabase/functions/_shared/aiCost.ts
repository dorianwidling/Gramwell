// Logs what each Claude request costs, so the dashboard can show AI cost per member per month
// (the number that sets how much Gramwell can pay creators per conversion).
// Only the feature, the model and token counts are stored: never the question, the answer or a photo.
import { admin } from './pro.ts'

/** List prices in US dollars per million tokens (Anthropic API, December 2026). Cache writes are the 5-minute kind. */
const PRICES: Record<string, { input: number; output: number; cacheWrite: number; cacheRead: number }> = {
  'claude-opus-5-5': { input: 4, output: 20, cacheWrite: 5, cacheRead: 0.2 },
  'claude-opus-5': { input: 5, output: 25, cacheWrite: 6.25, cacheRead: 0.5 },
  'claude-opus-4-8': { input: 5, output: 25, cacheWrite: 6.25, cacheRead: 0.5 },
  'claude-opus-4-7': { input: 5, output: 25, cacheWrite: 6.25, cacheRead: 0.5 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.1 },
  'claude-sonnet-5': { input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.2 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheWrite: 0.125, cacheRead: 0.01 },
  'claude-fable-5-2': { input: 8, output: 40, cacheWrite: 10, cacheRead: 0.2 },
}
const DEFAULT_MODEL = 'claude-opus-5-5'

interface Usage {
  model?: string
  input_tokens?: number | null
  output_tokens?: number | null
  cache_creation_input_tokens?: number | null
  cache_read_input_tokens?: number | null
}

const n = (v: unknown) => (typeof v === 'number' && isFinite(v) && v > 0 ? Math.round(v) : 0)

export function priceOf(model: string) {
  // Match "claude-opus-5-5" and any dated or suffixed form of it.
  const key = Object.keys(PRICES).sort((a, b) => b.length - a.length).find((k) => model.startsWith(k))
  return PRICES[key ?? DEFAULT_MODEL]
}

export function costOf(model: string, u: Usage) {
  const p = priceOf(model)
  return (n(u.input_tokens) * p.input + n(u.output_tokens) * p.output + n(u.cache_creation_input_tokens) * p.cacheWrite + n(u.cache_read_input_tokens) * p.cacheRead) / 1e6
}

/**
 * Records one Claude response. With a server-side fallback, `usage.iterations` lists every attempt
 * (each billed at its own model's price); otherwise the top-level usage covers the whole request.
 */
// deno-lint-ignore no-explicit-any
export async function logAIUsage(userId: string, feature: string, msg: any) {
  try {
    const top: Usage = msg?.usage ?? {}
    const model: string = typeof msg?.model === 'string' ? msg.model : DEFAULT_MODEL
    const iterations: Usage[] = Array.isArray(msg?.usage?.iterations) && msg.usage.iterations.some((i: Usage) => typeof i?.input_tokens === 'number') ? msg.usage.iterations : [top]
    const sum = (k: keyof Usage) => iterations.reduce((a, i) => a + n(i[k]), 0)
    const cost = iterations.reduce((a, i) => a + costOf(typeof i.model === 'string' ? i.model : model, i), 0)
    const { error } = await admin.from('ai_requests').insert({
      user_id: userId,
      feature,
      model: model.slice(0, 60),
      input_tokens: sum('input_tokens'),
      output_tokens: sum('output_tokens'),
      cache_write_tokens: sum('cache_creation_input_tokens'),
      cache_read_tokens: sum('cache_read_input_tokens'),
      cost_usd: Math.round(cost * 1e6) / 1e6,
    })
    if (error) console.error('ai_requests insert failed', error)
  } catch (e) {
    // Never let cost logging break the feature itself.
    console.error('ai_requests logging failed', e)
  }
}
