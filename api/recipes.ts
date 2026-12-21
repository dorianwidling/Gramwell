// gramwell.app/recipes and gramwell.app/recipes/<slug> (vercel.json rewrites both here), plus /recipes/sitemap.xml.
// Reads published recipes from Supabase with the public key and renders plain HTML, so pages are fast on phones,
// readable by Google (Recipe rich results) and need no JavaScript. Recipes are published through the `recipes`
// Edge Function; see RECIPES-API.md. Pages are cached by Vercel for a minute, so a new recipe shows up within ~60 s.

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || 'https://fsqjsjowifgstdvwxdfh.supabase.co'
const SUPABASE_KEY = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_GlmxRKGnoOOdhqK42aqGKg_2EKLK74f'
const SITE = 'https://gramwell.app'
const PLAY = 'https://play.google.com/store/apps/details?id=app.gramwell'
// Kept in step with brand.config.json by hand: the website's other pages get these from the Vite build.
const BRAND = { name: 'Gramwell', company: 'Broken Tower Knives', location: 'Glenwood Street, Quinte West, Ontario, Canada', trialDays: 7, support: 'support@gramwell.app' }

declare const process: { env: Record<string, string | undefined> }

export type Ingredient = { name: string; amount?: string; note?: string; group?: string }
export type Recipe = {
  slug: string
  diet: 'vegan' | 'vegetarian'
  title: string
  description: string
  image_url: string | null
  image_alt: string | null
  servings: number
  prep_minutes: number | null
  cook_minutes: number | null
  nutrition: { calories: number; protein: number; carbs: number; fat: number; fiber?: number }
  ingredients: Ingredient[]
  steps: string[]
  tips: string[]
  tags: string[]
  reel_url: string | null
  link: string | null
  published_at: string | null
  updated_at: string
}

/* ---------- Helpers ---------- */

export function esc(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
}
const g = (n: number) => (Math.round(n * 10) / 10).toString().replace(/\.0$/, '')
/** Protein per 100 calories, Gramwell's signature number. */
export const per100 = (r: Pick<Recipe, 'nutrition'>) => (r.nutrition.calories > 0 ? (r.nutrition.protein / r.nutrition.calories) * 100 : 0)
const totalMinutes = (r: Recipe) => (r.prep_minutes ?? 0) + (r.cook_minutes ?? 0)
const time = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`)
const iso = (m: number | null) => (m ? `PT${m}M` : undefined)
/** The Play buttons go through the recipe's short link so the dashboard credits it with the click and the install. */
const playHref = (r: Pick<Recipe, 'link'>) => (r.link ? `/go/${r.link}` : PLAY)
const appHref = (r: Pick<Recipe, 'link'>) => (r.link ? `/app?gw=${r.link}` : '/app')

const PLAY_ICON = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M4 3.5v17a1 1 0 0 0 1.5.86l14.7-8.5a1 1 0 0 0 0-1.72L5.5 2.64A1 1 0 0 0 4 3.5Z"/></svg>'

/** A drawn cover for recipes without a photo: the protein number inside Gramwell's protein ring. */
function cover(r: Recipe, size: 'big' | 'card'): string {
  const share = Math.min(1, (r.nutrition.protein * 4) / Math.max(1, r.nutrition.calories))
  const C = 2 * Math.PI * 70
  return `<div class="cover cover-${size}" role="img" aria-label="${esc(`${g(r.nutrition.protein)} grams of protein per serving`)}">
    <svg viewBox="0 0 180 180" aria-hidden="true"><circle cx="90" cy="90" r="70" class="ring-bg"/><circle cx="90" cy="90" r="70" class="ring" stroke-dasharray="${(share * C).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 90 90)"/></svg>
    <div class="cover-num"><b>${g(r.nutrition.protein)}g</b><span>protein</span></div>
  </div>`
}

function hero(r: Recipe): string {
  return r.image_url
    ? `<img class="hero-img" src="${esc(r.image_url)}" alt="${esc(r.image_alt || r.title)}" width="1200" height="1500" fetchpriority="high" decoding="async"/>`
    : cover(r, 'big')
}

function head(o: { title: string; description: string; url: string; image?: string | null; jsonLd?: unknown; noindex?: boolean }): string {
  const img = o.image || `${SITE}/pwa-512.png`
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"/>
<title>${esc(o.title)}</title>
<meta name="description" content="${esc(o.description)}"/>
<link rel="canonical" href="${esc(o.url)}"/>
${o.noindex ? '<meta name="robots" content="noindex"/>' : ''}
<link rel="icon" type="image/svg+xml" href="/logo.svg"/>
<link rel="apple-touch-icon" href="/apple-touch-icon.png"/>
<meta name="theme-color" content="#f6f4ef" media="(prefers-color-scheme: light)"/>
<meta name="theme-color" content="#11110f" media="(prefers-color-scheme: dark)"/>
<meta name="google-play-app" content="app-id=app.gramwell"/>
<meta property="og:type" content="article"/>
<meta property="og:site_name" content="${BRAND.name}"/>
<meta property="og:title" content="${esc(o.title)}"/>
<meta property="og:description" content="${esc(o.description)}"/>
<meta property="og:url" content="${esc(o.url)}"/>
<meta property="og:image" content="${esc(img)}"/>
<meta name="twitter:card" content="${o.image ? 'summary_large_image' : 'summary'}"/>
<link rel="preload" href="/fonts/fraunces-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin/>
<link rel="preload" href="/fonts/inter-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin/>
<link rel="stylesheet" href="/recipes.css?v=3"/>
${o.jsonLd ? `<script type="application/ld+json">${JSON.stringify(o.jsonLd).replace(/</g, '\\u003c')}</script>` : ''}
</head>`
}

