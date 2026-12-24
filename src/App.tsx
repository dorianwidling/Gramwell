import { useEffect, useState } from 'react'
import { BookOpen, CalendarDays, Carrot, Settings as Cog, TrendingUp, Zap } from 'lucide-react'
import { ToastProvider } from './components/ui'
import { Today } from './screens/Today'
import { Recipes } from './screens/Recipes'
import { Presets } from './screens/Presets'
import { Foods } from './screens/Foods'
import { Settings } from './screens/Settings'
import { Trends } from './screens/Trends'
import { startSync } from './lib/sync'
import { setKV } from './lib/db'
import { stashLinkedRecipe } from './lib/recipeLink'
import { refreshFeed } from './lib/recipeFeed'
import { backfillDetailNutrients } from './lib/backfill'
import { APP_NAME } from './lib/brand'
import { refreshPro, startPro, usePro } from './lib/pro'
import { ProSheets } from './components/ProSheets'
import { HardPaywall } from './components/HardPaywall'
import { Onboarding, SaveAccount, finishOnboarding } from './screens/Onboarding'
import { getOnboarding } from './lib/plan'
import { flushProfile } from './lib/profile'
import { track } from './lib/analytics'
import { CancelSurveyPrompt } from './components/CancelSurvey'

const TABS = [
  { id: 'today', label: 'Today', icon: CalendarDays, el: Today },
  { id: 'presets', label: 'Presets', icon: Zap, el: Presets },
  { id: 'recipes', label: 'Recipes', icon: BookOpen, el: Recipes },
  { id: 'foods', label: 'Foods', icon: Carrot, el: Foods },
  { id: 'trends', label: 'Trends', icon: TrendingUp, el: Trends },
  { id: 'settings', label: 'Settings', icon: Cog, el: Settings },
] as const
type TabId = (typeof TABS)[number]['id']

function readHash(): TabId {
  if (stashLinkedRecipe()) return 'recipes'
  const h = window.location.hash.slice(1).split('?')[0]
  const join = h.match(/^join=([A-Za-z0-9]{6})$/)
  if (join) {
    // Invite link: remember the code and open Settings to sign in and join.
    void setKV('pendingJoin', join[1].toUpperCase())
    history.replaceState(null, '', '#settings')
    return 'settings'
  }
  return (TABS.find((t) => t.id === h)?.id ?? 'today') as TabId
}

/**
 * The gate. Gramwell is subscription-only:
 * new here -> onboarding (plan + account) -> hard paywall -> the app.
 * Signed out but onboarded before -> sign in -> paywall or app.
 */
export default function App() {
  const pro = usePro()
  const [onboarded, setOnboarded] = useState<boolean>()
  useEffect(() => {
    void startSync()
    void startPro()
    void getOnboarding().then((s) => setOnboarded(s.done))
  }, [])

  // Back from Google on the web: the page reloaded signed in, so save the plan they built before leaving.
  useEffect(() => {
    if (pro.signedIn && onboarded === false) {
      track('sign_up', { method: 'google' })
      void finishOnboarding().then(() => setOnboarded(true))
    }
    // Sign-up details that didn't reach the server last time (offline at sign-up) go now.
    if (pro.signedIn) void flushProfile()
  }, [pro.signedIn, onboarded])

  const signedIn = () => {
    setOnboarded(true)
    void refreshPro()
  }
  let screen
  if (pro.loading || onboarded === undefined) screen = <div className="splash"><img src="/logo.svg" width={56} height={56} alt="" /></div>
  else if (pro.pro) screen = <Main />
  else if (!pro.signedIn) screen = onboarded ? <div className="ob"><SaveAccount onSignedIn={signedIn} title="Welcome back" /></div> : <Onboarding onSignedIn={signedIn} />
  else screen = <HardPaywall />

  return <ToastProvider>{screen}</ToastProvider>
}

function Main() {
  const [tab, setTab] = useState<TabId>(readHash)
  useEffect(() => {
    const on = () => setTab(readHash())
    window.addEventListener('hashchange', on)
    void backfillDetailNutrients()
    void refreshFeed()
    return () => window.removeEventListener('hashchange', on)
  }, [])
  const go = (id: TabId) => {
    window.location.hash = id
    window.scrollTo({ top: 0 })
  }
  const Screen = TABS.find((t) => t.id === tab)!.el

  return (
    <>
      <div className="shell">
        <nav className="sidebar" aria-label="Main">
          <div className="brand">
            <img src="/logo.svg" width={30} height={30} alt="" style={{ borderRadius: 9, boxShadow: '0 0 0 1px var(--line)' }} />
            {APP_NAME}
          </div>
          {TABS.map((t) => (
            <button key={t.id} className="side-link" aria-current={tab === t.id ? 'page' : undefined} onClick={() => go(t.id)}>
              <t.icon /> {t.label}
            </button>
          ))}
        </nav>
        <main className="main">
          <Screen />
        </main>
        <nav className="tabbar" aria-label="Main">
          {TABS.map((t) => (
            <button key={t.id} className="tab" aria-current={tab === t.id ? 'page' : undefined} onClick={() => go(t.id)}>
              <t.icon /> {t.label}
            </button>
          ))}
        </nav>
      </div>
      <ProSheets />
      <CancelSurveyPrompt />
    </>
  )
}
