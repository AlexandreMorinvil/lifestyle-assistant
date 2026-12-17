import { useState } from 'react'
import { useData } from '../../db/DataProvider'
import { updateSettings } from '../../db/library'
import type { RestStart } from '../../db/types'
import { t } from '../../i18n'
import { Segmented, TimeField } from '../../ui/controls'
import { attempt } from '../../ui/toast'
import { REST_STEP } from '../session/restState'

export function RestSettings() {
  const { settings } = useData()
  // Kept apart while typing: the saved value arrives a moment later, and an emptied box is not a 0.
  const [typed, setTyped] = useState<{ rest: number | undefined } | null>(null)
  const rest = typed ? typed.rest : settings.rest
  const settle = () => {
    // Not before the save has arrived, or the old value would show again for an instant.
    if (typed && (typed.rest === undefined || typed.rest === settings.rest)) setTyped(null)
  }
  return (
    <section>
      <h2>{t.rest.title}</h2>
      <p>{t.rest.settingsText}</p>
      <Segmented<RestStart>
        label={t.rest.startsWith}
        value={settings.restStart}
        options={(['auto', 'manual', 'both'] as const).map((value) => ({ value, label: t.rest.starts[value] }))}
        onChange={(restStart) => void attempt(updateSettings({ restStart }))}
      />
      <p className="hint">{t.rest.startsText[settings.restStart]}</p>
      <div className="rest-setting" onBlur={settle}>
        <TimeField
          label={t.rest.usual}
          value={rest}
          step={REST_STEP}
          onChange={(value) => {
            setTyped({ rest: value })
            if (value !== undefined) void attempt(updateSettings({ rest: value }))
          }}
        />
      </div>
      <p className="hint">{rest === 0 ? t.rest.off : t.rest.settingsHint}</p>
    </section>
  )
}