const header = (link: string | null) => `<header class="top"><div class="wrap">
  <a class="brand" href="/"><img src="/logo.svg" alt="" width="30" height="30"/>${BRAND.name}</a>
  <nav><a href="/recipes">Recipes</a><a class="btn btn-sm" href="${esc(link ? `/go/${link}` : PLAY)}" data-play>Get the app</a></nav>
</div></header>`

const footer = () => `<footer class="foot"><div class="wrap">
  <a class="brand" href="/"><img src="/logo.svg" alt="" width="26" height="26"/>${BRAND.name}</a>
  <nav><a href="/recipes">Recipes</a><a href="/privacy.html">Privacy</a><a href="/terms.html">Terms</a><a href="mailto:${BRAND.support}">${BRAND.support}</a></nav>
  <p class="legal">© ${new Date().getFullYear()} ${esc(BRAND.company)}, ${esc(BRAND.location)}. Nutrition is estimated per serving and is general information, not medical advice. Google Play is a trademark of Google LLC.</p>
</div></footer>`

/**
 * The page's only script, inline and tiny: ticks ingredients, shows the sticky install bar once the first button
 * scrolls away, carries an incoming ?gw=<link> on to Google Play, and offers the web app on iPhones and iPads.
 */
const SCRIPT = `<script>(function(){
var d=document,q=new URLSearchParams(location.search),gw=(q.get('gw')||'').toLowerCase();
var ios=/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
d.querySelectorAll('a[data-play]').forEach(function(a){
  if(ios){a.href=a.getAttribute('data-web')||'/app'+(gw?'?gw='+encodeURIComponent(gw):'');a.querySelectorAll('[data-label]').forEach(function(s){s.textContent=s.getAttribute('data-ios')||'Open in your browser'});var i=a.querySelector('svg');if(i)i.remove();return}
  if(/^[a-z0-9][a-z0-9-]{0,39}$/.test(gw))a.href='${PLAY}&referrer='+encodeURIComponent('gw='+gw+'&utm_source=gramwell-recipe');
});
if(ios)d.querySelectorAll('[data-android-only]').forEach(function(e){e.hidden=true});
d.querySelectorAll('.ing li').forEach(function(li){li.addEventListener('click',function(){li.classList.toggle('done');li.setAttribute('aria-checked',li.classList.contains('done'))})});
var bar=d.querySelector('.sticky'),first=d.querySelector('[data-first-cta]'),last=d.querySelector('.final'),past=false,end=false;
if(bar&&first&&'IntersectionObserver'in window){var up=function(){bar.classList.toggle('show',past&&!end)};
new IntersectionObserver(function(e){past=!e[0].isIntersecting&&e[0].boundingClientRect.top<0;up()}).observe(first);
if(last)new IntersectionObserver(function(e){end=e[0].isIntersecting;up()}).observe(last)}
})()</script>`

