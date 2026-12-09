// Gramwell's built-in vegan recipes. Every ingredient is a built-in food, weighed raw in grams,
// so the numbers come straight from the food database. Serving = whole batch ÷ servings.
import { BUILTIN_FOODS } from './builtinFoods'
import { aminoOfIngredients, type Amino } from './plant'
import { isPlantBased } from './plantRules'
import { recipePer100, rawWeight } from './nutrition'
import type { Macros, RecipeIngredient } from './types'

type Raw = {
  name: string
  kind: 'quick' | 'nice'
  minutes: number
  servings: number
  emoji: string
  /** included in the free tier */
  free?: boolean
  ingredients: [string, number][]
  steps: string[]
}

const RAW: Raw[] = [
  // ---------- Quick and easy ----------
  {
    name: 'Protein overnight oats', kind: 'quick', minutes: 5, servings: 1, emoji: '🥣', free: true,
    ingredients: [['Rolled oats, dry', 50], ['Soy milk, unsweetened', 200], ['Pea protein isolate', 25], ['Chia seeds', 12], ['Blueberries', 75]],
    steps: ['Stir the oats, soy milk, protein powder and chia together in a jar.', 'Refrigerate overnight (or at least 2 hours).', 'Top with blueberries.'],
  },
  {
    name: 'Loaded tofu scramble on toast', kind: 'quick', minutes: 12, servings: 1, emoji: '🍳', free: true,
    ingredients: [['Tofu, firm', 180], ['Nutritional yeast', 10], ['Spinach, raw', 30], ['Onion', 40], ['Olive oil', 5], ['Bread, whole wheat', 64]],
    steps: ['Soften the onion in the oil for 3 minutes.', 'Crumble in the tofu, add nutritional yeast, a pinch of salt and pepper, and cook 4 minutes.', 'Wilt in the spinach and serve on toast.'],
  },
  {
    name: 'Chocolate peanut protein smoothie', kind: 'quick', minutes: 3, servings: 1, emoji: '🥤', free: true,
    ingredients: [['Soy milk, unsweetened', 300], ['Pea protein isolate', 30], ['Banana', 118], ['Peanut butter powder', 13], ['Cocoa powder, unsweetened', 5], ['Spinach, raw', 30]],
    steps: ['Blend everything with a few ice cubes until smooth.'],
  },
  {
    name: 'Soy yogurt protein bowl', kind: 'quick', minutes: 3, servings: 1, emoji: '🫐', free: true,
    ingredients: [['Soy yogurt, plain', 200], ['Pea protein isolate', 15], ['Granola', 30], ['Raspberries', 60], ['Hemp seeds, hulled', 10]],
    steps: ['Whisk the protein powder into the yogurt.', 'Top with granola, raspberries and hemp seeds.'],
  },
  {
    name: 'Teriyaki tofu rice bowl', kind: 'quick', minutes: 15, servings: 2, emoji: '🍚', free: true,
    ingredients: [['Tofu, firm', 400], ['Soy sauce', 40], ['Maple syrup', 20], ['Ginger, fresh', 6], ['Cornstarch', 8], ['Rice, brown, cooked', 300], ['Broccoli', 200], ['Edamame, shelled', 100], ['Sesame seeds', 6]],
    steps: ['Cube the tofu, toss in cornstarch and pan-fry until golden.', 'Steam the broccoli and edamame.', 'Simmer soy sauce, maple and grated ginger for 1 minute, then toss with the tofu.', 'Serve over rice with sesame seeds.'],
  },
  {
    name: 'TVP taco bowls', kind: 'quick', minutes: 15, servings: 2, emoji: '🌮', free: true,
    ingredients: [['TVP (textured vegetable protein), dry', 60], ['Black beans, canned, drained', 200], ['Rice, brown, cooked', 300], ['Salsa', 120], ['Corn kernels', 80], ['Avocado', 75], ['Chili powder', 4], ['Ground cumin', 2], ['Lime juice', 15]],
    steps: ['Pour 120 ml boiling water over the TVP with the spices and a splash of soy sauce; rest 5 minutes.', 'Warm the beans and corn.', 'Build bowls: rice, beans, TVP, corn, salsa, avocado and lime.'],
  },
  {
    name: 'Peanut tofu noodles', kind: 'quick', minutes: 15, servings: 2, emoji: '🍜', free: true,
    ingredients: [['Tofu, firm', 300], ['Rice noodles, dry', 120], ['Peanut butter', 32], ['Soy sauce', 32], ['Lime juice', 15], ['Broccoli', 200], ['Sriracha', 6]],
    steps: ['Cook the noodles; steam the broccoli for the last 3 minutes.', 'Pan-fry the tofu cubes until crisp.', 'Whisk peanut butter, soy sauce, lime, sriracha and 3 tbsp hot water.', 'Toss everything in the sauce.'],
  },
  {
    name: 'Red lentil pasta marinara', kind: 'quick', minutes: 12, servings: 2, emoji: '🍝', free: true,
    ingredients: [['Red lentil pasta, dry', 160], ['Canned diced tomatoes', 400], ['Garlic', 9], ['Olive oil', 10], ['Spinach, raw', 60], ['Nutritional yeast', 10]],
    steps: ['Cook the pasta.', 'Sizzle the garlic in the oil, add tomatoes and simmer 8 minutes.', 'Stir in spinach and the pasta; finish with nutritional yeast.'],
  },
  {
    name: 'Tofu breakfast burritos', kind: 'quick', minutes: 15, servings: 2, emoji: '🌯', free: true,
    ingredients: [['Tofu, firm', 250], ['Black beans, canned, drained', 120], ['Tortilla, flour', 140], ['Salsa', 60], ['Nutritional yeast', 10], ['Bell pepper', 60], ['Avocado', 50]],
    steps: ['Scramble the tofu with the pepper and nutritional yeast.', 'Warm the beans.', 'Fill the tortillas with tofu, beans, salsa and avocado, then roll.'],
  },
  {
    name: 'Edamame quinoa crunch salad', kind: 'quick', minutes: 10, servings: 2, emoji: '🥗', free: true,
    ingredients: [['Edamame, shelled', 300], ['Quinoa, cooked', 300], ['Bell pepper', 120], ['Cucumber', 100], ['Soy sauce', 16], ['Sesame seeds', 9], ['Lime juice', 15]],
    steps: ['Thaw the edamame under hot water.', 'Dice the pepper and cucumber.', 'Toss everything with soy sauce, lime and sesame.'],
  },
  {
    name: 'Seitan & broccoli stir-fry', kind: 'quick', minutes: 15, servings: 2, emoji: '🥢',
    ingredients: [['Seitan', 250], ['Broccoli', 200], ['Bell pepper', 120], ['Soy sauce', 32], ['Ginger, fresh', 6], ['Garlic', 6], ['Vegetable oil', 10], ['Rice, white, cooked', 316]],
    steps: ['Slice the seitan thinly and sear in a hot pan.', 'Add broccoli, pepper, garlic and ginger; stir-fry 4 minutes.', 'Add soy sauce and a splash of water; serve over rice.'],
  },
  {
    name: 'Tempeh hummus wrap', kind: 'quick', minutes: 10, servings: 1, emoji: '🫓',
    ingredients: [['Whole wheat pita', 64], ['Hummus', 60], ['Tempeh', 100], ['Spinach, raw', 30], ['Tomato', 60], ['Cucumber', 50]],
    steps: ['Slice and pan-fry the tempeh with a splash of soy sauce.', 'Spread hummus in the pita and fill with tempeh and veg.'],
  },
  {
    name: 'Tempeh BLT', kind: 'quick', minutes: 10, servings: 1, emoji: '🥪',
    ingredients: [['Tempeh', 100], ['Soy sauce', 8], ['Maple syrup', 5], ['Paprika', 1], ['Sourdough bread', 100], ['Lettuce, romaine', 30], ['Tomato', 80], ['Vegan mayonnaise', 14]],
    steps: ['Slice the tempeh thin; fry with soy sauce, maple and paprika until sticky.', 'Toast the bread, spread with mayo and stack with lettuce and tomato.'],
  },
  {
    name: 'Chickpea "tuna" sandwiches', kind: 'quick', minutes: 8, servings: 2, emoji: '🥪',
    ingredients: [['Chickpeas, canned, drained', 255], ['Hemp seeds, hulled', 20], ['Vegan mayonnaise', 28], ['Celery', 40], ['Lemon juice', 10], ['Mustard, yellow', 5], ['Bread, whole wheat', 128], ['Lettuce, romaine', 30]],
    steps: ['Mash the chickpeas roughly.', 'Mix in hemp, mayo, diced celery, lemon and mustard.', 'Pile onto bread with lettuce.'],
  },
  {
    name: 'Black bean quesadillas', kind: 'quick', minutes: 12, servings: 2, emoji: '🫔',
    ingredients: [['Tortilla, flour', 180], ['Black beans, canned, drained', 255], ['Nutritional yeast', 15], ['Salsa', 64], ['Spinach, raw', 30], ['Corn kernels', 75]],
    steps: ['Mash the beans with the nutritional yeast and half the salsa.', 'Spread on tortillas with spinach and corn, fold, and crisp in a dry pan 2 minutes a side.'],
  },
  {
    name: 'Chocolate silken tofu pudding', kind: 'quick', minutes: 5, servings: 2, emoji: '🍫',
    ingredients: [['Silken tofu', 350], ['Cocoa powder, unsweetened', 15], ['Maple syrup', 40], ['Vanilla extract', 4], ['Soy protein isolate', 20]],
    steps: ['Blend everything until silky.', 'Chill 30 minutes if you can wait.'],
  },
  {
    name: 'Edamame snack bowl', kind: 'quick', minutes: 4, servings: 1, emoji: '🫛',
    ingredients: [['Edamame, shelled', 155], ['Soy sauce', 5], ['Sesame seeds', 5]],
    steps: ['Microwave the edamame 2 minutes.', 'Toss with soy sauce and sesame.'],
  },
  {
    name: 'Chickpea spinach curry', kind: 'quick', minutes: 20, servings: 3, emoji: '🍛',
    ingredients: [['Chickpeas, canned, drained', 510], ['Coconut milk, canned', 200], ['Canned diced tomatoes', 400], ['Spinach, raw', 120], ['Onion', 110], ['Curry powder', 8], ['Garlic', 9], ['Rice, white, cooked', 450]],
    steps: ['Soften onion and garlic, add curry powder for 30 seconds.', 'Add tomatoes, coconut milk and chickpeas; simmer 10 minutes.', 'Stir in spinach and serve with rice.'],
  },
  {
    name: 'Peanut butter hemp toast', kind: 'quick', minutes: 3, servings: 1, emoji: '🍞',
    ingredients: [['Bread, whole wheat', 64], ['Peanut butter', 32], ['Banana', 60], ['Hemp seeds, hulled', 10]],
    steps: ['Toast, spread, slice banana on top and sprinkle with hemp.'],
  },
  {
    name: 'Red lentil dal', kind: 'quick', minutes: 25, servings: 3, emoji: '🍲',
    ingredients: [['Red lentils, dry', 200], ['Coconut milk, canned', 100], ['Canned diced tomatoes', 400], ['Onion', 110], ['Garlic', 9], ['Ginger, fresh', 6], ['Curry powder', 6], ['Vegetable broth', 480], ['Rice, brown, cooked', 450]],
    steps: ['Soften onion, garlic and ginger; add curry powder.', 'Add lentils, tomatoes and broth; simmer 18 minutes until creamy.', 'Stir in coconut milk and serve with rice.'],
  },

  // ---------- Something nicer ----------
  {
    name: 'Lentil bolognese', kind: 'nice', minutes: 45, servings: 4, emoji: '🍝', free: true,
    ingredients: [['Lentils, dry', 200], ['Plant-based mince (soy or pea)', 250], ['Canned diced tomatoes', 800], ['Tomato paste', 32], ['Onion', 110], ['Carrot', 120], ['Celery', 80], ['Garlic', 12], ['Olive oil', 15], ['Wine, red', 150], ['Dried oregano', 2], ['Pasta, dry', 320]],
    steps: ['Soften diced onion, carrot and celery in the oil for 8 minutes.', 'Brown the mince with the garlic, then add wine and let it bubble off.', 'Add lentils, tomatoes, paste, oregano and 400 ml water; simmer 30 minutes.', 'Toss with the cooked pasta.'],
  },
  {
    name: 'Seitan steaks, mushroom gravy & mash', kind: 'nice', minutes: 60, servings: 4, emoji: '🥩',
    ingredients: [['Vital wheat gluten', 240], ['Nutritional yeast', 20], ['Soy sauce', 32], ['Vegetable broth', 240], ['Mushrooms', 300], ['Potato, raw', 800], ['Soy milk, unsweetened', 120], ['Plant butter', 28], ['Onion', 110], ['Garlic', 9], ['Olive oil', 15], ['Green beans', 400]],
    steps: ['Mix gluten and nutritional yeast; add 180 ml broth and half the soy sauce, knead 2 minutes and shape 4 steaks.', 'Simmer the steaks in the rest of the broth plus water for 30 minutes, then sear.', 'Boil and mash the potatoes with soy milk and plant butter.', 'Fry onion, garlic and mushrooms, add remaining soy sauce and a splash of the cooking broth for gravy. Serve with green beans.'],
  },
  {
    name: 'Tempeh tikka masala', kind: 'nice', minutes: 40, servings: 4, emoji: '🍛',
    ingredients: [['Tempeh', 400], ['Soy yogurt, plain', 200], ['Coconut milk, canned', 200], ['Canned diced tomatoes', 400], ['Tomato paste', 32], ['Onion', 160], ['Garlic', 12], ['Ginger, fresh', 12], ['Curry powder', 12], ['Rice, white, cooked', 600]],
    steps: ['Marinate tempeh cubes in half the yogurt and half the curry powder for 10 minutes.', 'Roast or pan-fry until charred.', 'Cook onion, garlic and ginger; add remaining spice, paste, tomatoes and coconut milk; simmer 15 minutes.', 'Stir in tempeh and the rest of the yogurt. Serve with rice.'],
  },
  {
    name: 'Sweet potato & black bean enchiladas', kind: 'nice', minutes: 50, servings: 4, emoji: '🫔',
    ingredients: [['Black beans, canned, drained', 510], ['Sweet potato, raw', 400], ['TVP (textured vegetable protein), dry', 60], ['Tortilla, corn', 208], ['Salsa', 250], ['Onion', 110], ['Ground cumin', 4], ['Chili powder', 6], ['Avocado', 150], ['Nutritional yeast', 20]],
    steps: ['Roast cubed sweet potato at 220°C for 20 minutes.', 'Rehydrate TVP in 120 ml hot water with the spices; fry with onion.', 'Mix with beans and sweet potato, roll into tortillas, top with salsa and nutritional yeast.', 'Bake 15 minutes; serve with avocado.'],
  },
  {
    name: 'Creamy white bean & mushroom stroganoff', kind: 'nice', minutes: 30, servings: 3, emoji: '🍄',
    ingredients: [['White beans, canned, drained', 510], ['Mushrooms', 400], ['Onion', 110], ['Garlic', 9], ['Soy yogurt, plain', 150], ['Vegetable broth', 240], ['Pasta, dry', 240], ['Olive oil', 15], ['Paprika', 4]],
    steps: ['Brown the mushrooms hard in the oil, then add onion and garlic.', 'Add paprika, broth and beans; simmer 8 minutes.', 'Off the heat, stir in the yogurt. Serve over pasta.'],
  },
  {
    name: 'Crispy tofu with peanut satay & greens', kind: 'nice', minutes: 35, servings: 3, emoji: '🥜',
    ingredients: [['Tofu, firm', 450], ['Cornstarch', 16], ['Peanut butter', 48], ['Soy sauce', 32], ['Lime juice', 15], ['Maple syrup', 20], ['Coconut milk, canned', 100], ['Rice, brown, cooked', 450], ['Kale, raw', 100], ['Vegetable oil', 15]],
    steps: ['Press the tofu, cut into slabs, coat in cornstarch and fry until crisp.', 'Warm peanut butter, soy, lime, maple and coconut milk into a sauce.', 'Wilt the kale. Serve tofu on rice and greens with satay.'],
  },
  {
    name: 'Moroccan chickpea & lentil stew', kind: 'nice', minutes: 45, servings: 4, emoji: '🍲',
    ingredients: [['Chickpeas, canned, drained', 510], ['Lentils, dry', 150], ['Canned diced tomatoes', 800], ['Onion', 160], ['Carrot', 180], ['Garlic', 12], ['Ground cumin', 4], ['Ground cinnamon', 2], ['Paprika', 4], ['Vegetable broth', 960], ['Olive oil', 15], ['Spinach, raw', 120], ['Bulgur, dry', 200], ['Raisins', 40]],
    steps: ['Soften onion, carrot and garlic; add the spices.', 'Add lentils, tomatoes and broth; simmer 25 minutes.', 'Add chickpeas, raisins and spinach for 5 minutes.', 'Serve over bulgur cooked in 400 ml water.'],
  },
  {
    name: "Lentil & TVP shepherd's pie", kind: 'nice', minutes: 60, servings: 5, emoji: '🥧',
    ingredients: [['Lentils, dry', 200], ['TVP (textured vegetable protein), dry', 80], ['Onion', 160], ['Carrot', 200], ['Peas, frozen', 150], ['Tomato paste', 48], ['Vegetable broth', 480], ['Soy sauce', 16], ['Potato, raw', 1200], ['Soy milk, unsweetened', 150], ['Plant butter', 30], ['Olive oil', 15]],
    steps: ['Simmer the lentils in the broth for 20 minutes.', 'Fry onion and carrot, add TVP, paste, soy sauce, lentils and peas; add water until saucy.', 'Mash the potatoes with soy milk and plant butter.', 'Top the filling with mash and bake at 200°C for 20 minutes.'],
  },
  {
    name: 'Miso-glazed tofu with sesame greens', kind: 'nice', minutes: 30, servings: 2, emoji: '🍱',
    ingredients: [['Tofu, firm', 400], ['Miso paste', 34], ['Maple syrup', 20], ['Rice, brown, cooked', 300], ['Edamame, shelled', 150], ['Kale, raw', 100], ['Sesame seeds', 9], ['Ginger, fresh', 6], ['Vegetable oil', 10]],
    steps: ['Whisk miso, maple, ginger and 1 tbsp water.', 'Sear tofu slabs, brush with the glaze and grill until caramelised.', 'Stir-fry kale and edamame with sesame. Serve with rice.'],
  },
  {
    name: 'TVP & quinoa stuffed peppers', kind: 'nice', minutes: 50, servings: 4, emoji: '🫑',
    ingredients: [['Bell pepper', 480], ['TVP (textured vegetable protein), dry', 80], ['Quinoa, dry', 150], ['Black beans, canned, drained', 255], ['Canned diced tomatoes', 400], ['Onion', 110], ['Ground cumin', 4], ['Chili powder', 4], ['Nutritional yeast', 20]],
    steps: ['Cook the quinoa.', 'Rehydrate TVP in 160 ml hot water; fry with onion and spices.', 'Mix with quinoa, beans and tomatoes; stuff the halved peppers.', 'Top with nutritional yeast and bake at 200°C for 25 minutes.'],
  },
  {
    name: 'Seitan gyros with garlic yogurt', kind: 'nice', minutes: 30, servings: 4, emoji: '🥙',
    ingredients: [['Seitan', 400], ['Whole wheat pita', 256], ['Soy yogurt, plain', 200], ['Cucumber', 150], ['Garlic', 6], ['Lemon juice', 15], ['Tomato', 200], ['Onion', 80], ['Paprika', 4], ['Dried oregano', 2], ['Olive oil', 15]],
    steps: ['Slice seitan thin, toss with oil, paprika and oregano and fry until crisp at the edges.', 'Grate cucumber into the yogurt with garlic and lemon.', 'Fill warm pitas with seitan, tomato, onion and sauce.'],
  },
  {
    name: 'Tofu pad thai', kind: 'nice', minutes: 30, servings: 2, emoji: '🍜',
    ingredients: [['Tofu, firm', 300], ['Rice noodles, dry', 150], ['Peanuts', 30], ['Soy sauce', 32], ['Lime juice', 30], ['Maple syrup', 20], ['Bell pepper', 120], ['Green onion', 30], ['Edamame, shelled', 100], ['Sriracha', 6]],
    steps: ['Soak the noodles in hot water for 8 minutes.', 'Fry the tofu until golden; add pepper and edamame.', 'Add noodles with soy sauce, lime, maple and sriracha; toss 2 minutes.', 'Finish with green onion and crushed peanuts.'],
  },
]

