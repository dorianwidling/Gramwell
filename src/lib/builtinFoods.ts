import type { Food, Portion } from './types'

/**
 * Plant-based (and vegetarian) ingredients, per 100 g, approximated from USDA FoodData Central
 * and typical product labels for branded staples like pea protein and plant-based mince.
 * name | kcal | protein | carbs | fat | fiber | density g/ml (optional) | portions "label=g;label=g"
 */
const TABLE = `
Egg, whole, raw|143|12.6|0.7|9.5|0|1.03|1 large egg=50;1 medium egg=44;1 XL egg=56
Egg white, raw|52|10.9|0.7|0.2|0|1.03|1 large egg white=33
Egg yolk, raw|322|15.9|3.6|26.5|0|1.03|1 large yolk=17
TVP (textured vegetable protein), dry|333|50|31|1.2|17.5|0.3|1/4 cup=24;1/2 cup=48
Pea protein isolate|400|80|3|7|1|0.4|1 scoop=30
Soy protein isolate|335|88|0|3.4|0|0.4|1 scoop=28
Vital wheat gluten|370|75|14|1.9|0.6|0.5|1/4 cup=30;1 cup=120
Seitan|141|25|6|2|1||1 serving=100
Plant-based mince (soy or pea)|220|20|5|14|3||1 pack=227
Silken tofu|55|4.8|2.9|2.7|0.1|1.0|1 block=350
Smoked tofu|162|17|2|10|1||1 block=200
Plant-based nuggets|230|14|18|11|3||1 nugget=18
Plant-based burger patty|250|19|7|16|3||1 patty=113
Vegan sausage|240|19|9|14|2||1 sausage=70
Vegan meatballs|200|17|9|10|3||1 meatball=25
Falafel|333|13.3|31.8|17.8|4.9||1 falafel=17
Vegetable dumplings (gyoza)|190|6|28|5|2||1 dumpling=20
Edamame, shelled|121|11.9|8.9|5.2|5.2|0.6|1 cup=155
Soybeans, cooked|172|18.2|8.4|9|6|0.7|1 cup=172
Soy milk, unsweetened|33|2.9|1.7|1.6|0.4|1.03|1 cup=243
Pea milk, unsweetened|29|3.3|0|1.9|0|1.03|1 cup=240
Soy yogurt, plain|66|5.5|5|3|0.6|1.05|1 cup=245
Nutritional yeast|325|50|36|4|20|0.2|1 tbsp=5;1/4 cup=15
Hemp seeds, hulled|553|31.6|8.7|48.8|4|0.55|1 tbsp=10;3 tbsp=30
Sunflower seeds|584|20.8|20|51.5|8.6|0.55|1 oz=28
Sesame seeds|573|17.7|23.5|49.7|11.8|0.55|1 tbsp=9
Tahini|595|17|21|54|9.3|1.0|1 tbsp=15
Peanut butter powder|420|47|33|11|7|0.45|2 tbsp=13
Spirulina, dried|290|57.5|23.9|7.7|3.6|0.3|1 tbsp=7
Red lentils, dry|358|24|63|2.2|10.8|0.8|1 cup=192
Split peas, dry|364|23.1|61.6|3.9|22.2|0.8|1 cup=196
Chickpeas, dry|378|20.5|63|6|12.2|0.8|1 cup=200
Black beans, dry|341|21.6|62.4|1.4|15.5|0.8|1 cup=194
Pinto beans, canned, drained|114|7|20|1|5.5|0.7|1 can drained=255
White beans, canned, drained|114|7.4|20|0.4|5|0.7|1 can drained=255
Chickpea pasta, dry|340|20|57|6|9||1 serving=56
Red lentil pasta, dry|321|23|61|2.7|11||1 serving=56
Bulgur, dry|342|12.3|75.9|1.3|12.5|0.75|1 cup=140
Buckwheat groats, dry|343|13.3|71.5|3.4|10|0.75|1 cup=170
Rice noodles, dry|364|6|80|0.6|1.6||1 serving=57
Whole wheat pita|266|9.8|55|2.6|7.4||1 pita=64
Vegetable broth|5|0.2|0.9|0.1|0|1.0|1 cup=240
Miso paste|198|12|26|6|5.4|1.1|1 tbsp=17
Curry powder|325|14|58|14|53|0.4|1 tsp=2
Ginger, fresh|80|1.8|17.8|0.8|2|0.6|1 tbsp grated=6
Green onion|32|1.8|7.3|0.2|2.6|0.4|1 stalk=15
Sriracha|93|1.9|19|0.9|2.2|1.1|1 tsp=6
Vegan mayonnaise|643|0.7|1|71|0|0.92|1 tbsp=13.8
Plant butter|714|0|0|79|0|0.91|1 tbsp=14
Tofu, firm|144|17.3|2.8|8.7|2.3||
Tempeh|192|20.3|7.6|10.8|0||
Greek yogurt, plain, nonfat|59|10.3|3.6|0.4|0|1.05|1 cup=245
Greek yogurt, plain, 2%|73|9.9|3.9|2|0|1.05|1 cup=245
Greek yogurt, plain, whole|97|9|4|5|0|1.05|1 cup=245
Skyr, plain|63|11|4|0.2|0|1.05|
Cottage cheese, 2%|81|10.5|4.8|2.3|0|1.03|1 cup=226
Milk, whole|61|3.2|4.8|3.3|0|1.03|1 cup=244
Milk, 2%|50|3.3|4.8|2|0|1.03|1 cup=244
Milk, skim|34|3.4|5|0.1|0|1.03|1 cup=245
Almond milk, unsweetened|15|0.6|0.3|1.2|0.2|1.0|1 cup=240
Oat milk|48|1|6.6|2.1|0.8|1.03|1 cup=240
Heavy cream|340|2.8|2.7|36|0|0.99|1 tbsp=15
Sour cream|198|2.4|4.6|19.4|0|0.97|1 tbsp=12
Butter|717|0.9|0.1|81|0|0.91|1 tbsp=14;1 tsp=4.7
Cheddar cheese|403|23|3.1|33|0|0.47|1 slice=28
Mozzarella, part skim|254|24|2.8|16|0|0.47|
Parmesan, grated|420|28|13.9|28|0|0.42|1 tbsp=5
Feta|264|14.2|4.1|21.3|0|0.6|
Cream cheese|342|5.9|4.1|34|0|0.97|1 tbsp=14.5
Whey protein powder|380|78|8|5|0|0.4|1 scoop=30
Rolled oats, dry|379|13.2|67.7|6.5|10.1|0.34|1/2 cup=40
Rice, white, dry|365|7.1|80|0.7|1.3|0.85|1 cup=185
Rice, white, cooked|130|2.7|28.2|0.3|0.4|0.79|1 cup=158
Rice, brown, dry|367|7.5|76.2|3.2|3.6|0.85|1 cup=190
Rice, brown, cooked|123|2.7|25.6|1|1.6|0.82|1 cup=195
Quinoa, dry|368|14.1|64.2|6.1|7|0.72|1 cup=170
Quinoa, cooked|120|4.4|21.3|1.9|2.8|0.78|1 cup=185
Pasta, dry|371|13|74.7|1.5|3.2||
Pasta, cooked|158|5.8|30.9|0.9|1.8||1 cup=140
Bread, whole wheat|252|12.4|42.7|3.5|6||1 slice=32
Bread, white|266|8.9|49.4|3.3|2.4||1 slice=28
Sourdough bread|272|10.8|51.9|2.4|2.2||1 slice=50
Tortilla, flour|306|8.2|50.4|7.9|3.5||1 medium tortilla=45
Tortilla, corn|218|5.7|44.6|2.9|6.3||1 tortilla=26
Bagel, plain|257|10|50.5|1.6|2.2||1 bagel=105
All-purpose flour|364|10.3|76.3|1|2.7|0.53|1 cup=125;1 tbsp=7.8
Whole wheat flour|340|13.2|72|2.5|10.7|0.51|1 cup=120
Almond flour|571|21.4|21.4|50|10.7|0.4|1 cup=96
Cornstarch|381|0.3|91.3|0.1|0.9|0.54|1 tbsp=8
Sugar, granulated|387|0|100|0|0|0.85|1 cup=200;1 tbsp=12.5;1 tsp=4.2
Brown sugar|380|0.1|98.1|0|0|0.93|1 cup packed=220;1 tbsp=13.8
Honey|304|0.3|82.4|0|0.2|1.42|1 tbsp=21;1 tsp=7
Maple syrup|260|0|67|0.1|0|1.32|1 tbsp=20
Potato, raw|77|2|17.5|0.1|2.2||1 medium potato=213
Sweet potato, raw|86|1.6|20.1|0.1|3||1 medium=130
Banana|89|1.1|22.8|0.3|2.6||1 medium banana=118;1 large banana=136
Apple|52|0.3|13.8|0.2|2.4||1 medium apple=182
Blueberries|57|0.7|14.5|0.3|2.4|0.6|1 cup=148
Strawberries|32|0.7|7.7|0.3|2|0.6|1 cup=152
Raspberries|52|1.2|11.9|0.7|6.5|0.5|1 cup=123
Orange|47|0.9|11.8|0.1|2.4||1 medium orange=131
Grapes|69|0.7|18.1|0.2|0.9||1 cup=151
Mango|60|0.8|15|0.4|1.6||1 cup=165
Pineapple|50|0.5|13.1|0.1|1.4||1 cup=165
Avocado|160|2|8.5|14.7|6.7||1 avocado=150
Lemon juice|22|0.4|6.9|0.2|0.3|1.03|1 tbsp=15
Lime juice|25|0.4|8.4|0.1|0.4|1.03|1 tbsp=15
Onion|40|1.1|9.3|0.1|1.7|0.6|1 medium onion=110;1 cup chopped=160
Garlic|149|6.4|33.1|0.5|2.1|0.6|1 clove=3
Carrot|41|0.9|9.6|0.2|2.8|0.55|1 medium carrot=61
Celery|16|0.7|3|0.2|1.6|0.5|1 stalk=40
Bell pepper|26|1|6|0.3|2.1|0.5|1 medium pepper=120
Tomato|18|0.9|3.9|0.2|1.2|0.6|1 medium tomato=123
Canned diced tomatoes|24|1.2|4.8|0.2|1.9|1.03|1 can=400
Tomato paste|82|4.3|18.9|0.5|4.1|1.1|1 tbsp=16
Cucumber|15|0.7|3.6|0.1|0.5|0.55|
Spinach, raw|23|2.9|3.6|0.4|2.2|0.13|1 cup=30
Kale, raw|49|4.3|8.8|0.9|3.6|0.2|1 cup=21
Lettuce, romaine|17|1.2|3.3|0.3|2.1|0.2|1 cup=47
Broccoli|34|2.8|6.6|0.4|2.6|0.4|1 cup chopped=91
Cauliflower|25|1.9|5|0.3|2|0.45|1 cup=107
Zucchini|17|1.2|3.1|0.3|1|0.5|1 medium=196
Mushrooms|22|3.1|3.3|0.3|1|0.3|1 cup sliced=70
Green beans|31|1.8|7|0.2|2.7|0.45|1 cup=100
Asparagus|20|2.2|3.9|0.1|2.1||1 spear=16
Peas, frozen|77|5.2|13.6|0.4|4.5|0.6|1 cup=134
Corn kernels|86|3.3|19|1.4|2.7|0.65|1 cup=145
Black beans, canned, drained|91|6|16.6|0.3|6.9|0.7|1 can drained=255
Chickpeas, canned, drained|139|7|22.5|2.6|6.4|0.7|1 can drained=255
Lentils, dry|352|24.6|63.4|1.1|10.7|0.8|1 cup=192
Lentils, cooked|116|9|20.1|0.4|7.9|0.8|1 cup=198
Kidney beans, canned, drained|84|5.2|15.3|0.6|6.2|0.7|
Hummus|166|7.9|14.3|9.6|6|1.0|1 tbsp=15
Peanut butter|588|25|20|50|6|1.08|1 tbsp=16
Almond butter|614|21|18.8|55.5|10.3|1.08|1 tbsp=16
Almonds|579|21.2|21.6|49.9|12.5|0.6|1 oz=28;23 almonds=28
Walnuts|654|15.2|13.7|65.2|6.7|0.43|1 oz=28
Cashews|553|18.2|30.2|43.9|3.3|0.55|1 oz=28
Peanuts|567|25.8|16.1|49.2|8.5|0.6|1 oz=28
Chia seeds|486|16.5|42.1|30.7|34.4|0.65|1 tbsp=12
Flax seeds, ground|534|18.3|28.9|42.2|27.3|0.55|1 tbsp=7
Pumpkin seeds|559|30.2|10.7|49|6|0.55|1 oz=28
Dark chocolate 70-85%|598|7.8|45.9|42.6|10.9||1 square=10
Cocoa powder, unsweetened|228|19.6|57.9|13.7|37|0.4|1 tbsp=5.4
Olive oil|884|0|0|100|0|0.91|1 tbsp=13.5;1 tsp=4.5
Vegetable oil|884|0|0|100|0|0.92|1 tbsp=13.6
Coconut oil|892|0|0|99|0|0.92|1 tbsp=13.6
Mayonnaise|680|1|0.6|75|0|0.92|1 tbsp=13.8
Soy sauce|53|8.1|4.9|0.6|0.8|1.15|1 tbsp=16
Ketchup|101|1|27.4|0.1|0.3|1.15|1 tbsp=17
Mustard, yellow|60|3.7|5.8|3.3|4|1.05|1 tsp=5
Salsa|36|1.5|6.7|0.2|1.9|1.05|1 tbsp=16
Coconut milk, canned|197|2|2.8|21.3|0|0.97|1 can=400
Salt|0|0|0|0|0|1.2|1 tsp=6;1/2 tsp=3
Black pepper|251|10.4|64|3.3|25.3|0.5|1 tsp=2.3
Ground cinnamon|247|4|80.6|1.2|53.1|0.56|1 tsp=2.6
Ground cumin|375|17.8|44.2|22.3|10.5|0.45|1 tsp=2.1
Paprika|282|14.1|54|12.9|34.9|0.46|1 tsp=2.3
Chili powder|282|13.5|49.7|14.3|34.8|0.5|1 tsp=2.7
Dried oregano|265|9|68.9|4.3|42.5|0.2|1 tsp=1
Baking powder|53|0|27.7|0|0.2|0.9|1 tsp=4.6
Baking soda|0|0|0|0|0|1.1|1 tsp=4.6
Vanilla extract|288|0.1|12.7|0.1|0|0.88|1 tsp=4.2
Chocolate chips, semisweet|479|4.2|63.9|30|5.9|0.72|1 cup=170
Raisins|299|3.1|79.2|0.5|3.7|0.68|1 cup=145
Dates, medjool|277|1.8|75|0.2|6.7||1 date=24
Granola|471|10|64|20|5.4|0.5|1/2 cup=60
Corn flakes|357|7.5|84|0.4|3.3|0.12|1 cup=28
Rice cakes|387|8.2|81.5|2.8|4.2||1 cake=9
Popcorn, air popped|387|12.9|77.8|4.5|14.5|0.03|1 cup=8
Coffee, brewed|1|0.1|0|0|0|1.0|1 cup=240
Orange juice|45|0.7|10.4|0.2|0.2|1.04|1 cup=248
Beer, regular|43|0.5|3.6|0|0|1.01|1 can=355
Wine, red|85|0.1|2.6|0|0|0.99|1 glass=150
`

