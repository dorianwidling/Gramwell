/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />
interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string
  readonly VITE_SUPABASE_ANON_KEY?: string
}
declare const __BUILD_TIME__: string

/** RevenueCat's public key for card checkout, or empty. See vite.config.ts. */
declare const __RC_WEB_KEY__: string
