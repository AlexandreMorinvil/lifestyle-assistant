import { FilePlus2 } from 'lucide-react'
import { useState } from 'react'
import type { Backup } from '../../db/backup'
import { db } from '../../db/db'
import { importSessions, planImport, type ImportPlan } from '../../db/importSessions'
import { formatLongDate } from '../../domain/format'
import { t } from '../../i18n'
import { Dialog } from '../../ui/Dialog'
import { navigate } from '../../ui/router'
import { attempt, showToast } from '../../ui/toast'
import { BackupFileButton } from './BackupFileButton'

/** Adds sessions from a file to those in the app, unlike a restore, which replaces everything. */
export function ImportSettings() {
  const [found, setFound] = useState<{ backup: Backup; plan: ImportPlan } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const close = () => setFound(null)

  const prepare = async (backup: Backup) => {
    const plan = await attempt(planImport(db, backup))
    if (plan) setFound({ backup, plan })
  }

  const add = async (backup: Backup) => {
    if (busy) return
    setBusy(true)
    const result = await attempt(importSessions(db, backup))
    setBusy(false)
    close()
    if (!result) return
    navigate('history')
    showToast(t.importing.done(result.added), { undo: result.undo, seconds: 20 })
  }

  return (
    <section>
      <h2>{t.importing.title}</h2>
      <p>{t.importing.text}</p>
      <div className="button-row">
        <BackupFileButton
          label={t.importing.button}
          Icon={FilePlus2}
          onFound={(backup) => void prepare(backup)}
          onError={setError}
        />
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {found && <ImportDialog plan={found.plan} onClose={close} onAdd={() => void add(found.backup)} />}
    </section>
  )
}

function ImportDialog({ plan, onClose, onAdd }: { plan: ImportPlan; onClose: () => void; onAdd: () => void }) {
  const { sessions, exercises, alreadyThere, different } = plan
  if (!sessions.length)
    return (
      <Dialog title={t.importing.nothingTitle} onClose={onClose}>
        <p>{alreadyThere ? t.importing.nothingNew : t.importing.empty}</p>
        <div className="dialog-actions">
          <button type="button" className="button button-primary" onClick={onClose}>
            {t.common.close}
          </button>
        </div>
      </Dialog>
    )

  const dates = sessions.map((session) => session.startedAt).sort()
  const toReview = sessions.filter((session) => session.review.length > 0).length
  return (
    <Dialog title={t.importing.question(sessions.length)} onClose={onClose}>
      <p>{t.importing.keeps}</p>
      <dl className="compare">
        <dt>{t.importing.toAdd}</dt>
        <dd>
          {t.history.count(sessions.length)}
          <small>{t.importing.range(formatLongDate(dates[0]), formatLongDate(dates.at(-1)!))}</small>
        </dd>
        {alreadyThere > 0 && (
          <>
            <dt>{t.importing.alreadyThere}</dt>
            <dd>{t.history.count(alreadyThere)}</dd>
          </>
        )}
        {exercises.length > 0 && (
          <>
            <dt>{t.importing.newExercises}</dt>
            <dd>{exercises.map((exercise) => exercise.name).join(', ')}</dd>
          </>
        )}
        {toReview > 0 && (
          <>
            <dt>{t.review.title}</dt>
            <dd>
              {t.history.count(toReview)}
              <small>{t.importing.reviewHint}</small>
            </dd>
          </>
        )}
      </dl>
      {different.length > 0 && <p className="notice">{t.importing.different(different.join(', '))}</p>}
      <div className="dialog-actions">
        <button type="button" className="button" onClick={onClose}>
          {t.common.cancel}
        </button>
        <button type="button" className="button button-primary" onClick={onAdd}>
          {t.importing.confirm(sessions.length)}
        </button>
      </div>
    </Dialog>
  )
}
