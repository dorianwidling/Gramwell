// The Android app opens dist/index.html. On the web that's the website and the app is app.html,
// so for the Android build the app takes index.html's place. Runs as part of `npm run android:sync`.
import { copyFileSync, existsSync } from 'node:fs'

const dist = new URL('../dist/', import.meta.url)
if (!existsSync(new URL('app.html', dist))) {
  console.error('dist/app.html is missing. Run `npm run build` first.')
  process.exit(1)
}
copyFileSync(new URL('app.html', dist), new URL('index.html', dist))
console.log('Android entry: dist/index.html is now the app')