/* ---------- Recipe page ---------- */

export function macroBar(r: Recipe): string {
  const { protein, carbs, fat } = r.nutrition
  const kcal = protein * 4 + carbs * 4 + fat * 9 || 1
  const pc = (n: number) => Math.round((n / kcal) * 100)
  return `<div class="mbar" aria-hidden="true"><i class="mp" style="width:${pc(protein * 4)}%"></i><i class="mc" style="width:${pc(carbs * 4)}%"></i><i class="mf" style="width:${pc(fat * 9)}%"></i></div>
  <ul class="mkey"><li><i class="mp"></i>Protein ${g(protein)}g <span>${pc(protein * 4)}%</span></li><li><i class="mc"></i>Carbs ${g(carbs)}g <span>${pc(carbs * 4)}%</span></li><li><i class="mf"></i>Fat ${g(fat)}g <span>${pc(fat * 9)}%</span></li>${r.nutrition.fiber !== undefined ? `<li><i class="mx"></i>Fibre ${g(r.nutrition.fiber)}g</li>` : ''}</ul>`
}

function ingredients(list: Ingredient[]): string {
  const groups: { name: string; items: Ingredient[] }[] = []
  for (const i of list) {
    const name = i.group ?? ''
    const last = groups[groups.length - 1]
    if (last && last.name === name) last.items.push(i)
    else groups.push({ name, items: [i] })
  }
  return groups
    .map(
      (grp) => `${grp.name ? `<h3>${esc(grp.name)}</h3>` : ''}<ul class="ing">${grp.items
        .map((i) => `<li role="checkbox" aria-checked="false" tabindex="0"><span class="box" aria-hidden="true"></span><span>${i.amount ? `<b>${esc(i.amount)}</b> ` : ''}${esc(i.name)}${i.note ? `<em>, ${esc(i.note)}</em>` : ''}</span></li>`)
        .join('')}</ul>`,
    )
    .join('')
}

function ctaCard(r: Recipe, first = false): string {
  return `<aside class="cta"${first ? ' data-first-cta' : ''}>
  <div class="cta-top"><img src="/logo.svg" alt="" width="44" height="44"/><div><b>${/\bbowl\b/i.test(r.title) ? 'This bowl' : 'One serving'} is ${g(r.nutrition.protein)}g of your protein.</b><span>How much is left today? ${BRAND.name} shows your protein gap and the fewest-calorie way to close it, on plants.</span></div></div>
  <a class="btn" href="${esc(playHref(r))}" data-play data-web="${esc(appHref(r))}">${PLAY_ICON}<span data-label data-ios="Build my protein plan">Get ${BRAND.name} on Google Play</span></a>
  <p class="fine">${BRAND.trialDays}-day free trial. Cancel anytime.</p>
</aside>`
}

