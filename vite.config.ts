import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { readFileSync } from 'node:fs'

// The app's name lives in brand.config.json; %APP_NAME% in the HTML pages is replaced with it.
const brand = JSON.parse(readFileSync(new URL('./brand.config.json', import.meta.url), 'utf8')) as {
  name: string
  tagline: string
  proName: string
  supportEmail: string
  appId: string
  company?: string
  companyLocation?: string
  playLive?: boolean
  revenueCatWebKey: string
  displayPrices: { currency: string; monthly: number; annual: number; trialDays: number }
}
const money = (n: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: brand.displayPrices.currency }).format(n)
const prices = brand.displayPrices

// The website (index.html, privacy, terms, delete-account) and the app (app.html) are built together.
// On gramwell.app the website is the home page and the app lives at /app. The Android app ships
// app.html as its index.html (scripts/native-entry.mjs), so the website never appears inside it.

export default defineConfig({
  define: {
    __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
    // Card checkout on the web. Only Vercel's production build gets the live key. Previews and local builds use
    // VITE_REVENUECAT_WEB_SANDBOX_KEY (test cards only); without it they have no checkout. This repository is
    // public, so the sandbox key stays out of it: anyone holding it could unlock Pro with a test card.
    __RC_WEB_KEY__: JSON.stringify(process.env.VERCEL_ENV === 'production' ? brand.revenueCatWebKey : (process.env.VITE_REVENUECAT_WEB_SANDBOX_KEY ?? '')),
  },
  build: {
    rollupOptions: {
      input: { main: 'index.html', app: 'app.html', privacy: 'privacy.html', terms: 'terms.html', 'delete-account': 'delete-account.html', admin: 'admin.html' },
    },
  },
  plugins: [
    {
      name: 'brand-html',
      transformIndexHtml: (html) =>
        html
          .replaceAll('%APP_NAME%', brand.name)
          .replaceAll('%PRO_NAME%', brand.proName)
          .replaceAll('%TAGLINE%', brand.tagline)
          .replaceAll('%SUPPORT_EMAIL%', brand.supportEmail || 'the email address on our Google Play listing')
          .replaceAll('%COMPANY%', brand.company || brand.name)
          .replaceAll('%COMPANY_LOCATION%', brand.companyLocation || 'Canada')
          .replaceAll('%PLAY_URL%', `https://play.google.com/store/apps/details?id=${brand.appId}`)
          .replaceAll('%PLAY_LIVE%', brand.playLive ? 'true' : 'false')
          .replaceAll('%PRICE_MONTH%', money(prices.monthly))
          .replaceAll('%PRICE_YEAR%', money(prices.annual))
          .replaceAll('%PRICE_YEAR_PER_MONTH%', money(Math.floor((prices.annual / 12) * 100) / 100))
          .replaceAll('%PRICE_YEAR_PER_WEEK%', money(Math.floor((prices.annual / 52) * 100) / 100))
          .replaceAll('%YEAR_SAVING%', `${Math.round((1 - prices.annual / (prices.monthly * 12)) * 100)}%`)
          .replaceAll('%TRIAL_DAYS%', String(prices.trialDays))
          .replaceAll('%YEAR%', String(new Date().getFullYear())),
    },
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: false,
      includeAssets: ['logo.svg', 'apple-touch-icon.png'],
      manifest: {
        name: brand.name,
        short_name: brand.name,
        description: brand.tagline,
        theme_color: '#1a1a17',
        background_color: '#f6f4ef',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/app',
        scope: '/',
        icons: [
          { src: 'pwa-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        shortcuts: [
          { name: 'Log food', url: '/app#today', icons: [{ src: 'pwa-192.png', sizes: '192x192' }] },
          { name: 'Import recipe', url: '/app#recipes', icons: [{ src: 'pwa-192.png', sizes: '192x192' }] },
        ],
      },
      workbox: {
        skipWaiting: true,
        clientsClaim: true,
        cleanupOutdatedCaches: true,
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        globIgnores: ['**/Purchases*.js'], // the checkout: big, and useless offline
        navigateFallback: '/app.html',
        // Short links, the admin dashboard, server functions and the website's own pages must reach
        // the network (or their own cached page), never the app shell.
        navigateFallbackDenylist: [/^\/go\//, /^\/recipes(\/|$)/, /^\/admin/, /^\/api\//, /^\/$/, /^\/(privacy|terms|delete-account)(\.html)?$/],
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/(world|search)\.openfoodfacts\.org\/.*/,
            handler: 'NetworkFirst',
            options: { cacheName: 'off', networkTimeoutSeconds: 6, expiration: { maxEntries: 300, maxAgeSeconds: 60 * 60 * 24 * 30 } },
          },
        ],
      },
    }),
  ],
})
