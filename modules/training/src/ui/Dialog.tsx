import { X } from 'lucide-react'
import { useEffect, useId, useRef, type ReactNode } from 'react'
import { t } from '../i18n'

interface Props {
  title: string
  onClose: () => void
  children: ReactNode
  /** Fills a phone screen, for long lists. */
  tall?: boolean
  /** Close when the area around it is pressed. Off for forms, so typed text is not lost by accident. */
  lightDismiss?: boolean
}

/** A sheet at the bottom of a phone screen, a centered window on a computer. Escape and Android's Back close it. */
export function Dialog({ title, onClose, children, tall, lightDismiss }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])

  return (
    <dialog
      ref={ref}
      className={tall ? 'dialog dialog-tall' : 'dialog'}
      aria-labelledby={titleId}
      onClose={(event) => {
        // Ignore nested dialogs, and React's development-only second mount.
        if (event.target === event.currentTarget && !event.currentTarget.open) onClose()
      }}
      onPointerDown={(event) => {
        if (lightDismiss && event.target === event.currentTarget) onClose()
      }}
    >
      <div className="dialog-frame">
        <header className="dialog-header">
          <h2 id={titleId} tabIndex={-1}>
            {title}
          </h2>
          <button type="button" className="icon-button" onClick={onClose} aria-label={t.common.close}>
            <X aria-hidden />
          </button>
        </header>
        <div className="dialog-body">{children}</div>
      </div>
    </dialog>
  )
}
