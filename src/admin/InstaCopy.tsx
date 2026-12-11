import { useMemo, useState } from 'react'
import { Check, Copy } from 'lucide-react'

/**
 * Ready-to-paste Instagram copy for one short link: a Reel caption and short texts for the story link sticker.
 * Rules for @veganfitrecipes: the page persona is AI-labelled, so no first-person testimonials ("our app", never
 * "I lost…"), and no numbers we can't back up. Captions can't hold clickable links, so they point to the bio
 * link or a comment keyword; the short link is spelled out too, for people who type it.
 */

type Angle = 'gap' | 'per100' | 'complete' | 'recipes'
type Cta = 'bio' | 'comment'

const ANGLES: { id: Angle; label: string; hook: string; body: string }[] = [
  {
    id: 'gap',
    label: 'Close the gap',
    hook: 'Short on protein at 6 pm? Skip the third shake. 🌱',
    body: 'Our app Gramwell shows how much protein you still need today, then suggests the plant foods and recipes that close the gap in the fewest calories. One tap logs it.',
  },
  {
    id: 'per100',
    label: 'Protein per 100 cal',
    hook: 'Not every "protein" snack pulls its weight. 👀',
    body: 'Our app Gramwell shows the protein per 100 calories of every food, so seitan, tempeh, tofu and lentils stand out, and the granola bar that calls itself "protein" doesn\'t.',
  },
  {
    id: 'complete',
    label: 'Complete protein',
    hook: 'Yes, you can get complete protein from plants. 🌱',
    body: 'Our app Gramwell checks your day for lysine and methionine, the two amino acids plant diets most often run short on, and tells you in plain words what to add if today\'s mix isn\'t complete.',
  },
  {
    id: 'recipes',
    label: 'Recipes',
    hook: 'High-protein vegan meals, macros already worked out. 🍲',
    body: 'Our app Gramwell comes with plant-based recipes, from protein overnight oats to a teriyaki tofu rice bowl, each with protein and calories done and one tap to log.',
  },
]

const HASHTAGS = '#vegan #plantbased #veganprotein #plantprotein #veganfitness #highproteinvegan #vegetarian'

/** Story link sticker text: Instagram shows it in capitals on a small sticker, so keep it a few words. */
export const STICKER_TEXTS = ['Hit your protein on plants', 'Close your protein gap', 'Get your protein plan', 'Try Gramwell free']

/** Picks a starting angle from the link's name, so /go/ig-per100 opens on the per-100-calories caption. */
function angleFor(slug: string, label: string): Angle {
  const s = `${slug} ${label}`.toLowerCase()
  if (/per-?100|calorie|snack|bar/.test(s)) return 'per100'
  if (/complete|amino|lysine/.test(s)) return 'complete'
  if (/recipe|meal|tofu|tempeh|seitan|oats|bowl/.test(s)) return 'recipes'
  return 'gap'
}

function playOnly(destination: string) {
  return destination.includes('play.google.com')
}

export function buildCaption(o: { angle: Angle; cta: Cta; word: string; short: string; destination: string }) {
  const a = ANGLES.find((x) => x.id === o.angle) ?? ANGLES[0]
  const cta =
    o.cta === 'comment'
      ? `💬 Comment ${o.word.trim().toUpperCase() || 'PROTEIN'} and we'll send you the link.`
      : `👉 Link in bio, or type ${o.short} into your browser.`
  const trial = playOnly(o.destination)
    ? 'Free for 7 days on Google Play.'
    : 'Answer a few questions to get your protein plan, then try it free for 7 days.'
  return [a.hook, '', a.body, '', 'Gramwell is the macro tracker built for vegans and vegetarians. Hit your protein on plants, every day.', '', cta, trial, '', HASHTAGS].join('\n')
}

export function InstaCopy({ slug, label, url, destination }: { slug: string; label: string; url: string; destination: string }) {
  const [angle, setAngle] = useState<Angle>(() => angleFor(slug, label))
  const [cta, setCta] = useState<Cta>('bio')
  const [word, setWord] = useState('PROTEIN')
  const short = url.replace(/^https?:\/\//, '')
  const generated = useMemo(() => buildCaption({ angle, cta, word, short, destination }), [angle, cta, word, short, destination])
  const [edited, setEdited] = useState<string | null>(null)
  const caption = edited ?? generated

  return (
    <div className="a-card inset mt a-ig">
      <div className="a-mini-title">Reel caption</div>
      <div className="row gap-s wrap">
        <div className="a-seg" role="group" aria-label="Caption angle">
          {ANGLES.map((x) => (
            <button key={x.id} aria-pressed={angle === x.id} onClick={() => (setAngle(x.id), setEdited(null))}>
              {x.label}
            </button>
          ))}
        </div>
        <div className="a-seg" role="group" aria-label="How people get the link">
          <button aria-pressed={cta === 'bio'} onClick={() => (setCta('bio'), setEdited(null))}>
            Link in bio
          </button>
          <button aria-pressed={cta === 'comment'} onClick={() => (setCta('comment'), setEdited(null))}>
            Comment a word
          </button>
        </div>
        {cta === 'comment' && (
          <input className="a-input sm" aria-label="Comment word" value={word} onChange={(e) => (setWord(e.target.value.replace(/\s/g, '')), setEdited(null))} style={{ width: 110 }} />
        )}
      </div>
      <textarea className="a-input a-ig-text mt-s" rows={15} value={caption} onChange={(e) => setEdited(e.target.value)} aria-label="Reel caption" />
      <div className="row gap-s wrap a-ig-foot">
        <CopyButton value={caption} label="Copy caption" primary />
        {edited !== null && (
          <button className="a-btn sm" onClick={() => setEdited(null)}>
            Reset
          </button>
        )}
        <span className="faint small grow">
          {cta === 'bio'
            ? `Put ${short} in your bio while this Reel is new, so its clicks count here.`
            : `Set the comment word in your DM automation to send ${short}.`}
        </span>
        <span className={`small ${caption.length > 2200 ? 'warn' : 'faint'}`}>{caption.length} / 2,200</span>
      </div>

      <div className="a-mini-title mt">Story link sticker</div>
      <div className="faint small">Add a Link sticker, paste the link, then tap “Customize sticker text” and paste one of these.</div>
      <div className="a-ig-stickers mt-s">
        <CopyButton value={url} label={short} />
        {STICKER_TEXTS.map((t) => (
          <CopyButton key={t} value={t} label={t} />
        ))}
      </div>
    </div>
  )
}

function CopyButton({ value, label, primary }: { value: string; label: string; primary?: boolean }) {
  const [done, setDone] = useState(false)
  return (
    <button
      className={`a-btn sm${primary ? ' a-btn-primary' : ''}`}
      onClick={() =>
        void navigator.clipboard.writeText(value).then(() => {
          setDone(true)
          setTimeout(() => setDone(false), 1500)
        })
      }
    >
      {done ? <Check size={14} /> : <Copy size={14} />} {done ? 'Copied' : label}
    </button>
  )
}