export interface LibraryRecipe {
  id: string
  name: string
  kind: 'quick' | 'nice'
  minutes: number
  servings: number
  emoji: string
  free: boolean
  ingredients: RecipeIngredient[]
  steps: string[]
  per100: Macros
  totalGrams: number
  servingGrams: number
  perServing: Macros
  amino: Amino | null
  /** every ingredient is plant-based (checked from the ingredients, not the name, so "Seitan steaks" counts) */
  plantBased: boolean
}

const byName = new Map(BUILTIN_FOODS.map((f) => [f.name, f]))

export const LIBRARY: LibraryRecipe[] = RAW.map((r) => {
  const ingredients: RecipeIngredient[] = r.ingredients
    .filter(([name, g]) => g > 0 && byName.has(name))
    .map(([name, grams], i) => {
      const f = byName.get(name)!
      return { key: String(i), name, grams, per100: f.per100, foodId: f.id }
    })
  const per100 = recipePer100({ ingredients })
  const totalGrams = rawWeight(ingredients)
  const servingGrams = Math.round(totalGrams / r.servings)
  const f = servingGrams / 100
  const perServing = Object.fromEntries(Object.entries(per100).map(([k, v]) => [k, (v as number) * f])) as unknown as Macros
  const id = 'lib-' + r.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  return { id, name: r.name, kind: r.kind, minutes: r.minutes, servings: r.servings, emoji: r.emoji, free: !!r.free, ingredients, steps: r.steps, per100, totalGrams, servingGrams, perServing, amino: aminoOfIngredients(ingredients), plantBased: ingredients.every((i) => isPlantBased(i.name)) }
})

/** Ingredient names that aren't in the food database (checked by `npm run check:recipes`). */
export const MISSING = RAW.flatMap((r) => r.ingredients.filter(([n, g]) => g > 0 && !byName.has(n)).map(([n]) => `${r.name}: ${n}`))

export const libraryById = (id: string) => LIBRARY.find((r) => r.id === id)