export const BUILTIN_FOODS: Food[] = TABLE.trim()
  .split('\n')
  .map((line, i) => {
    const [name, kcal, protein, carbs, fat, fiber, density, portionsRaw] = line.split('|')
    const portions: Portion[] = (portionsRaw ?? '')
      .split(';')
      .filter(Boolean)
      .map((p) => {
        const [label, g] = p.split('=')
        return { label, grams: Number(g) }
      })
      .filter((p) => p.grams > 0)
    return {
      id: `builtin-${i}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      name,
      per100: { kcal: +kcal, protein: +protein, carbs: +carbs, fat: +fat, fiber: +fiber || 0 },
      density: density ? +density : undefined,
      portions,
      source: 'builtin' as const,
      updatedAt: 0,
    }
  })

/** Sugars and saturated fat per 100 g (USDA approximations): "sugar/satFat" */
const EXTRA: Record<string, string> = {
  'Egg, whole, raw': '0.4/3.1', 'Egg white, raw': '0.7/0', 'Egg yolk, raw': '0.6/9.6',
  'Chicken breast, raw, skinless': '0/0.6', 'Chicken breast, cooked, skinless': '0/1', 'Chicken thigh, raw, skinless': '0/1',
  'Chicken thigh, cooked, skinless': '0/2.3', 'Ground beef 90% lean, raw': '0/4', 'Ground beef 85% lean, raw': '0/5.8',
  'Ground beef 80% lean, raw': '0/7.6', 'Beef sirloin steak, raw': '0/3', 'Ground turkey 93% lean, raw': '0/2.2',
  'Pork tenderloin, raw': '0/1.2', 'Bacon, raw': '1/13.7', 'Ham, sliced': '0/1.2', 'Salmon, Atlantic, raw': '0/3.1',
  'Cod, raw': '0/0.1', 'Shrimp, raw': '0/0.1', 'Tuna, canned in water, drained': '0/0.2', 'Tofu, firm': '0.6/1.3',
  'Tempeh': '0/2.5', 'Greek yogurt, plain, nonfat': '3.2/0.1', 'Greek yogurt, plain, 2%': '3.5/1.3',
  'Greek yogurt, plain, whole': '4/3.2', 'Skyr, plain': '3.6/0.1', 'Cottage cheese, 2%': '4.1/1.3',
  'Milk, whole': '5/1.9', 'Milk, 2%': '5/1.3', 'Milk, skim': '5/0.1', 'Almond milk, unsweetened': '0/0.1',
  'Oat milk': '4/0.2', 'Heavy cream': '2.9/23', 'Sour cream': '3.4/10.1', 'Butter': '0.1/51', 'Cheddar cheese': '0.3/19',
  'Mozzarella, part skim': '1.1/10', 'Parmesan, grated': '0.1/17', 'Feta': '4.1/15', 'Cream cheese': '3.2/20',
  'Whey protein powder': '5/2.5', 'Rolled oats, dry': '1/1.1', 'Rice, white, dry': '0.1/0.2', 'Rice, white, cooked': '0.1/0.1',
  'Rice, brown, dry': '0.9/0.6', 'Rice, brown, cooked': '0.2/0.3', 'Quinoa, dry': '0/0.7', 'Quinoa, cooked': '0.9/0.2',
  'Pasta, dry': '2.7/0.3', 'Pasta, cooked': '0.6/0.2', 'Bread, whole wheat': '5.6/0.7', 'Bread, white': '5.7/0.7',
  'Sourdough bread': '2.3/0.5', 'Tortilla, flour': '3.7/3.1', 'Tortilla, corn': '0.9/0.4', 'Bagel, plain': '6/0.5',
  'All-purpose flour': '0.3/0.2', 'Whole wheat flour': '0.4/0.4', 'Almond flour': '3.6/3.6', 'Cornstarch': '0/0',
  'Sugar, granulated': '100/0', 'Brown sugar': '97/0', 'Honey': '82/0', 'Maple syrup': '60/0', 'Potato, raw': '0.8/0',
  'Sweet potato, raw': '4.2/0', 'Banana': '12.2/0.1', 'Apple': '10.4/0', 'Blueberries': '10/0', 'Strawberries': '4.9/0',
  'Raspberries': '4.4/0', 'Orange': '9.4/0', 'Grapes': '15.5/0.1', 'Mango': '13.7/0.1', 'Pineapple': '9.9/0',
  'Avocado': '0.7/2.1', 'Lemon juice': '2.5/0', 'Lime juice': '1.7/0', 'Onion': '4.2/0', 'Garlic': '1/0.1',
  'Carrot': '4.7/0', 'Celery': '1.3/0', 'Bell pepper': '4.2/0', 'Tomato': '2.6/0', 'Canned diced tomatoes': '3.5/0',
  'Tomato paste': '12.2/0.1', 'Cucumber': '1.7/0', 'Spinach, raw': '0.4/0.1', 'Kale, raw': '2.3/0.1', 'Lettuce, romaine': '1.2/0',
  'Broccoli': '1.7/0', 'Cauliflower': '1.9/0.1', 'Zucchini': '2.5/0.1', 'Mushrooms': '2/0', 'Green beans': '3.3/0',
  'Asparagus': '1.9/0', 'Peas, frozen': '5.7/0.1', 'Corn kernels': '6.3/0.3', 'Black beans, canned, drained': '0.3/0.1',
  'Chickpeas, canned, drained': '4.8/0.3', 'Lentils, dry': '2/0.2', 'Lentils, cooked': '1.8/0.1',
  'Kidney beans, canned, drained': '2.3/0.1', 'Hummus': '0.3/1.4', 'Peanut butter': '9/10', 'Almond butter': '4.4/4.2',
  'Almonds': '4.4/3.8', 'Walnuts': '2.6/6.1', 'Cashews': '5.9/7.8', 'Peanuts': '4/6.3', 'Chia seeds': '0/3.3',
  'Flax seeds, ground': '1.6/3.7', 'Pumpkin seeds': '1.4/8.7', 'Dark chocolate 70-85%': '24/24.5', 'Cocoa powder, unsweetened': '1.8/8.1',
  'Olive oil': '0/13.8', 'Vegetable oil': '0/7.4', 'Coconut oil': '0/82.5', 'Mayonnaise': '0.6/11.7', 'Soy sauce': '0.4/0.1',
  'Ketchup': '22.8/0', 'Mustard, yellow': '0.9/0.2', 'Salsa': '4/0', 'Chicken broth': '0.2/0.1', 'Coconut milk, canned': '3.3/18.9',
  'Salt': '0/0', 'Black pepper': '0.6/1.4', 'Ground cinnamon': '2.2/0.3', 'Ground cumin': '2.3/1.5', 'Paprika': '10.3/2.1',
  'Chili powder': '7.2/2.5', 'Dried oregano': '4.1/1.6', 'Baking powder': '0/0', 'Baking soda': '0/0', 'Vanilla extract': '12.7/0',
  'Chocolate chips, semisweet': '54.5/17.8', 'Raisins': '59/0.1', 'Dates, medjool': '66.5/0', 'Granola': '24/4',
  'Corn flakes': '9.5/0.1', 'Rice cakes': '0.9/0.6', 'Popcorn, air popped': '0.9/0.6', 'Coffee, brewed': '0/0',
  'Orange juice': '8.4/0', 'Beer, regular': '0/0', 'Wine, red': '0.6/0',
  'TVP (textured vegetable protein), dry': '16/0.2', 'Pea protein isolate': '0/1.5', 'Soy protein isolate': '0/0.4',
  'Vital wheat gluten': '0/0.3', 'Seitan': '0/0.3', 'Plant-based mince (soy or pea)': '1/5', 'Silken tofu': '1.3/0.4',
  'Smoked tofu': '1/1.5', 'Edamame, shelled': '2.2/0.6', 'Soybeans, cooked': '3/1.3', 'Soy milk, unsweetened': '0.4/0.2',
  'Pea milk, unsweetened': '0/0.2', 'Soy yogurt, plain': '1/0.5', 'Nutritional yeast': '0/0.5', 'Hemp seeds, hulled': '1.5/4.6',
  'Sunflower seeds': '2.6/4.5', 'Sesame seeds': '0.3/7', 'Tahini': '0.5/7.5', 'Peanut butter powder': '14/2',
  'Spirulina, dried': '3.1/2.6', 'Red lentils, dry': '1.4/0.3', 'Split peas, dry': '8.7/0.5', 'Chickpeas, dry': '10.7/0.6',
  'Black beans, dry': '2.1/0.4', 'Pinto beans, canned, drained': '0.3/0.2', 'White beans, canned, drained': '0.3/0.1',
  'Chickpea pasta, dry': '7/0.5', 'Red lentil pasta, dry': '2/0.4', 'Bulgur, dry': '0.4/0.2', 'Buckwheat groats, dry': '0/0.7',
  'Rice noodles, dry': '0.1/0.2', 'Whole wheat pita': '0.8/0.4', 'Vegetable broth': '0.4/0', 'Miso paste': '6.2/1',
  'Curry powder': '2.8/2.2', 'Ginger, fresh': '1.7/0.2', 'Green onion': '2.3/0', 'Sriracha': '15/0.1', 'Vegan mayonnaise': '0.5/6',
  'Plant butter': '0/22',
}
for (const f of BUILTIN_FOODS) {
  const e = EXTRA[f.name]
  if (!e) continue
  const [sugar, satFat] = e.split('/').map(Number)
  f.per100.sugar = sugar
  f.per100.satFat = satFat
}
