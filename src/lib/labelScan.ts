import { getSupabase } from './sync'
import { ensureAI, hasAIConsent, openPaywall, refreshPro, type AIFeature } from './pro'

export interface LabelReading {
  name: string
  brand: string
  basis_grams: number
  serving_grams: number | null
  kcal: number
  protein: number
  carbs: number
  fat: number
  sat_fat: number
  sugar: number
  fiber: number
  note: string
}

/** Shrink the photo so it uploads quickly but stays legible. */
export async function toJpegBase64(file: File, maxSide = 1600): Promise<string> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const dataUrl = canvas.toDataURL('image/jpeg', 0.85)
  return dataUrl.slice(dataUrl.indexOf(',') + 1)
}

export async function readNutritionLabel(file: File): Promise<LabelReading> {
  const image = await toJpegBase64(file)
  const data = await callAI({ image, mediaType: 'image/jpeg' }, 'Label scanning', 'label')
  return (data as { label: LabelReading }).label
}

export class ProRequiredError extends Error {}

/** Calls the server-side Claude function (the API key never reaches the app). */
export async function callAI(body: Record<string, unknown>, what: string, feature: AIFeature): Promise<unknown> {
  const sb = await getSupabase()
  const { data: sess } = sb ? await sb.auth.getSession() : { data: { session: null } }
  if (!sb || !sess.session) throw new Error(`${what} needs you to be signed in (Settings).`)
  // Safety net: entry points ask first, but nothing reaches the AI without consent.
  if (!(await hasAIConsent()) && !(await ensureAI(feature))) throw new ProRequiredError(`${what} is part of Pro.`)
  const { data, error } = await sb.functions.invoke('import-recipe', { body })
  if (error) {
    let msg = error.message
    let code: string | undefined
    try {
      const ctx = (error as { context?: Response }).context
      const j = ctx ? await ctx.json() : undefined
      if (j?.error) msg = j.error
      code = j?.code
    } catch {
      /* keep default */
    }
    if (code === 'pro_required') {
      void refreshPro().then(() => openPaywall(feature))
      throw new ProRequiredError(msg)
    }
    throw new Error(msg)
  }
  return data
}
