import { liveQuery } from 'dexie'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { db } from './db/db'
import type { Weights } from './domain/bodyWeight'
import { connect, type Request } from './sync/remote'
import { startSync, syncNow } from './sync/sync'
import base from './styles.css?inline'
import crimson from './crimson.css?inline'
import hostStyles from './host.css?inline'

let connected = false

/** Only the session times cross the boundary to the home card. */
export function initialize(send: Request, report: (data: { completed: string[], active: boolean }) => void, isOpen: () => boolean) {
  if (connected) {
    void syncNow()
    return
  }
  connected = true
  connect(send)
  startSync(isOpen)
  liveQuery(() => db.sessions.toArray()).subscribe({
    next: (sessions) => report({
      completed: sessions.filter(s => s.endedAt !== null).map(s => s.startedAt),
      active: sessions.some(s => s.endedAt === null),
    }),
    error: () => undefined, // DataProvider shows storage errors.
  })
}

/** The host owns the URL, top bar, colour scheme and lifetime of this root. */
export function mount(host: HTMLElement) {
  const shadow = host.attachShadow({mode: 'open'})
  const style = document.createElement('style')
  style.textContent = [base, crimson, hostStyles].join('\n')
  const target = document.createElement('div')
  target.className = 'training'
  shadow.append(style, target)
  const theme = () => { target.dataset.theme = document.documentElement.dataset.theme ?? 'light' }
  const observer = new MutationObserver(theme)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
  theme()
  const root = createRoot(target)
  return {
    render(route: string[], weights: Weights) {
      root.render(<App route={route} weights={weights} />)
    },
    unmount() { observer.disconnect(); root.unmount() },
  }
}
