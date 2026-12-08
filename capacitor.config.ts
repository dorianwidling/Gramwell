import type { CapacitorConfig } from '@capacitor/cli'
import { readFileSync } from 'node:fs'

// The app's name and id live in brand.config.json so they can be changed in one place.
const brand = JSON.parse(readFileSync(new URL('./brand.config.json', import.meta.url), 'utf8')) as { name: string; appId: string }

const config: CapacitorConfig = {
  appId: brand.appId,
  appName: brand.name,
  webDir: 'dist',
  android: {
    // Matches the app's light background while the web view loads.
    backgroundColor: '#f6f4ef',
  },
  plugins: {
    // Only Google sign-in is used. Leaving Facebook on bundles the Facebook SDK, which adds the
    // advertising ID (AD_ID) permission and makes Play ask us to declare ad ID use.
    SocialLogin: {
      providers: { google: true, facebook: false, apple: false, twitter: false },
    },
  },
}

export default config
