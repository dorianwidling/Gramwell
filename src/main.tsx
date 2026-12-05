import { Component, StrictMode, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'
import { Capacitor } from '@capacitor/core'
import { App as NativeApp } from '@capacitor/app'
import { registerSW } from 'virtual:pwa-register'
import { startAnalytics } from './lib/analytics'

startAnalytics()

// Web/PWA only: keep the installed app current: check for a new version on launch, whenever the
// app comes back to the foreground, and hourly; reload as soon as one is ready.
// The Android app ships its files inside the app and updates through Google Play instead.
if (!Capacitor.isNativePlatform()) {
const updateSW = registerSW({
  immediate: true,
  onNeedRefresh() {
    void updateSW(true)
  },
  onRegisteredSW(_url, reg) {
    if (!reg) return
    const check = () => void reg.update().catch(() => {})
    setInterval(check, 60 * 60 * 1000)
    document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && check())
  },
})
}

// Android back button: close the open sheet first, then go back a tab, then leave the app.
if (Capacitor.isNativePlatform()) {
  void NativeApp.addListener('backButton', ({ canGoBack }) => {
    if (document.querySelector('.scrim')) window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    else if (canGoBack) history.back()
    else void NativeApp.exitApp()
  })
}

/** If anything throws while rendering, show a way back instead of a blank screen. */
class CrashScreen extends Component<{ children: ReactNode }, { error?: Error }> {
  state: { error?: Error } = {}
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  componentDidCatch(error: Error) {
    console.error('App crashed', error)
  }
  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="splash" style={{ padding: 24, textAlign: 'center' }}>
        <div className="col gap-12" style={{ alignItems: 'center', maxWidth: 320 }}>
          <div className="h2">Something went wrong</div>
          <div className="small muted">Your log is saved on this device. Reload to carry on.</div>
          <button className="btn btn-accent" onClick={() => window.location.reload()}>
            Reload
          </button>
        </div>
      </div>
    )
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <CrashScreen>
      <App />
    </CrashScreen>
  </StrictMode>,
)
