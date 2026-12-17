import { Check } from 'lucide-react'
import { markReviewed } from '../../db/sessions'
import type { Session } from '../../db/types'
import { t } from '../../i18n'
import { replaceRoute } from '../../ui/router'
import { attempt, showToast } from '../../ui/toast'

/** What the import was not sure about, for the user to compare with the original text. */
export function ReviewCard({ session }: { session: Session }) {
  const done = async () => {
    const undo = await attempt(markReviewed(session.id))
    if (!undo) return
    replaceRoute('history', 'review')
    showToast(t.review.checked, { undo })
  }
  return (
    <section className="notice review" aria-label={t.review.title}>
      <h2>{t.review.title}</h2>
      <ul>
        {session.review.map((doubt) => (
          <li key={doubt}>{doubt}</li>
        ))}
      </ul>
      <button type="button" className="button" onClick={() => void done()}>
        <Check aria-hidden />
        {t.review.markChecked}
      </button>
    </section>
  )
}

export function OriginalText({ text }: { text: string }) {
  return (
    <section className="original" aria-label={t.review.original} tabIndex={0}>
      <pre>{text}</pre>
    </section>
  )
}
