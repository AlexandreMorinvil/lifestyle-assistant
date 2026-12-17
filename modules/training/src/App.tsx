import { DataCenter } from './features/settings/DataCenter'
import { Component, type ReactNode } from 'react'
import { DataProvider, useData } from './db/DataProvider'
import type { Weights } from './domain/bodyWeight'
import type { Session } from './db/types'
import { formatClock, formatCountdown } from './domain/time'
import { ExercisesScreen } from './features/exercises/ExercisesScreen'
import { HistoryScreen } from './features/history/HistoryScreen'
import { ProgressScreen } from './features/progress/ProgressScreen'
import { TypeScreen } from './features/progress/TypeScreen'
import { RestAlarm, restLeft, useRest } from './features/session/Rest'
import { SessionScreen } from './features/session/SessionScreen'
import { useSyncStatus } from './sync/sync'
import { SettingsScreen } from './features/settings/SettingsScreen'
import { TodayScreen } from './features/today/TodayScreen'
import { t } from './i18n'
import { EmptyState } from './ui/controls'
import { useNow } from './ui/hooks'
import { Plate } from './ui/Plate'
import { linkTo } from './ui/router'
import { Toaster } from './ui/toast'

export function App({route, weights}: {route: string[], weights: Weights}) {
  return (
    <ErrorBoundary>
      <DataProvider weights={weights} fallback={<p className="loading">{t.common.loading}</p>}>
        <Shell route={route} />
      </DataProvider>
      <Toaster />
    </ErrorBoundary>
  )
}

function Shell({ route }: {route: string[]}) {
  const status = useSyncStatus()
  const { active, allActive } = useData()
  const [section, id] = route
  const opened = section === 'session' ? allActive.find((session) => session.id === id) : undefined
  const inActive = opened !== undefined
  const training = opened ?? active
  const elsewhere = allActive.find((session) => session.id !== id)

  return (
    <div className={inActive ? 'shell shell-focus' : 'shell'}>
      {training && <RestAlarm session={training} />}
      {elsewhere && section !== 'today' && <ActiveLink session={elsewhere} />}
      <div className="content">
        {['outdated', 'ahead', 'failed', 'unreachable'].includes(status) && (
          <div className="app-notice" role="status"><p>{t.sync.status[status]}</p><a href="#/settings/backend">Connection</a></div>
        )}
        <ErrorBoundary key={section}>
          <Screen section={section} id={id} />
        </ErrorBoundary>
      </div>
    </div>
  )
}

function Screen({ section, id }: { section: string | undefined; id: string | undefined }) {
  if (!section || section === 'today') return <TodayScreen />
  if (section === 'session' && id) return <SessionScreen id={id} />
  if (section === 'history') return <HistoryScreen review={id === 'review'} />
  if (section === 'progress') return id ? <TypeScreen key={id} id={id} /> : <ProgressScreen />
  if (section === 'exercises') return <ExercisesScreen id={id} />
  if (section === 'data') return <DataCenter />
  if (section === 'settings') return <SettingsScreen />
  return (
    <main className="page">
      <EmptyState title={t.errors.notFound} />
      <a className="button" href={linkTo()}>
        {t.nav.today}
      </a>
    </main>
  )
}

/** The way back to the session from every other screen. Today has its own, larger one. */
function ActiveLink({ session }: { session: Session }) {
  const { typeById } = useData()
  const now = useNow(1000)
  const type = typeById.get(session.typeId)
  const rest = useRest(session)
  const left = rest ? restLeft(rest, now) : 0
  return (
    <a className="active-link" href={linkTo('session', session.id)}>
      <Plate type={type} size={24} />
      <span>
        {type?.name ?? t.errors.unknownType}
        <small>{left > 0 ? t.rest.left(formatCountdown(left)) : t.nav.active}</small>
      </span>
      <span className="elapsed">{formatClock(now.getTime() - Date.parse(session.startedAt))}</span>
    </a>
  )
}

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children
    // Dexie's errors mean the storage could not be opened; anything else is a bug on one screen.
    const storage = /Dexie|Database|OpenFailed|MissingAPI|InvalidState|Version|Upgrade/.test(error.name)
    return (
      <main className="page">
        <EmptyState title={t.errors.crashTitle}>{storage ? t.errors.storageFailed : t.errors.crashText}</EmptyState>
        <button type="button" className="button button-primary" onClick={() => window.location.reload()}>
          {t.errors.reload}
        </button>
      </main>
    )
  }
}
