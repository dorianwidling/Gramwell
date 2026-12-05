// Onboarding answers and the personal plan built from them.
import { getKV, setKV } from './db'
import type { Diet, Goals } from './types'

export type GoalKind = 'muscle' | 'lose' | 'health' | 'sport'
export type DietKind = 'Vegan' | 'Vegetarian' | 'Mostly plants'
export type Activity = 'desk' | 'light' | 'active' | 'athlete'

export interface Answers {
  goal?: GoalKind
  diet?: DietKind
  avoid: string[]
  struggles: string[]
  wins: string[]
  sex?: 'female' | 'male'
  age?: number
  heightCm?: number
  weightKg?: number
  activity?: Activity
  units: 'metric' | 'imperial'
  /** Ticked "email me tips and offers" when creating the account. Unticked by default (CASL). */
  emailOptIn?: boolean
  /** "Who sent you?" (asked only when they didn't come through one of our short links). */
  heardFrom?: HeardFrom
  /** The creator's name, or what "something else" was, if they typed it. */
  heardFromName?: string
}

export type HeardFrom = 'instagram' | 'creator' | 'friend' | 'play-search' | 'tiktok-youtube' | 'other'

export const EMPTY_ANSWERS: Answers = { avoid: [], struggles: [], wins: [], units: 'metric' }

export interface Plan {
  goals: Goals
  /** grams of protein per kg of body weight behind the target */
  proteinPerKg: number
  maintenance: number
}

const ACTIVITY: Record<Activity, number> = { desk: 1.3, light: 1.45, active: 1.6, athlete: 1.8 }
// Plant protein is a little less digestible than animal protein, so targets sit near the top of the usual ranges.
const PROTEIN_PER_KG: Record<GoalKind, number> = { muscle: 1.8, lose: 2.0, health: 1.3, sport: 1.7 }
const KCAL_FACTOR: Record<GoalKind, number> = { muscle: 1.1, lose: 0.8, health: 1, sport: 1.05 }

const r5 = (n: number) => Math.round(n / 5) * 5

/** Mifflin-St Jeor energy needs, adjusted for the goal, with a plant-aware protein target. */
export function buildPlan(a: Answers): Plan {
  const kg = a.weightKg ?? 70
  const cm = a.heightCm ?? 170
  const age = a.age ?? 30
  const bmr = 10 * kg + 6.25 * cm - 5 * age + (a.sex === 'male' ? 5 : -161)
  const maintenance = bmr * ACTIVITY[a.activity ?? 'light']
  const goal = a.goal ?? 'health'
  const kcal = Math.max(a.sex === 'male' ? 1500 : 1200, r5(maintenance * KCAL_FACTOR[goal]))
  const perKg = PROTEIN_PER_KG[goal]
  // Never more than 35% of calories from protein, so the plan stays realistic on plants.
  const protein = Math.round(Math.min(kg * perKg, (kcal * 0.35) / 4))
  const fat = Math.round((kcal * 0.28) / 9)
  const carbs = Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4))
  const fiber = Math.round((kcal / 1000) * 14)
  return { goals: { kcal, protein, carbs, fat, fiber }, proteinPerKg: Math.round((protein / kg) * 10) / 10, maintenance: Math.round(maintenance) }
}

export function dietFromAnswers(a: Answers): Diet {
  const tags = [a.diet === 'Mostly plants' ? null : a.diet, ...a.avoid].filter(Boolean) as string[]
  return { tags }
}

/* ---------- Saved state ---------- */

export interface OnboardingState {
  done: boolean
  answers: Answers
  step: number
}

export const getOnboarding = async (): Promise<OnboardingState> =>
  (await getKV<OnboardingState>('onboarding')) ?? { done: false, answers: EMPTY_ANSWERS, step: 0 }
export const saveOnboarding = (s: OnboardingState) => setKV('onboarding', s)

/* ---------- Units ---------- */

export const lbToKg = (lb: number) => lb * 0.453592
export const kgToLb = (kg: number) => kg / 0.453592
export const ftInToCm = (ft: number, inch: number) => (ft * 12 + inch) * 2.54
export function cmToFtIn(cm: number): [number, number] {
  const total = Math.round(cm / 2.54)
  return [Math.floor(total / 12), total % 12]
}

/**
 * Splits a calorie target into macros the same way the plan does: keep the protein target
 * (capped at 35% of calories so it stays realistic on plants), 28% fat, the rest carbs.
 */
export function macrosFromCalories(kcal: number, protein: number): Pick<Goals, 'protein' | 'carbs' | 'fat' | 'fiber'> {
  const p = Math.round(Math.min(protein > 0 ? protein : (kcal * 0.25) / 4, (kcal * 0.35) / 4))
  const fat = Math.round((kcal * 0.28) / 9)
  const carbs = Math.max(0, Math.round((kcal - p * 4 - fat * 9) / 4))
  return { protein: p, carbs, fat, fiber: Math.round((kcal / 1000) * 14) }
}
