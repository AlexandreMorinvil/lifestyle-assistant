import { Plus } from 'lucide-react'
import { useId, useState } from 'react'
import { useData } from '../../db/DataProvider'
import { addBodyWeight, deleteBodyWeight, updateBodyWeight } from '../../db/library'
import type { BodyWeight, Unit } from '../../db/types'
import { dayOf, FIRST_DAY, momentOf, usualBodyUnit } from '../../domain/bodyWeight'
import { formatAgo, formatDay } from '../../domain/format'
import { convert } from '../../domain/progress'
import { t } from '../../i18n'
import { NumberField, Segmented } from '../../ui/controls'
import { Dialog } from '../../ui/Dialog'
import { attempt, showToast } from '../../ui/toast'
import { ValueChart } from './ValueChart'

const weightText = ({ weight, unit }: Pick<BodyWeight, 'weight' | 'unit'>) => t.format.weight(weight, unit, 'total')

/** Manage historical tracker readings separately from Body measurements. */
export function BodyWeightSection() {
  const { bodyWeights, bodyWeightAt } = useData()
  const [editing, setEditing] = useState<BodyWeight | 'new' | null>(null)
  const [all, setAll] = useState(false)
  const last = bodyWeights.at(-1)
  const current = bodyWeightAt(new Date().toISOString())
  return (
    <section className="body-weight" aria-labelledby="body-weight-title">
      <h2 id="body-weight-title">{t.bodyWeight.title}</h2>
      <p>{current && <strong>{weightText(current)} · </strong>}Training uses the latest Body reading up to each workout day. Earlier workouts use Training weights.</p>
      <a href="#/body/overview" className="button">Open Body</a>
      <h3>Training weights</h3>
      {last ? (
        <p>
          <strong>{weightText(last)}</strong> · {formatAgo(last.at)}
        </p>
      ) : (
        <p className="hint">Add a weight here only for workouts before your first Body reading.</p>
      )}
      <button type="button" className="button" onClick={() => setEditing('new')}>
        <Plus aria-hidden />
        {t.bodyWeight.add}
      </button>
      {last && bodyWeights.length > 1 && (
        <ValueChart
          points={bodyWeights.map(({ id, at, weight, unit }) => ({ key: id, at, value: convert(weight, unit, last.unit) }))}
          name={t.bodyWeight.title}
          axis={t.units[last.unit]}
          scale="weight"
          describe={(weight) => weightText({ weight, unit: last.unit })}
        />
      )}
      {last && (
        <button type="button" className="text-button" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? t.bodyWeight.hide : t.bodyWeight.show(bodyWeights.length)}
        </button>
      )}
      {last && all && (
        <ul className="pick-list">
          {bodyWeights.toReversed().map((entry) => (
            <li key={entry.id}>
              <button type="button" aria-label={t.bodyWeight.change(weightText(entry), formatDay(entry.at))} onClick={() => setEditing(entry)}>
                <span>{weightText(entry)}</span>
                <small>{formatDay(entry.at)}</small>
              </button>
            </li>
          ))}
        </ul>
      )}
      {editing && <BodyWeightDialog entry={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
    </section>
  )
}

const STEP = 0.5

function BodyWeightDialog({ entry, onClose }: { entry?: BodyWeight; onClose: () => void }) {
  const { bodyWeights } = useData()
  const id = useId()
  const [today] = useState(() => dayOf(new Date().toISOString()))
  // Starts from the last one, so that a few presses are enough.
  const [weight, setWeight] = useState(entry?.weight ?? bodyWeights.at(-1)?.weight)
  const [unit, setUnit] = useState<Unit>(entry?.unit ?? usualBodyUnit(bodyWeights))
  const [day, setDay] = useState(entry ? dayOf(entry.at) : today)
  const [error, setError] = useState<string | null>(null)

  const save = async () => {
    const at = momentOf(day, new Date(), entry?.at)
    if (!weight) return setError(t.bodyWeight.missing)
    if (!at) return setError(t.bodyWeight.wrongDay)
    const fields = { at, weight, unit }
    const saved = await attempt((entry ? updateBodyWeight(entry.id, fields) : addBodyWeight(fields)).then(() => true))
    if (saved) onClose()
  }
  const remove = async (entryId: string) => {
    const undo = await attempt(deleteBodyWeight(entryId))
    onClose()
    if (undo) showToast(t.bodyWeight.deleted, { undo })
  }

  return (
    <Dialog title={entry ? t.bodyWeight.edit : t.bodyWeight.add} onClose={onClose}>
      <form
        className="form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <NumberField
          label={t.measures.weight}
          value={weight}
          step={STEP}
          onChange={(value) => {
            setWeight(value)
            setError(null)
          }}
        />
        <fieldset className="form-field">
          <legend>{t.bodyWeight.unit}</legend>
          <Segmented<Unit>
            label={t.bodyWeight.unit}
            value={unit}
            options={[
              { value: 'kg', label: t.units.kg },
              { value: 'lb', label: t.units.lb },
            ]}
            onChange={setUnit}
          />
        </fieldset>
        <div className="form-field">
          <label htmlFor={`${id}-day`}>{t.bodyWeight.day}</label>
          <input
            id={`${id}-day`}
            className="text-input"
            type="date"
            min={FIRST_DAY}
            max={today}
            value={day}
            onChange={(event) => {
              setDay(event.currentTarget.value)
              setError(null)
            }}
          />
        </div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" className="button" onClick={onClose}>
            {t.common.cancel}
          </button>
          <button type="submit" className="button button-primary">
            {t.common.save}
          </button>
        </div>
        {entry && (
          <div className="dialog-extra">
            <button type="button" className="text-button text-danger" onClick={() => void remove(entry.id)}>
              {t.bodyWeight.delete}
            </button>
          </div>
        )}
      </form>
    </Dialog>
  )
}