export function recipeJsonLd(r: Recipe) {
  const url = `${SITE}/recipes/${r.slug}`
  return {
    '@context': 'https://schema.org',
    '@type': 'Recipe',
    name: r.title,
    description: r.description,
    url,
    ...(r.image_url ? { image: [r.image_url] } : {}),
    author: { '@type': 'Organization', name: BRAND.name, url: SITE },
    publisher: { '@type': 'Organization', name: BRAND.name, logo: { '@type': 'ImageObject', url: `${SITE}/pwa-512.png` } },
    ...(r.published_at ? { datePublished: r.published_at } : {}),
    dateModified: r.updated_at,
    recipeYield: `${r.servings} serving${r.servings === 1 ? '' : 's'}`,
    ...(r.prep_minutes ? { prepTime: iso(r.prep_minutes) } : {}),
    ...(r.cook_minutes ? { cookTime: iso(r.cook_minutes) } : {}),
    ...(totalMinutes(r) ? { totalTime: iso(totalMinutes(r)) } : {}),
    suitableForDiet: r.diet === 'vegan' ? 'https://schema.org/VeganDiet' : 'https://schema.org/VegetarianDiet',
    keywords: [...r.tags, 'high protein', r.diet].join(', '),
    nutrition: {
      '@type': 'NutritionInformation',
      servingSize: '1 serving',
      calories: `${Math.round(r.nutrition.calories)} calories`,
      proteinContent: `${g(r.nutrition.protein)} g`,
      carbohydrateContent: `${g(r.nutrition.carbs)} g`,
      fatContent: `${g(r.nutrition.fat)} g`,
      ...(r.nutrition.fiber !== undefined ? { fiberContent: `${g(r.nutrition.fiber)} g` } : {}),
    },
    recipeIngredient: r.ingredients.map((i) => [i.amount, i.name, i.note ? `(${i.note})` : ''].filter(Boolean).join(' ')),
    recipeInstructions: r.steps.map((s, n) => ({ '@type': 'HowToStep', position: n + 1, text: s })),
  }
}

