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
