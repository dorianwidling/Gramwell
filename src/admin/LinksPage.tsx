import { useEffect, useMemo, useRef, useState } from 'react'
import QRCode from 'qrcode'
import { Archive, ArchiveRestore, Check, Copy, Download, ExternalLink, Filter, Plus, QrCode, X } from 'lucide-react'
import { api, SHORT_BASE, type Filters, type LinkDetail, type LinkRow, type Report } from './api'
import { Bars, TimeChart, fmt, ratio } from './charts'
import { InstaCopy } from './InstaCopy'
import { APP_LABEL, CHANNEL_LABEL, COUNTRY, Card, DEVICE_LABEL, PageHead, when } from './parts'

const PLAY = 'https://play.google.com/store/apps/details?id=app.gramwell'
const SPLIT = 'https://gramwell.app/app?android=play'
const DESTS = [
  { id: 'split', label: 'Play on Android, quiz on other phones', url: SPLIT },
  { id: 'app', label: 'Gramwell quiz (web app)', url: 'https://gramwell.app/app' },
  { id: 'site', label: 'Gramwell website (home page)', url: 'https://gramwell.app/' },
  { id: 'play', label: 'Google Play listing', url: PLAY },
  { id: 'custom', label: 'Another address', url: '' },
] as const

const slugify = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)

type SortKey = 'clicks' | 'signups' | 'trials' | 'paid' | 'revenue' | 'conv'