export function recipePage(r: Recipe, more: Recipe[]): string {
  const url = `${SITE}/recipes/${r.slug}`
  const mins = totalMinutes(r)
  const p100 = per100(r)
  const others = more.filter((m) => m.slug !== r.slug).slice(0, 4)
  return `${head({ title: `${r.title}: ${g(r.nutrition.protein)}g protein ${r.diet} recipe | ${BRAND.name}`, description: r.description, url, image: r.image_url, jsonLd: recipeJsonLd(r) })}
<body>
${header(r.link)}
<main>
<article class="recipe">
  <div class="wrap narrow">
    <figure class="hero">${hero(r)}<figcaption class="badge">${r.diet === 'vegan' ? 'Vegan' : 'Vegetarian'} · High protein</figcaption></figure>
    <h1>${esc(r.title)}</h1>
    <p class="lede">${esc(r.description)}</p>
    <ul class="stats">
      <li class="pro"><b>${g(r.nutrition.protein)}g</b><span>protein</span></li>
      <li><b>${Math.round(r.nutrition.calories)}</b><span>calories</span></li>
      ${mins ? `<li><b>${esc(time(mins))}</b><span>total</span></li>` : ''}
      <li><b>${r.servings}</b><span>serving${r.servings === 1 ? '' : 's'}</span></li>
    </ul>
    <p class="p100"><b>${g(p100)}g protein per 100 calories</b>${p100 >= 8 ? ' · that’s high for any food, plant or not' : p100 >= 5 ? ' · solidly protein-dense' : ''}</p>
    ${ctaCard(r, true)}
    <a class="jump" href="#ingredients">Jump to the recipe ↓</a>

    <section id="ingredients" class="block">
      <h2>Ingredients <small>${r.servings} serving${r.servings === 1 ? '' : 's'}</small></h2>
      <p class="hint">Tap to tick off what you have.</p>
      ${ingredients(r.ingredients)}
    </section>

    <section class="block">
      <h2>Per serving</h2>
      ${macroBar(r)}
    </section>

    <section class="block">
      <h2>Method</h2>
      <ol class="steps">${r.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
    </section>

    ${r.tips.length ? `<section class="block tips"><h2>Tips</h2><ul>${r.tips.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></section>` : ''}
    ${r.reel_url ? `<a class="reel" href="${esc(r.reel_url)}" target="_blank" rel="noopener">▶ Watch the reel</a>` : ''}

    <section class="final">
      <h2>Hit your protein on plants, every day.</h2>
      <p>${BRAND.name} is the macro tracker built for vegans and vegetarians. See your protein gap, close it with the fewest calories, and cook from recipes like this one.</p>
      <a class="btn" href="${esc(playHref(r))}" data-play data-web="${esc(appHref(r))}">${PLAY_ICON}<span data-label data-ios="Build my protein plan">Get it on Google Play</span></a>
      <p class="fine">${BRAND.trialDays}-day free trial · <span data-android-only>Android, and </span>on the web</p>
    </section>
  </div>
  ${others.length ? `<section class="more"><div class="wrap"><h2>More high-protein recipes</h2><div class="grid">${others.map(card).join('')}</div><a class="all" href="/recipes">See all recipes →</a></div></section>` : ''}
</article>
</main>
${footer()}
<div class="sticky" aria-hidden="false"><img src="/logo.svg" alt="" width="36" height="36"/><span><b>${BRAND.name}</b>Hit your protein on plants</span><a class="btn btn-sm" href="${esc(playHref(r))}" data-play data-web="${esc(appHref(r))}"><span data-label data-ios="Try it">Get the app</span></a></div>
${SCRIPT}
</body></html>`
}

/* ---------- Index ---------- */

function card(r: Recipe): string {
  const mins = totalMinutes(r)
  return `<a class="card" href="/recipes/${esc(r.slug)}">
  <div class="card-img">${r.image_url ? `<img src="${esc(r.image_url)}" alt="${esc(r.image_alt || r.title)}" loading="lazy" decoding="async" width="600" height="750"/><span class="chip">${g(r.nutrition.protein)}g protein</span>` : cover(r, 'card')}</div>
  <b>${esc(r.title)}</b>
  <span class="meta">${Math.round(r.nutrition.calories)} cal${mins ? ` · ${esc(time(mins))}` : ''}</span>
</a>`
}

/** The words a recipe can be found by: title, description, tags, diet and ingredient names. */
export function searchText(r: Recipe): string {
  return [r.title, r.description, r.diet, ...r.tags, ...r.ingredients.map((i) => i.name)]
    .join(' ')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

/** The most used tags, for the filter chips. */
export function topTags(list: Recipe[], max = 8): string[] {
  const n = new Map<string, number>()
  for (const r of list) for (const t of new Set(r.tags)) n.set(t, (n.get(t) ?? 0) + 1)
  return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, max).map(([t]) => t)
}

/** A card in the searchable grid: the numbers the filters and sorting need ride along as data attributes. */
function gridItem(r: Recipe, i: number): string {
  const attrs = [
    `data-q="${esc(searchText(r))}"`,
    `data-tags="${esc(r.tags.join('|'))}"`,
    `data-p="${r.nutrition.protein}"`,
    `data-cal="${Math.round(r.nutrition.calories)}"`,
    `data-t="${totalMinutes(r) || 9999}"`,
    `data-p100="${per100(r).toFixed(2)}"`,
    `data-i="${i}"`,
  ].join(' ')
  return `<div class="item" ${attrs}>${card(r)}</div>`
}

/** Search, filters and sorting for the list page. Runs in the browser over the cards already on the page. */
const SEARCH_SCRIPT = `<script>(function(){
var d=document,grid=d.getElementById('grid');if(!grid)return;
var items=[].slice.call(grid.querySelectorAll('.item')),promo=d.getElementById('promo'),
 q=d.getElementById('q'),sort=d.getElementById('sort'),count=d.getElementById('count'),none=d.getElementById('none'),
 chips=[].slice.call(d.querySelectorAll('.chips button')),on={};
var norm=function(s){return(s||'').normalize('NFKD').replace(/[\\u0300-\\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim()};
var tests={'p40':function(e){return+e.dataset.p>=40},'t20':function(e){return+e.dataset.t<=20},'c400':function(e){return+e.dataset.cal<400}};
function test(f,e){return tests[f]?tests[f](e):('|'+e.dataset.tags+'|').indexOf('|'+f.slice(4)+'|')>=0}
function run(push){
 var words=norm(q.value).split(' ').filter(Boolean),fs=Object.keys(on),shown=[];
 items.forEach(function(e){var ok=words.every(function(w){return(' '+e.dataset.q).indexOf(' '+w)>=0})&&fs.every(function(f){return test(f,e)});e.hidden=!ok;if(ok)shown.push(e)});
 var k=sort.value,by={new:function(e){return+e.dataset.i},protein:function(e){return-e.dataset.p},p100:function(e){return-e.dataset.p100},quick:function(e){return+e.dataset.t},cal:function(e){return+e.dataset.cal}}[k]||function(e){return+e.dataset.i};
 items.slice().sort(function(a,b){return by(a)-by(b)||a.dataset.i-b.dataset.i}).forEach(function(e){grid.appendChild(e)});
 if(promo){var vis=items.filter(function(e){return!e.hidden}).sort(function(a,b){return by(a)-by(b)||a.dataset.i-b.dataset.i});promo.hidden=vis.length<4;if(vis.length>=4)grid.insertBefore(promo,vis[4]||null)}
 count.textContent=shown.length+(shown.length===1?' recipe':' recipes');none.hidden=shown.length>0;
 d.getElementById('clear').hidden=!words.length&&!fs.length;
 var u=new URL(location.href);['q','f','sort'].forEach(function(p){u.searchParams.delete(p)});
 if(words.length)u.searchParams.set('q',q.value.trim());if(fs.length)u.searchParams.set('f',fs.join(','));if(k!=='new')u.searchParams.set('sort',k);
 history.replaceState(null,'',u.pathname+u.search+u.hash);
}
chips.forEach(function(b){b.addEventListener('click',function(){var f=b.dataset.f;if(on[f])delete on[f];else on[f]=1;b.setAttribute('aria-pressed',!!on[f]);run()})});
var t;q.addEventListener('input',function(){clearTimeout(t);t=setTimeout(run,80)});
q.addEventListener('keydown',function(e){if(e.key==='Enter'){e.preventDefault();q.blur()}});
sort.addEventListener('change',run);
function clear(){q.value='';on={};chips.forEach(function(b){b.setAttribute('aria-pressed','false')});run()}
d.getElementById('clear').addEventListener('click',clear);d.getElementById('none-clear').addEventListener('click',clear);
var p=new URLSearchParams(location.search);q.value=p.get('q')||'';if(p.get('sort'))sort.value=p.get('sort');
(p.get('f')||'').split(',').forEach(function(f){var b=chips.filter(function(c){return c.dataset.f===f})[0];if(b){on[f]=1;b.setAttribute('aria-pressed','true')}});
d.querySelector('.finder').hidden=false;run();
})()</script>`

export function indexPage(list: Recipe[]): string {
  const url = `${SITE}/recipes`
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    itemListElement: list.map((r, i) => ({ '@type': 'ListItem', position: i + 1, url: `${SITE}/recipes/${r.slug}` })),
  }
  const chip = (f: string, label: string) => `<button type="button" data-f="${esc(f)}" aria-pressed="false">${esc(label)}</button>`
  const chips = [
    chip('p40', '40g+ protein'),
    chip('t20', 'Under 20 min'),
    chip('c400', 'Under 400 cal'),
    ...topTags(list).map((t) => chip(`tag:${t}`, t.charAt(0).toUpperCase() + t.slice(1))),
  ].join('')
  const promo = `<aside id="promo" class="promo"><img src="/logo.svg" alt="" width="40" height="40"/><div><b>Know exactly how much protein you still need today.</b><span>${BRAND.name} shows your protein gap and the fewest-calorie way to close it, with recipes like these.</span></div><a class="btn btn-sm" href="/go/recipes" data-play><span data-label data-ios="Build my plan">Get the app</span></a></aside>`
  const finder = `<div class="finder" data-first-cta hidden>
      <label class="search"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><span class="sr">Search recipes</span><input id="q" type="search" placeholder="Search tofu, curry, breakfast…" autocomplete="off" enterkeyhint="search"/></label>
      <div class="chips" role="group" aria-label="Filters">${chips}</div>
      <div class="bar"><span id="count" aria-live="polite"></span><button type="button" id="clear" class="link" hidden>Clear</button><label class="sort">Sort <select id="sort"><option value="new">Newest</option><option value="protein">Most protein</option><option value="p100">Protein per calorie</option><option value="quick">Quickest</option><option value="cal">Fewest calories</option></select></label></div>
    </div>`
  return `${head({ title: `High-protein vegan recipes | ${BRAND.name}`, description: 'Search high-protein vegan and vegetarian recipes by ingredient, protein, calories and time. Protein, calories and macros per serving on every recipe.', url, jsonLd })}
<body>
${header('recipes')}
<main>
  <section class="ix-hero"><div class="wrap">
    <p class="eyebrow">Recipes</p>
    <h1>High-protein recipes, <span class="p">all plants.</span></h1>
    <p class="lede">Protein, calories and macros per serving on every recipe.</p>
    ${list.length ? finder : ''}
  </div></section>
  <section class="more ix"><div class="wrap">${
    list.length
      ? `<div class="grid" id="grid">${list.map(gridItem).join('')}${promo}</div><div id="none" class="empty" hidden>No recipes match that yet. <button type="button" id="none-clear" class="link">Clear the search</button></div>`
      : `<p class="empty">The first recipes are on their way. Check back soon.</p><a class="btn" href="/go/recipes" data-play data-first-cta>${PLAY_ICON}<span data-label data-ios="Build my protein plan">Track your protein with ${BRAND.name}</span></a>`
  }</div></section>
</main>
${footer()}
<div class="sticky"><img src="/logo.svg" alt="" width="36" height="36"/><span><b>${BRAND.name}</b>Hit your protein on plants</span><a class="btn btn-sm" href="/go/recipes" data-play><span data-label data-ios="Try it">Get the app</span></a></div>
${SCRIPT}
${list.length ? SEARCH_SCRIPT : ''}
</body></html>`
}

