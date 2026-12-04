import { callAI, toJpegBase64 } from './labelScan'
import type { Macros } from './types'

interface Per100Raw {
  kcal_per_100g: number
  protein_per_100g: number
  carbs_per_100g: number
  fat_per_100g: number
  fiber_per_100g: number
  sugar_per_100g: number
  sat_fat_per_100g: number
}

export function per100Of(r: Per100Raw): Macros {
  const n = (v: number) => Math.max(0, Number(v) || 0)
  return {
    kcal: n(r.kcal_per_100g),
    protein: n(r.protein_per_100g),
    carbs: n(r.carbs_per_100g),
    fat: n(r.fat_per_100g),
    fiber: n(r.fiber_per_100g),
    sugar: n(r.sugar_per_100g),
    satFat: n(r.sat_fat_per_100g),
  }
}

export interface EstimatedItem {
  key: string
  name: string
  grams: number
  per100: Macros
}

export interface MealEstimate {
  title: string
  note: string
  items: EstimatedItem[]
}

export async function estimateMeal(image: string, note?: string): Promise<MealEstimate> {
  const data = (await callAI({ mode: 'meal', image, mediaType: 'image/jpeg', note }, 'Meal estimates', 'meal')) as {
    meal: { title: string; note: string; items: (Per100Raw & { name: string; grams: number })[] }
  }
  return {
    title: data.meal.title,
    note: data.meal.note,
    items: data.meal.items.map((it, i) => ({ key: String(i), name: it.name, grams: Math.max(1, Math.round(it.grams)), per100: per100Of(it) })),
  }
}

export const photoToBase64 = (f: File) => toJpegBase64(f, 1280)

export interface Idea {
  name: string
  grams: number
  why: string
  per100: Macros
}

export async function getIdeas(context: unknown): Promise<{ headline: string; ideas: Idea[] }> {
  const data = (await callAI({ mode: 'suggest', context }, 'Suggestions', 'suggest')) as {
    headline: string
    ideas: (Per100Raw & { name: string; grams: number; why: string })[]
  }
  return {
    headline: data.headline,
    ideas: data.ideas.map((i) => ({ name: i.name, grams: Math.max(1, Math.round(i.grams)), why: i.why, per100: per100Of(i) })),
  }
}

export interface CoachTurn {
  role: 'user' | 'assistant'
  content: string
}

/** Asks the coach. `history` ends with the new question; `profile` is the user's targets, today and diet. */
export async function askCoach(history: CoachTurn[], profile: unknown): Promise<string> {
  const data = (await callAI({ mode: 'coach', history: history.slice(-10), context: profile }, 'The coach', 'coach')) as { reply: string }
  return data.reply
}
