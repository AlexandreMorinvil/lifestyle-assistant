import { X } from 'lucide-react'
import { useEffect } from 'react'
import { useData } from '../../db/DataProvider'
import type { Exercise, Session } from '../../db/types'
import { followsButton, restAfterLastSet, type ManualRest } from '../../domain/rest'
import { formatClock, formatCountdown } from '../../domain/time'
import { t } from '../../i18n'
import { useNow } from '../../ui/hooks'
import { adjustRest, REST_STEP, saveManualRest, useAdjusted, useManualRest } from './restState'

const PATTERN = [300, 150, 300, 150, 300]
/** A timer can fire late, when the phone was asleep. By then a vibration would only be confusing. */
const TOO_LATE = 5_000
/** How long "Rest over" stays if no other set is logged. */
const LINGER = 10 * 60_000
/** "Skip" appears where "Start rest" was, so a double tap must not press both. */
const DOUBLE_TAP = 600

interface RunningRest {
  change: (seconds: number) => void
  close: () => void
  total: number // ms
  endsAt: number
}

export function useRest(session: Session): RunningRest | null {
  const { exerciseById, settings } = useData()
  const rest = restAfterLastSet(session, exerciseById, settings.rest)
  const adjusted = useAdjusted(rest?.setId)
  const manual = useManualRest()
  if (followsButton(session, manual, settings.restStart)) return manual.closedAt ? null : fromButton(manual)
  if (settings.restStart === 'manual' || !rest || adjusted?.closed) return null
  const { setId } = rest
  const extra = adjusted?.extra ?? 0
  const total = (rest.seconds + extra) * 1000
  return {
    total,
    endsAt: Date.parse(rest.startedAt) + total,
    change: (seconds) => adjustRest({ setId, extra: extra + seconds, closed: false }),
    close: () => adjustRest({ setId, extra, closed: true }),
  }
}

function fromButton(manual: ManualRest): RunningRest {
  const startedAt = Date.parse(manual.startedAt)
  const total = manual.seconds * 1000
  return {
    total,
    endsAt: startedAt + total,
    change: (seconds) => saveManualRest({ ...manual, seconds: manual.seconds + seconds }),
    close: () => {
      if (Date.now() - startedAt >= DOUBLE_TAP) saveManualRest({ ...manual, closedAt: new Date().toISOString() })
    },
  }
}

/** The clock is read a moment before the set is logged, so more than the whole rest could seem to be left. */
export const restLeft = ({ endsAt, total }: RunningRest, now: Date) => Math.min(total, endsAt - now.getTime())

/**
 * Vibrates when the rest ends, on every screen of the app. A phone only lets a page vibrate while
 * it is on screen, so the screen is kept on until then.
 */
export function RestAlarm({ session }: { session: Session }) {
  const endsAt = useRest(session)?.endsAt
  useEffect(() => {
    const left = (endsAt ?? 0) - Date.now()
    if (endsAt === undefined || left <= 0) return
    let lock: WakeLockSentinel | undefined
    let finished = false
    const keepScreenOn = async () => {
      if (document.visibilityState !== 'visible') return
      try {
        const granted = await navigator.wakeLock?.request('screen')
        if (finished) void granted?.release()
        else lock = granted
      } catch {
        // Refused, for example to save the battery. The timer works without it.
      }
    }
    const finish = () => {
      if (finished) return
      finished = true
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', keepScreenOn)
      void lock?.release()
    }
    const timer = setTimeout(() => {
      finish()
      if (Date.now() - endsAt < TOO_LATE) navigator.vibrate?.(PATTERN)
    }, left)
    // The phone takes the permission back whenever the app leaves the screen.
    document.addEventListener('visibilitychange', keepScreenOn)
    void keepScreenOn()
    return finish
  }, [endsAt])
  return null
}

/**
 * The time left, then the time since it ended, until the next set. With the button, it is always there:
 * the rest it starts is the one of the open exercise.
 */
export function RestBar({ session, exercise }: { session: Session; exercise: Exercise | undefined }) {
  const { settings } = useData()
  const rest = useRest(session)
  const now = useNow(250)
  const left = rest ? restLeft(rest, now) : 0

  const seconds = exercise?.rest ?? settings.rest
  const startButton = settings.restStart !== 'auto' && seconds > 0 && (
    <button
      type="button"
      className="rest-start"
      onClick={() => saveManualRest({ sessionId: session.id, startedAt: new Date().toISOString(), seconds })}
    >
      {t.rest.start}
    </button>
  )
  if (!rest || left < -LINGER)
    return startButton ? (
      <section className="rest-bar" aria-label={t.rest.title}>
        <p>
          <span>{t.rest.running}</span>
          <strong>{formatCountdown(seconds * 1000)}</strong>
        </p>
        {startButton}
      </section>
    ) : null
  const over = left <= 0

  // Never before now: a rest made shorter than what has passed is simply over.
  const change = (by: number) => rest.change(Math.max(-Math.max(0, rest.endsAt - Date.now()) / 1000, by))

  return (
    <section className="rest-bar" aria-label={t.rest.title} data-over={over || undefined}>
      <p>
        {/* Read out only when it changes: not every second. */}
        <span role="status">{over ? t.rest.over : t.rest.running}</span>
        <strong>{over ? `+${formatClock(-left)}` : formatCountdown(left)}</strong>
      </p>
      {over ? (
        <>
          {startButton}
          <button type="button" className="icon-button" aria-label={t.rest.close} onClick={rest.close}>
            <X aria-hidden />
          </button>
        </>
      ) : (
        <>
          <button type="button" aria-label={t.rest.shorterLabel(REST_STEP)} onClick={() => change(-REST_STEP)}>
            {t.rest.shorter(REST_STEP)}
          </button>
          <button type="button" aria-label={t.rest.longerLabel(REST_STEP)} onClick={() => change(REST_STEP)}>
            {t.rest.longer(REST_STEP)}
          </button>
          <button type="button" onClick={rest.close}>
            {t.rest.skip}
          </button>
        </>
      )}
      {!over && <i style={{ transform: `scaleX(${left / rest.total})` }} aria-hidden />}
    </section>
  )
}
