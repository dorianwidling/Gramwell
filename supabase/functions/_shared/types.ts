/** Macros per 100 g. Everything in Gramwell is stored per 100 g so logging by weight is exact. */
export interface Macros {
  kcal: number
  protein: number
  carbs: number
  fat: number
  fiber?: number
  sugar?: number
  /** saturated fat */
  satFat?: number
}

export interface Portion {
  /** e.g. "1 large egg", "1 cup" */
  label: string
  grams: number
}

export type FoodSource = 'builtin' | 'off' | 'custom' | 'ai'

export interface Synced {
  id: string
  updatedAt: number
  deleted?: boolean
  /** true when the change has not been pushed to the cloud yet */
  dirty?: 0 | 1
}

export interface Food extends Synced {
  name: string
  brand?: string
  barcode?: string
  per100: Macros
  portions?: Portion[]
  /** grams per millilitre, for converting cups/spoons to grams */
  density?: number
  /** for foods you count rather than weigh: what one piece weighs, and what to call it ("nugget") */
  piece?: { grams: number; name?: string }
  source: FoodSource
  favorite?: boolean
  lastUsedAt?: number
}

export interface RecipeIngredient {
  key: string
  /** the original line from the recipe, kept so you can see what was parsed */
  original?: string
  name: string
  grams: number
  per100: Macros
  foodId?: string
  /** how confident the parser is about grams/match */
  confidence?: 'high' | 'low'
  note?: string
}

export interface Recipe extends Synced {
  name: string
  sourceUrl?: string
  /** servings in the original recipe (informational) */
  servings?: number
  ingredients: RecipeIngredient[]
  /** weight of the finished dish. If set, logging by grams uses it. */
  cookedWeight?: number
  notes?: string
  lastUsedAt?: number
}

export type MealSlot = 'breakfast' | 'lunch' | 'dinner' | 'snacks'
export const MEAL_SLOTS: MealSlot[] = ['breakfast', 'lunch', 'dinner', 'snacks']
export const MEAL_LABEL: Record<MealSlot, string> = {
  breakfast: 'Breakfast',
  lunch: 'Lunch',
  dinner: 'Dinner',
  snacks: 'Snacks',
}

export type RefKind = 'food' | 'recipe'

export interface LogItem {
  refKind: RefKind
  refId?: string
  name: string
  grams: number
  /** snapshot so editing a food later doesn't rewrite history */
  per100: Macros
}

export interface LogEntry extends Synced, LogItem {
  date: string // YYYY-MM-DD
  meal: MealSlot
  presetId?: string
  createdAt: number
}

export interface Preset extends Synced {
  name: string
  meal: MealSlot
  items: LogItem[]
  emoji?: string
  sortOrder?: number
}

export interface Goals {
  kcal: number
  protein: number
  carbs: number
  fat: number
  /** optional: a minimum to reach */
  fiber?: number
  /** optional: limits to stay under */
  sugar?: number
  satFat?: number
}

export interface Diet {
  tags: string[]
  note?: string
}

export interface SettingsRecord extends Synced {
  goals: Goals
  diet?: Diet
}

/** Calories burned on a day, from a wearable or typed in. id: "<source>-<date>" */
export interface EnergyDay extends Synced {
  date: string
  kcal: number
  active?: number
  source: 'oura' | 'manual'
}

/** A weigh-in. id is the date, so one per day. */
export interface WeighIn extends Synced {
  date: string
  kg: number
}