export function notFoundPage(): string {
  return `${head({ title: `Recipe not found | ${BRAND.name}`, description: 'This recipe has moved or is no longer here.', url: `${SITE}/recipes`, noindex: true })}
<body>${header(null)}<main><section class="ix-hero"><div class="wrap"><h1>That recipe isn’t here.</h1><p class="lede">It may have moved. All our recipes are on the recipes page.</p><a class="btn" href="/recipes">See all recipes</a></div></section></main>${footer()}</body></html>`
}

export function sitemap(list: Pick<Recipe, 'slug' | 'updated_at'>[]): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${SITE}/recipes</loc></url>
${list.map((r) => `  <url><loc>${SITE}/recipes/${esc(r.slug)}</loc><lastmod>${esc(r.updated_at.slice(0, 10))}</lastmod></url>`).join('\n')}
</urlset>
`
}

/* ---------- Handler ---------- */

const COLS = 'slug,diet,title,description,image_url,image_alt,servings,prep_minutes,cook_minutes,nutrition,ingredients,steps,tips,tags,reel_url,link,published_at,updated_at'

async function query(params: string): Promise<Recipe[]> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/site_recipes?select=${COLS}&status=eq.published&${params}`, {
    headers: { apikey: SUPABASE_KEY, Accept: 'application/json' },
    signal: AbortSignal.timeout(5000),
  })
  if (!res.ok) throw new Error(`site_recipes ${res.status} ${await res.text()}`)
  return (await res.json()) as Recipe[]
}

