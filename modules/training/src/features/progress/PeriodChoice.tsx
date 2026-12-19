import { useState } from 'react'
import { PERIODS, type PeriodChoice as Period } from '../../domain/stats'
import { t } from '../../i18n'
import { Segmented } from '../../ui/controls'
import { readLocal, writeLocal } from '../../ui/storage'

const KEY = 'progress-period'

/** The period of every progress page, remembered on this device. */
export function usePeriod(local?: Period) {
  const [period, setPeriod] = useState<Period>(() => {
    if (local) return local
    const saved = readLocal<Period>(KEY)
    return saved && PERIODS.includes(saved) ? saved : 'month'
  })
  const choose = (value: Period) => {
    if (!local) writeLocal(KEY, value)
    setPeriod(value)
  }
  return [period, choose] as const
}

interface Props {
  value: Period
  onChange: (value: Period) => void
}

export const PeriodChoice = ({ value, onChange }: Props) => (
  <Segmented
    label={t.progress.range}
    value={value}
    options={PERIODS.map((period) => ({ value: period, label: t.progress.ranges[period] }))}
    onChange={onChange}
  />
)

/** In place of a chart that would be empty, with the way out. */
export const NothingInPeriod = ({ value, onChange }: Props) => (
  <p className="muted">
    {t.progress.nonePeriod(t.progress.ranges[value])}{' '}
    <button type="button" className="text-button" onClick={() => onChange('all')}>
      {t.progress.showAllTime}
    </button>
  </p>
)
