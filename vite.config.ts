import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { readFileSync } from 'node:fs'

// The app's name lives in brand.config.json; %APP_NAME% in the HTML pages is replaced with it.
const brand = JSON.parse(readFileSync(new URL('./brand.config.json', import.meta.url), 'utf8')) as { name: string; tagline: string; proName: string; supportEmail: string }

export default defineConfig({
  define: { __BUILD_TIME__: JSON.stringify(new Date().toISOString()) },
  build: {
    rollupOptions: {
      input: { main: 'index.html', privacy: 'privacy.html', terms: 'terms.html', 'delete-account': 'delete-account.html', admin: 'admin.html' },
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
          .replaceAll('%SUPPORT_EMAIL%', brand.supportEmail || 'the email address on our Google Play listing'),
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
        start_url: '/',
        icons: [
          { src: 'pwa-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        shortcuts: [
          { name: 'Log food', url: '/#today', icons: [{ src: 'pwa-192.png', sizes: '192x192' }] },
          { name: 'Import recipe', url: '/#recipes', icons: [{ src: 'pwa-192.png', sizes: '192x192' }] },
        ],
      },
      workbox: {
        skipWaiting: true,
        clientsClaim: true,
        cleanupOutdatedCaches: true,
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        navigateFallback: '/index.html',
        // Short links, the admin dashboard and server functions must reach the network, not the app shell.
        navigateFallbackDenylist: [/^\/go\//, /^\/admin/, /^\/api\//],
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