const html = (body: string, status = 200, maxAge = 60) =>
  new Response(body, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      // Vercel's CDN keeps a page for a minute and serves the old one while it fetches the new one.
      'Cache-Control': `public, max-age=0, s-maxage=${maxAge}, stale-while-revalidate=86400`,
    },
  })

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url)
  const slug = (url.searchParams.get('slug') ?? '').toLowerCase()
  try {
    if (slug === 'sitemap.xml') {
      const list = await query('order=published_at.desc')
      return new Response(sitemap(list), { headers: { 'Content-Type': 'application/xml', 'Cache-Control': 'public, s-maxage=600, stale-while-revalidate=86400' } })
    }
    if (!slug) return html(indexPage(await query('order=published_at.desc&limit=1000')))
    if (!/^[a-z0-9][a-z0-9-]{1,59}$/.test(slug)) return html(notFoundPage(), 404)
    const [one, more] = await Promise.all([query(`slug=eq.${slug}`), query('order=published_at.desc&limit=5')])
    if (!one[0]) return html(notFoundPage(), 404)
    return html(recipePage(one[0], more))
  } catch (e) {
    console.error(e)
    return html(notFoundPage().replace('That recipe isn’t here.', 'Back in a moment.').replace('It may have moved.', 'We couldn’t load this just now.'), 503, 5)
  }
}
