import type { LucideIcon } from 'lucide-react'
import { useRef } from 'react'
import { BackupError, parseBackup, type Backup } from '../../db/backup'
import { t } from '../../i18n'

interface Props {
  label: string
  Icon: LucideIcon
  onFound: (backup: Backup) => void
  /** Called with a message, or with null when a new file is being read. */
  onError: (message: string | null) => void
}

/** Asks for a file of this app and checks it fully before passing it on. */
export function BackupFileButton({ label, Icon, onFound, onError }: Props) {
  const input = useRef<HTMLInputElement>(null)

  const read = async (file: File) => {
    onError(null)
    try {
      onFound(parseBackup(await file.text()))
    } catch (problem) {
      onError(problem instanceof BackupError ? problem.message : t.settings.backupErrors.notJson)
    }
  }

  return (
    <>
      <button type="button" className="button" onClick={() => input.current?.click()}>
        <Icon aria-hidden />
        {label}
      </button>
      <input
        ref={input}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={(event) => {
          const file = event.currentTarget.files?.[0]
          // Allows choosing the same file again.
          event.currentTarget.value = ''
          if (file) void read(file)
        }}
      />
    </>
  )
}