export function LinksPage({ r, filters, onChanged, onDrill }: { r: Report; filters: Filters; onChanged: () => void; onDrill: (slug: string) => void }) {
  const [open, setOpen] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [sort, setSort] = useState<SortKey>('clicks')
  const [showArchived, setShowArchived] = useState(false)
  const rows = useMemo(() => {
    const val = (l: LinkRow) => (sort === 'conv' ? (l.uniqueClicks ? l.paid / l.uniqueClicks : -1) : sort === 'clicks' ? l.uniqueClicks : l[sort])
    return r.links.filter((l) => showArchived || !l.archived).sort((a, b) => val(b) - val(a))
  }, [r.links, sort, showArchived])
  const th = (k: SortKey, label: string) => (
    <th className="r">
      <button className="a-sort" aria-pressed={sort === k} onClick={() => setSort(k)}>
        {label}
      </button>
    </th>
  )

  return (
    <>
      <PageHead title="Links & QR codes" sub="Short links on gramwell.app/go/… for every post, story and DM. Each one is tracked all the way to revenue." />
      {creating ? (
        <NewLink
          taken={new Set(r.links.map((l) => l.slug))}
          onDone={(slug) => {
            setCreating(false)
            if (slug) {
              onChanged()
              setOpen(slug)
            }
          }}
        />
      ) : (
        <button className="a-btn a-btn-primary" onClick={() => setCreating(true)}>
          <Plus size={16} /> New short link
        </button>
      )}

      <Card
        className="mt"
        title="Your links"
        sub="Clicks are unique people per day. Sign-ups, trials, paying and revenue are credited to the first link a person came through."
        action={
          <label className="a-check">
            <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> Show archived
          </label>
        }
      >
        <div className="a-table-wrap">
          <table className="a-table links">
            <thead>
              <tr>
                <th>Link</th>
                {th('clicks', 'Clicks')}
                <th className="r">Visitors</th>
                {th('signups', 'Sign-ups')}
                {th('trials', 'Trials')}
                {th('paid', 'Paying')}
                {th('conv', 'Click → paying')}
                {th('revenue', 'Revenue')}
                <th className="r">MRR now</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((l) => (
                <tr key={l.slug} className={`click${l.archived ? ' archived' : ''}`} onClick={() => setOpen(l.slug)}>
                  <td>
                    <div className="a-link-cell">
                      <b>/go/{l.slug}</b>
                      <span className="faint small">
                        {l.label ?? ''}
                        {l.label ? ' · ' : ''}
                        {CHANNEL_LABEL[l.channel] ?? l.channel}
                        {l.campaign ? ` · ${l.campaign}` : ''}
                        {l.archived ? ' · archived' : ''}
                      </span>
                    </div>
                  </td>
                  <td className="r num">{fmt.n(l.uniqueClicks)}</td>
                  <td className="r num">{fmt.n(l.visitors)}</td>
                  <td className="r num">{fmt.n(l.signups)}</td>
                  <td className="r num">{fmt.n(l.trials)}</td>
                  <td className="r num">{fmt.n(l.paid)}</td>
                  <td className="r num">{fmt.pct(ratio(l.paid, l.uniqueClicks), 2)}</td>
                  <td className="r num">
                    <b>{fmt.usd(l.revenue)}</b>
                  </td>
                  <td className="r num">{fmt.usd(l.mrr)}</td>
                </tr>
              ))}
              {!rows.length && (
                <tr>
                  <td colSpan={9} className="empty">
                    No links yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="a-grid-3">
        <Card title="Devices" sub="All link clicks in this period">
          <Bars rows={r.clickDevices.map((x) => ({ key: x.k, label: DEVICE_LABEL[x.k] ?? x.k, value: x.n }))} />
        </Card>
        <Card title="Opened in" sub="Instagram's own browser vs a normal one">
          <Bars rows={r.clickApps.map((x) => ({ key: x.k, label: APP_LABEL[x.k] ?? x.k, value: x.n }))} />
        </Card>
        <Card title="Countries">
          <Bars rows={r.clickCountries.map((x) => ({ key: x.k, label: COUNTRY(x.k), value: x.n }))} />
        </Card>
      </div>

      {open && (
        <LinkDrawer
          slug={open}
          row={r.links.find((l) => l.slug === open)}
          filters={filters}
          onClose={() => setOpen(null)}
          onChanged={onChanged}
          onDrill={() => {
            setOpen(null)
            onDrill(open)
          }}
        />
      )}
    </>
  )
}

function NewLink({ taken, onDone }: { taken: Set<string>; onDone: (slug?: string) => void }) {
  const [label, setLabel] = useState('')
  const [slug, setSlug] = useState('')
  const [slugEdited, setSlugEdited] = useState(false)
  const [dest, setDest] = useState<(typeof DESTS)[number]['id']>('split')
  const [custom, setCustom] = useState('')
  const [channel, setChannel] = useState('ig-reel')
  const [campaign, setCampaign] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string>()
  const s = slugEdited ? slug : slugify(label)
  const destination = dest === 'custom' ? custom.trim() : DESTS.find((d) => d.id === dest)!.url
  const clash = taken.has(s)

  async function save() {
    setBusy(true)
    setMsg(undefined)
    try {
      await api.saveLink({ slug: s, destination, label: label.trim(), channel, campaign: campaign.trim(), create: true })
      onDone(s)
    } catch (e) {
      setMsg((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card title="New short link" action={<button className="a-icon" onClick={() => onDone()} aria-label="Close"><X size={16} /></button>}>
      <div className="a-form">
        <label>
          <span>What it's for</span>
          <input className="a-input" placeholder="e.g. Crispy tofu reel, Dec 5" value={label} onChange={(e) => setLabel(e.target.value)} autoFocus />
        </label>
        <label>
          <span>Short link</span>
          <div className="a-prefix">
            <span className="faint">gramwell.app/go/</span>
            <input
              className="a-input"
              value={s}
              placeholder="tofu-reel"
              onChange={(e) => {
                setSlugEdited(true)
                setSlug(slugify(e.target.value))
              }}
            />
          </div>
          {clash && <small className="warn">Taken. Pick another name.</small>}
        </label>
        <label>
          <span>Where it goes</span>
          <select className="a-input" value={dest} onChange={(e) => setDest(e.target.value as typeof dest)}>
            {DESTS.map((d) => (
              <option key={d.id} value={d.id}>
                {d.label}
              </option>
            ))}
          </select>
          {dest === 'custom' && <input className="a-input mt-s" placeholder="https://…" value={custom} onChange={(e) => setCustom(e.target.value)} />}
          <small className="faint">
            {dest === 'split'
              ? 'Best for Instagram: Android phones open the Play listing straight away (installs credited through Google Play), iPhones and computers get the quiz in the browser.'
              : dest === 'play'
              ? 'The link is passed through Google Play, so installs from it are credited too.'
              : dest === 'app'
                ? 'Works on any phone: the quiz runs in the browser, then the paywall sends Android users to Google Play.'
                : dest === 'site'
                  ? 'The home page. Its buttons carry the link on to the quiz and to Google Play, so sign-ups and installs are still credited.'
                  : 'Clicks are counted. Gramwell can only follow people further when the address is on gramwell.app.'}
          </small>
        </label>
        <label>
          <span>Posted in</span>
          <select className="a-input" value={channel} onChange={(e) => setChannel(e.target.value)}>
            {Object.entries(CHANNEL_LABEL).map(([id, l]) => (
              <option key={id} value={id}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Campaign (optional)</span>
          <input className="a-input" placeholder="e.g. january-protein-challenge" value={campaign} onChange={(e) => setCampaign(e.target.value)} />
        </label>
      </div>
      {msg && <div className="a-error">{msg}</div>}
      <div className="row gap mt">
        <button className="a-btn a-btn-primary" disabled={busy || !s || clash || !/^https:\/\//.test(destination)} onClick={() => void save()}>
          Create link and QR code
        </button>
        <button className="a-btn" onClick={() => onDone()}>
          Cancel
        </button>
      </div>
    </Card>
  )
}

function LinkDrawer({ slug, row, filters, onClose, onChanged, onDrill }: { slug: string; row?: LinkRow; filters: Filters; onClose: () => void; onChanged: () => void; onDrill: () => void }) {
  const [d, setD] = useState<LinkDetail>()
  const [err, setErr] = useState<string>()
  const [edit, setEdit] = useState(false)
  useEffect(() => {
    setD(undefined)
    api.link(slug, filters).then(setD, (e) => setErr((e as Error).message))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, filters.from.getTime(), filters.to.getTime()])
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  const url = SHORT_BASE + slug
  const link = d?.link ?? row

  async function setArchived(archived: boolean) {
    if (!link) return
    await api.saveLink({ slug, destination: link.destination, label: link.label ?? '', channel: link.channel, campaign: link.campaign ?? '', archived })
    onChanged()
    onClose()
  }

  return (
    <div className="a-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="a-drawer" role="dialog" aria-modal="true" aria-label={`/go/${slug}`}>
        <header className="a-drawer-head">
          <div>
            <h2>/go/{slug}</h2>
            <div className="faint small">
              {link?.label ?? ''} {link ? `· ${CHANNEL_LABEL[link.channel] ?? link.channel}` : ''} {link ? `· made ${when(link.created_at)}` : ''}
            </div>
          </div>
          <button className="a-icon" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </header>

        <div className="a-drawer-body">
          <div className="a-share">
            <QR url={url} slug={slug} />
            <div className="col gap-s grow">
              <CopyField value={url} />
              <div className="faint small ellipsis" title={link?.destination}>
                Goes to {link?.destination === SPLIT ? 'Google Play on Android, the quiz everywhere else' : link?.destination}
              </div>
              <div className="row gap-s wrap">
                <button className="a-btn sm" onClick={onDrill}>
                  <Filter size={14} /> Funnel for this link
                </button>
                <a className="a-btn sm" href={url} target="_blank" rel="noreferrer">
                  <ExternalLink size={14} /> Open
                </a>
                <button className="a-btn sm" onClick={() => setEdit(!edit)}>
                  Edit
                </button>
                {link && (
                  <button className="a-btn sm" onClick={() => void setArchived(!link.archived)} title={link.archived ? 'Turn the link back on' : 'Stop the link: it will send people to gramwell.app instead'}>
                    {link.archived ? <ArchiveRestore size={14} /> : <Archive size={14} />} {link.archived ? 'Restore' : 'Archive'}
                  </button>
                )}
              </div>
            </div>
          </div>
          {edit && link && <EditLink link={link} onSaved={() => (setEdit(false), onChanged())} />}
          {link && <InstaCopy key={slug} slug={slug} label={link.label ?? ''} url={url} destination={link.destination} />}

          {row && (
            <div className="a-stats compact mt">
              <div className="a-stat">
                <div className="a-stat-label">Clicks</div>
                <div className="a-stat-value num">{fmt.n(row.uniqueClicks)}</div>
                <div className="a-stat-sub faint">{fmt.n(row.allTimeClicks)} all time</div>
              </div>
              <div className="a-stat">
                <div className="a-stat-label">Sign-ups</div>
                <div className="a-stat-value num">{fmt.n(row.signups)}</div>
                <div className="a-stat-sub faint">{fmt.pct(ratio(row.signups, row.visitors))} of visitors</div>
              </div>
              <div className="a-stat">
                <div className="a-stat-label">Trials → paying</div>
                <div className="a-stat-value num">
                  {fmt.n(row.trials)} → {fmt.n(row.paid)}
                </div>
                <div className="a-stat-sub faint">{fmt.pct(ratio(row.paid, row.uniqueClicks), 2)} of clicks</div>
              </div>
              <div className="a-stat">
                <div className="a-stat-label">Revenue</div>
                <div className="a-stat-value num">{fmt.usd(row.revenue)}</div>
                <div className="a-stat-sub faint">{fmt.usd(row.mrr)} MRR now</div>
              </div>
            </div>
          )}

          {err && <div className="a-error-box">{err}</div>}
          {!d && !err && <div className="a-center" style={{ minHeight: 160 }}><span className="a-spinner" /></div>}
          {d && (
            <>
              <div className="a-mini-title mt">Clicks by day</div>
              <TimeChart rows={d.series} series={[{ key: 'uniqueClicks', label: 'Clicks' }]} kind="bar" height={180} />
              <div className="a-mini-title mt">Time of day (your time)</div>
              <TimeChartHours hours={d.hours} />
              <div className="a-grid-2 mt">
                <div>
                  <div className="a-mini-title">Devices</div>
                  <Bars rows={d.devices.map((x) => ({ key: x.k, label: DEVICE_LABEL[x.k] ?? x.k, value: x.n }))} />
                </div>
                <div>
                  <div className="a-mini-title">Opened in</div>
                  <Bars rows={d.apps.map((x) => ({ key: x.k, label: APP_LABEL[x.k] ?? x.k, value: x.n }))} />
                </div>
                <div>
                  <div className="a-mini-title">Countries</div>
                  <Bars rows={d.countries.map((x) => ({ key: x.k, label: COUNTRY(x.k), value: x.n }))} />
                </div>
                <div>
                  <div className="a-mini-title">Referring site</div>
                  <Bars rows={d.referrers.map((x) => ({ key: x.k, label: x.k === 'none' ? 'None (app or typed)' : x.k, value: x.n }))} />
                </div>
              </div>
            </>
          )}
        </div>
      </aside>
    </div>
  )
}

function TimeChartHours({ hours }: { hours: { k: number; n: number }[] }) {
  const rows = Array.from({ length: 24 }, (_, h) => ({ h, n: hours.find((x) => x.k === h)?.n ?? 0 }))
  const max = Math.max(1, ...rows.map((r) => r.n))
  return (
    <div className="a-hours" role="img" aria-label="Clicks by hour of day">
      {rows.map((r) => (
        <div key={r.h} className="a-hour" title={`${r.h}:00 · ${fmt.full(r.n)} clicks`}>
          <div className="a-hour-bar" style={{ height: `${Math.max(2, (r.n / max) * 100)}%` }} />
          <span>{r.h % 6 === 0 ? `${r.h}h` : ''}</span>
        </div>
      ))}
    </div>
  )
}

function EditLink({ link, onSaved }: { link: NonNullable<LinkDetail['link']>; onSaved: () => void }) {
  const [f, setF] = useState({ label: link.label ?? '', destination: link.destination, channel: link.channel, campaign: link.campaign ?? '' })
  const [msg, setMsg] = useState<string>()
  return (
    <div className="a-card inset mt">
      <div className="a-form">
        <label>
          <span>What it's for</span>
          <input className="a-input" value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} />
        </label>
        <label>
          <span>Where it goes</span>
          <input className="a-input" value={f.destination} onChange={(e) => setF({ ...f, destination: e.target.value })} />
          <small className="faint">Changing this also changes where the printed QR code goes. Use {SPLIT} to send Android phones to Google Play and everyone else to the quiz.</small>
        </label>
        <label>
          <span>Posted in</span>
          <select className="a-input" value={f.channel} onChange={(e) => setF({ ...f, channel: e.target.value })}>
            {Object.entries(CHANNEL_LABEL).map(([id, l]) => (
              <option key={id} value={id}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Campaign</span>
          <input className="a-input" value={f.campaign} onChange={(e) => setF({ ...f, campaign: e.target.value })} />
        </label>
      </div>
      {msg && <div className="a-error">{msg}</div>}
      <button
        className="a-btn a-btn-primary mt"
        onClick={() =>
          api.saveLink({ slug: link.slug, ...f, archived: link.archived }).then(onSaved, (e) => setMsg((e as Error).message))
        }
      >
        Save
      </button>
    </div>
  )
}

function CopyField({ value }: { value: string }) {
  const [done, setDone] = useState(false)
  return (
    <button
      className="a-copy"
      onClick={() =>
        void navigator.clipboard.writeText(value).then(() => {
          setDone(true)
          setTimeout(() => setDone(false), 1500)
        })
      }
    >
      <span className="ellipsis">{value.replace('https://', '')}</span>
      {done ? <Check size={15} /> : <Copy size={15} />}
    </button>
  )
}

/** The QR code, with the Gramwell logo in the middle (high error correction keeps it scannable). */
function QR({ url, slug }: { url: string; slug: string }) {
  const [svg, setSvg] = useState('')
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    void QRCode.toString(url, { type: 'svg', errorCorrectionLevel: 'H', margin: 2, color: { dark: '#1a1a17', light: '#ffffff' } }).then(setSvg)
  }, [url])

  async function png() {
    const c = canvas.current ?? document.createElement('canvas')
    await QRCode.toCanvas(c, url, { errorCorrectionLevel: 'H', margin: 2, width: 1200, color: { dark: '#1a1a17', light: '#ffffff' } })
    await drawLogo(c)
    download(c.toDataURL('image/png'), `gramwell-${slug}.png`)
  }
  async function svgFile() {
    const logo = await fetch('/logo.svg').then((r) => r.text()).catch(() => '')
    let out = svg
    if (logo) {
      // Place the logo over the middle 22% on a white rounded square.
      const m = svg.match(/viewBox="0 0 (\d+) (\d+)"/)
      const size = m ? Number(m[1]) : 33
      const box = size * 0.26
      const at = (size - box) / 2
      const img = `<rect x="${at}" y="${at}" width="${box}" height="${box}" rx="${box * 0.22}" fill="#fff"/><image x="${at + box * 0.1}" y="${at + box * 0.1}" width="${box * 0.8}" height="${box * 0.8}" href="data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(logo)))}"/>`
      out = svg.replace('</svg>', `${img}</svg>`)
    }
    download(URL.createObjectURL(new Blob([out], { type: 'image/svg+xml' })), `gramwell-${slug}.svg`)
  }

  return (
    <div className="a-qr">
      <div className="a-qr-img">
        <div dangerouslySetInnerHTML={{ __html: svg }} />
        <img src="/logo.svg" alt="" className="a-qr-logo" />
      </div>
      <div className="row gap-s">
        <button className="a-btn sm" onClick={() => void png()}>
          <Download size={14} /> PNG
        </button>
        <button className="a-btn sm" onClick={() => void svgFile()}>
          <QrCode size={14} /> SVG
        </button>
      </div>
      <canvas ref={canvas} hidden />
    </div>
  )
}

async function drawLogo(c: HTMLCanvasElement) {
  const ctx = c.getContext('2d')
  if (!ctx) return
  const img = new Image()
  img.src = '/logo.svg'
  await img.decode().catch(() => null)
  if (!img.complete || !img.naturalWidth) return
  const box = c.width * 0.26
  const at = (c.width - box) / 2
  ctx.fillStyle = '#ffffff'
  ctx.beginPath()
  ctx.roundRect(at, at, box, box, box * 0.22)
  ctx.fill()
  ctx.drawImage(img, at + box * 0.1, at + box * 0.1, box * 0.8, box * 0.8)
}

function download(href: string, name: string) {
  const a = document.createElement('a')
  a.href = href
  a.download = name
  a.click()
}
