// One place for the app's name and store-facing links. Edit brand.config.json to rename the app.
import brand from '../../brand.config.json'

export const APP_NAME: string = brand.name
export const PRO_NAME: string = brand.proName
import { Capacitor } from '@capacitor/core'

/** Where links people open in a browser should point. Inside the Android app the page origin is a local address. */
export const WEB_URL: string = brand.webUrl
export const isNativeApp = (): boolean => Capacitor.isNativePlatform()
export const publicOrigin = (): string => (isNativeApp() ? WEB_URL : window.location.origin)
export const PRIVACY_URL: string = brand.privacyUrl
export const TERMS_URL: string = brand.termsUrl
export const SOCIAL_PROOF: string = brand.socialProof
/** Shown when the store can't be reached (and on the web). The store's own prices win in the app. */
export const DISPLAY_PRICES: { currency: string; monthly: number; annual: number; trialDays: number } = brand.displayPrices
export const PLAY_URL = `https://play.google.com/store/apps/details?id=${brand.appId}`
/** The Web OAuth client ID from Google Cloud. Empty hides "Continue with Google". It's public, not a secret. */
export const GOOGLE_WEB_CLIENT_ID: string = brand.googleWebClientId
/** Oura needs an approved Oura API app before it works for everyone (see ANDROID.md). Hidden until then. */
export const OURA_ENABLED: boolean = !!brand.ouraEnabled
/** Shown in Settings → Help & feedback when set. */
export const SUPPORT_EMAIL: string = brand.supportEmail
/** Who runs the app and their mailing address. Shown under the email opt-in, where Canada's anti-spam law wants both. */
export const COMPANY: string = brand.company
export const COMPANY_ADDRESS: string = brand.companyLocation
