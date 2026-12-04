// Copies the app name from brand.config.json into the Android project.
// Runs as part of `npm run android:sync`.
import { readFileSync, writeFileSync } from 'node:fs'

const brand = JSON.parse(readFileSync(new URL('../brand.config.json', import.meta.url), 'utf8'))
const file = new URL('../android/app/src/main/res/values/strings.xml', import.meta.url)
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/'/g, "\\'")
let xml = readFileSync(file, 'utf8')
xml = xml
  .replace(/(<string name="app_name">)[^<]*(<\/string>)/, `$1${esc(brand.name)}$2`)
  .replace(/(<string name="title_activity_main">)[^<]*(<\/string>)/, `$1${esc(brand.name)}$2`)
writeFileSync(file, xml)

const gradle = readFileSync(new URL('../android/app/build.gradle', import.meta.url), 'utf8')
if (!gradle.includes(`applicationId "${brand.appId}"`))
  console.warn(`\nNote: brand.config.json appId is ${brand.appId}, but the Android project still uses another id. Changing the id needs a one-time move of the Android package (see ANDROID.md).\n`)
console.log(`Android app name: ${brand.name}`)
