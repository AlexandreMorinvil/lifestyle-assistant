import { Download } from 'lucide-react'
import { linkTo } from '../../ui/router'
import { RestSettings } from './RestSettings'
import { RoutineSettings } from './RoutineSettings'
import { SessionTypeSettings } from './SessionTypeSettings'
import { SyncSettings } from './SyncSettings'

export function SettingsScreen() {
  return (
    <main className="page settings">
      <div className="title-row"><h1>Training settings</h1>
        <a className="button" href={linkTo("data")}><Download />Export &amp; import</a>
      </div>
      <div className="settings-columns">
        <SessionTypeSettings />
        <RoutineSettings />
        <RestSettings />
        <SyncSettings />
      </div>
    </main>
  )
}
