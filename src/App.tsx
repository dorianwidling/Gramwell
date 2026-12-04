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
import { backfillDetailNutrients } from './lib/backfill'
import { APP_NAME } from './lib/brand'
import { startPro } from './lib/pro'
import { ProSheets } from './components/ProSheets'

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

export default function App() {
  const [tab, setTab] = useState<TabId>(readHash)
  useEffect(() => {
    const on = () => setTab(readHash())
    window.addEventListener('hashchange', on)
    void startSync()
    void backfillDetailNutrients()
    void startPro()
    return () => window.removeEventListener('hashchange', on)
  }, [])
  const go = (id: TabId) => {
    window.location.hash = id
    window.scrollTo({ top: 0 })
  }
  const Screen = TABS.find((t) => t.id === tab)!.el

  return (
    <ToastProvider>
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
    </ToastProvider>
  )
}
