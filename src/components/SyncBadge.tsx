import { useEffect, useState } from 'react'
import { Cloud, CloudOff, RefreshCw } from 'lucide-react'
import { onSyncState, syncNow, type SyncState } from '../lib/sync'

export function SyncBadge() {
  const [s, setS] = useState<SyncState>({ status: 'off' })
  useEffect(() => onSyncState(setS), [])
  if (s.status === 'off' || s.status === 'signed-out') return null
  const label = { syncing: 'Syncing', synced: 'Synced', offline: 'Offline', error: 'Sync paused' }[s.status]
  const Icon = s.status === 'syncing' ? RefreshCw : s.status === 'synced' ? Cloud : CloudOff
  return (
    <button className="badge" title={s.message ?? label} onClick={() => void syncNow()} style={{ gap: 5, height: 26, padding: '0 10px' }}>
      <Icon size={13} style={s.status === 'syncing' ? { animation: 'spin 1s linear infinite' } : undefined} />
      {label}
    </button>
  )
}
