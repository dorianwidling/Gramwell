// The website's only script. No trackers, no cookies.
// 1. Carries a short link's ?gw=<slug> (and any utm_*) on to the web app and the Google Play listing,
//    so sign-ups and installs that start on the home page are still credited to that link.
// 2. Adds a hairline under the header once the page scrolls.

const params = new URLSearchParams(window.location.search)
const keep = new URLSearchParams()
for (const [k, v] of params) if (k === 'gw' || k.startsWith('utm_')) keep.set(k, v.slice(0, 100))

if ([...keep].length) {
  document.querySelectorAll<HTMLAnchorElement>('a[data-app]').forEach((a) => {
    const url = new URL(a.href, window.location.origin)
    keep.forEach((v, k) => url.searchParams.set(k, v))
    a.href = url.pathname + url.search + url.hash
  })
  const gw = keep.get('gw')
  if (gw) {
    const ref = new URLSearchParams({ gw, utm_source: keep.get('utm_source') || 'gramwell-web' })
    document.querySelectorAll<HTMLAnchorElement>('a[data-play]:not([data-app])').forEach((a) => {
      const url = new URL(a.href)
      url.searchParams.set('referrer', ref.toString())
      a.href = url.toString()
    })
  }
}

const head = document.querySelector('.site-head')
const onScroll = () => head?.classList.toggle('scrolled', window.scrollY > 8)
window.addEventListener('scroll', onScroll, { passive: true })
onScroll()
