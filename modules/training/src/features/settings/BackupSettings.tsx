import { Download, Upload } from 'lucide-react'
import { useState } from 'react'
import { backupToText, createBackup, restoreBackup, type Backup } from '../../db/backup'
import { useData } from '../../db/DataProvider'
import { db } from '../../db/db'
import { formatDay, formatTime } from '../../domain/format'
import { toLocalInput } from '../../domain/time'
import { t } from '../../i18n'
import { Dialog } from '../../ui/Dialog'
import { readLocal, writeLocal } from '../../ui/storage'
import { attempt, showToast } from '../../ui/toast'
import { clearSessionState } from '../session/drafts'
import { BackupFileButton } from './BackupFileButton'

const LAST_EXPORT = 'last-export'

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export function BackupSettings() {
  const { sessions, exercises, routines, bodyWeights, plans } = useData()
  const [lastExport, setLastExport] = useState(() => readLocal<string>(LAST_EXPORT))
  const [found, setFound] = useState<Backup | null>(null)
  const [error, setError] = useState<string | null>(null)

  const save = async () => {
    const backup = await attempt(createBackup(db))
    if (!backup) return
    const stamp = toLocalInput(backup.exportedAt).replace('T', '-').replace(':', '')
    download(`sports-tracker-${stamp}.json`, backupToText(backup))
    writeLocal(LAST_EXPORT, backup.exportedAt)
    setLastExport(backup.exportedAt)
    showToast(t.settings.exported)
  }

  const restore = async (backup: Backup) => {
    const previous = await attempt(createBackup(db))
    if (!previous) return
    const done = await attempt(restoreBackup(db, backup).then(() => true))
    setFound(null)
    if (!done) return
    clearSessionState()
    showToast(t.settings.restored, { undo: () => restoreBackup(db, previous), seconds: 20 })
  }

  const inApp = t.settings.contents(sessions.length, exercises.length, routines.length, bodyWeights.length, plans.length)
  const moment = (iso: string) => `${formatDay(iso)}, ${formatTime(iso)}`

  return (
    <section>
      <h2>{t.settings.backup}</h2>
      <p>{t.settings.backupText}</p>
      <p className="muted">
        {inApp}.{' '}
        {lastExport ? t.settings.lastExport(moment(lastExport)) : t.settings.neverExported}
      </p>
      <div className="button-row">
        <button type="button" className="button button-primary" onClick={() => void save()}>
          <Download aria-hidden />
          {t.settings.export}
        </button>
        <BackupFileButton label={t.settings.import} Icon={Upload} onFound={setFound} onError={setError} />
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {found && (
        <Dialog title={t.settings.restoreTitle} onClose={() => setFound(null)}>
          <p>{t.settings.restoreText}</p>
          <dl className="compare">
            <dt>{t.settings.inFile}</dt>
            <dd>
              {t.settings.contents(
                found.data.sessions.length,
                found.data.exercises.length,
                found.data.routines?.length,
                found.data.bodyWeights?.length,
                found.data.plans?.length,
              )}
              <small>{t.settings.savedOn(moment(found.exportedAt))}</small>
            </dd>
            <dt>{t.settings.inApp}</dt>
            <dd>{inApp}</dd>
          </dl>
          {!found.data.routines && routines.length > 0 && <p className="notice">{t.settings.keepsRoutines}</p>}
          {!found.data.bodyWeights && bodyWeights.length > 0 && <p className="notice">{t.settings.keepsBodyWeights}</p>}
          {!found.data.plans && plans.length > 0 && <p className="notice">{t.settings.keepsPlans}</p>}
          <div className="dialog-actions">
            <button type="button" className="button" onClick={() => setFound(null)}>
              {t.common.cancel}
            </button>
            <button type="button" className="button button-danger-solid" onClick={() => void restore(found)}>
              {t.settings.restoreConfirm}
            </button>
          </div>
        </Dialog>
      )}
    </section>
  )
}
