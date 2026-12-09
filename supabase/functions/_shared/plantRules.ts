// Gramwell is a plant-based app: nothing it suggests may contain meat, poultry, fish or seafood,
// and nothing with eggs, dairy or honey unless the person said they're vegetarian.
//
// This file has no imports so the same code runs in the app and in the Supabase functions.
// supabase/functions/_shared/plantRules.ts must stay an exact copy: `npm test` fails if they drift.

/** Meat, poultry, fish, seafood and other animal-flesh products, by name. */
const ANIMAL_FLESH =
  /\b(meats?|chicken|hen|poultry|turkey|duck|goose|quail|beef|steaks?|veal|brisket|sirloin|ribeye|pork|hams?|bacon|prosciutto|pancetta|salami|pepperoni|chorizo|sausages?|hot ?dogs?|frankfurters?|bratwurst|jerky|lamb|mutton|goat|venison|bison|elk|rabbit|liver|offal|gelatine?|lard|tallow|fish|salmon|tuna|cod|haddock|halibut|tilapia|trout|sardines?|anchov(y|ies)|mackerel|herring|pollock|catfish|swordfish|sea ?bass|snapper|shrimps?|prawns?|crabs?|lobsters?|clams?|mussels?|oysters?|scallops?|squid|calamari|octopus|caviar|roe|seafood|surimi|broth|stock)\b/i

/** Eggs, dairy and honey: fine for vegetarians, not for vegans. */
const EGG_DAIRY_HONEY =
  /\b(eggs?|egg whites?|egg yolks?|yolks?|omelett?e?s?|frittata|milk|buttermilk|butter|ghee|cream|cheeses?|cheddar|mozzarella|parmesan|feta|ricotta|halloumi|paneer|brie|gouda|quark|yog(h)?urts?|skyr|kefir|whey|casein|honey|mayo|mayonnaise|custard)\b/i

/** Says outright that the whole food is plant-based ("Vegan sausage", "Plant-based burger", "Beyond Burger"). */
const PLANT_QUALIFIER = /\b(vegan|plant[- ]?based|plant|beyond|impossible|chick'?n|no[- ]?chicken)\b/i
/** Says the food has no meat or fish, but may still have eggs or dairy ("Vegetarian lasagne"). */
const NO_MEAT_QUALIFIER = /\b(vegetarian|meatless|meat[- ]?free|fishless|quorn)\b/i

/** Plant foods whose names borrow an animal word ("Oat milk", "Peanut butter", "Vegetable broth", "Cream of tartar"). */
const PLANT_PHRASES =
  /\b(?:(?:oat|soy|soya|almond|cashew|coconut|rice|pea|hemp|peanut|macadamia|hazelnut|pistachio|flax|sunflower|pumpkin seed|seed|nut|cocoa|shea|apple|plant)\s+(?:milk|butter|yog(?:h)?urts?|cream|cheeses?|mayo(?:nnaise)?|kefir)|(?:vegetable|veggie|mushroom|miso|kombu|dashi kombu)\s+(?:broth|stock)|(?:seitan|tofu|tempeh|tvp|soy|soya|chickpea|lentil|bean|jackfruit|mushroom|cauliflower|carrot|eggplant|aubergine|banana blossom|king oyster)\s+["'“”‘’]?(?:steaks?|tuna|chicken|bacon|sausages?|burgers?|nuggets?|meatballs?|jerky|fish|crab|scallops?|wings?|ham|pork|beef|turkey|salmon|shrimps?|prawns?|calamari)|cream of tartar|butter beans?|peanut butter powder)\b/gi

function clean(name: string): string {
  return name.replace(/^≈\s*/, '').trim()
}

/** True for meat, poultry, fish and seafood. Never suggested to anyone in Gramwell. */
export function isAnimalFlesh(name: string): boolean {
  const n = clean(name)
  if (PLANT_QUALIFIER.test(n) || NO_MEAT_QUALIFIER.test(n)) return false
  return ANIMAL_FLESH.test(n.replace(PLANT_PHRASES, ' '))
}

/** True when the name has no animal products at all, as far as we can tell from the name. */
export function isPlantBased(name: string): boolean {
  const n = clean(name)
  if (PLANT_QUALIFIER.test(n)) return true
  const rest = n.replace(PLANT_PHRASES, ' ')
  return !isAnimalFlesh(n) && !EGG_DAIRY_HONEY.test(rest)
}

/** Whether the person said they eat eggs and dairy. Anyone else gets strictly plant-based suggestions. */
export function eatsEggsAndDairy(dietTags: readonly string[] | string | undefined): boolean {
  if (!dietTags) return false
  const text = typeof dietTags === 'string' ? dietTags : dietTags.join(', ')
  if (/\bvegan\b/i.test(text)) return false
  return /\bvegetarian\b/i.test(text)
}

/** Whether Gramwell may suggest this food to someone with these diet tags. */
export function canSuggest(name: string, dietTags: readonly string[] | string | undefined): boolean {
  if (isAnimalFlesh(name)) return false
  return eatsEggsAndDairy(dietTags) || isPlantBased(name)
}
