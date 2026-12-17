import { useId, useState } from 'react'
import { useData } from '../../db/DataProvider'
import { addBarToPastSets, createExercise, updateExercise } from '../../db/library'
import type { Exercise, Measure, Unit, WeightMode } from '../../db/types'
import { lacksBar } from '../../db/upgrades'
import { NO_TYPE } from '../../domain/noType'
import { formatSeconds } from '../../domain/format'
import { liftsBody, usuallyLiftsBody } from '../../domain/bodyWeight'
import { findNameConflict } from '../../domain/search'
import { AMOUNTS } from '../../domain/setRules'
import { t } from '../../i18n'
import { Chip, NumberInput, Segmented, TimeField } from '../../ui/controls'
import { Dialog } from '../../ui/Dialog'
import { attempt, showToast } from '../../ui/toast'
import { REST_STEP } from '../session/restState'

interface Props {
  /** Leave out to create a new exercise. */
  exercise?: Exercise
  initialName?: string
  /** The session type it is created in, so it is suggested there next time. */
  typeId?: string
  onClose: () => void
  onCreated?: (id: string) => void
}

type RestMode = 'usual' | 'own' | 'none'
type Fields = Omit<Exercise, 'id' | 'createdAt' | 'updatedAt'>

const MEASURES: Measure[] = ['reps', 'weight', 'time', 'distance', 'assist', 'band']

const blank = (name: string, typeId?: string): Fields => ({
  name,
  aliases: [],
  measures: ['reps', 'weight'],
  unit: 'kg',
  weightMode: 'total',
  repsPerSide: false,
  step: 2.5,
  note: '',
  usualFor: typeId && typeId !== NO_TYPE.id ? [typeId] : [],
  archived: false,
})

function editable(exercise: Exercise): Fields {
  const { id: _id, createdAt: _createdAt, updatedAt: _updatedAt, ...fields } = exercise
  return fields
}

const toggle = <T,>(list: T[], item: T) =>
  list.includes(item) ? list.filter((other) => other !== item) : [...list, item]

export function ExerciseForm({ exercise, initialName = '', typeId, onClose, onCreated }: Props) {
  const { exercises, types, sessions, settings } = useData()
  const [fields, setFields] = useState(() => (exercise ? editable(exercise) : blank(initialName, typeId)))
  const [aliases, setAliases] = useState(fields.aliases.join(', '))
  const [step, setStep] = useState<number | undefined>(fields.step)
  const [barWeight, setBarWeight] = useState(fields.bar?.weight)
  const [barUnit, setBarUnit] = useState<Unit>(fields.bar?.unit ?? fields.unit)
  const [barForPast, setBarForPast] = useState(false)
  const [restMode, setRestMode] = useState<RestMode>(fields.rest === undefined ? 'usual' : fields.rest ? 'own' : 'none')
  const [ownRest, setOwnRest] = useState<number | undefined>(fields.rest || settings.rest || 90)
  const [onBody, setOnBody] = useState(() => exercise !== undefined && liftsBody(exercise))
  const [errors, setErrors] = useState<{ name?: string; measures?: string; step?: string }>({})
  const id = useId()

  const set = (change: Partial<Fields>) => {
    setFields((current) => ({ ...current, ...change }))
    setErrors({})
  }

  const usesLoad = fields.measures.includes('weight') || fields.measures.includes('assist')
  const past = sessions
    .flatMap((session) => session.entries)
    .filter((entry) => entry.exerciseId === exercise?.id)
    .flatMap((entry) => entry.sets)
  const pastSets = past.length
  const withoutBar = past.filter(lacksBar).length
  const usesBar = fields.measures.includes('weight') && fields.weightMode === 'perSide'
  const meaningChanged =
    exercise &&
    pastSets > 0 &&
    (exercise.weightMode !== fields.weightMode || exercise.repsPerSide !== fields.repsPerSide)

  const save = async () => {
    const name = fields.name.trim()
    const aliasList = [...new Set(aliases.split(',').map((alias) => alias.trim()).filter(Boolean))]
    const conflict = findNameConflict(exercises, [name, ...aliasList], exercise?.id)

    const found: typeof errors = {}
    if (!name) found.name = t.exerciseForm.nameMissing
    else if (conflict) {
      const message = conflict.archived ? t.exerciseForm.nameTakenArchived : t.exerciseForm.nameTaken
      found.name = message(conflict.name)
    }
    if (!AMOUNTS.some((amount) => fields.measures.includes(amount))) found.measures = t.exerciseForm.measuresMissing
    if (usesLoad && !step) found.step = t.exerciseForm.stepInvalid
    if (Object.keys(found).length) return setErrors(found)

    const bar = usesBar && barWeight ? { weight: barWeight, unit: barUnit } : undefined
    // Its own rest left empty means the usual one.
    const rest = restMode === 'own' ? ownRest : restMode === 'none' ? 0 : undefined
    // Only kept when it differs from the usual answer for this exercise.
    const wholeBody = onBody === usuallyLiftsBody(exercise?.id) ? undefined : onBody
    const result = { ...fields, bar, rest, liftsBody: wholeBody, name, aliases: aliasList, note: fields.note.trim(), step: step || fields.step }
    if (exercise) {
      const saved = await attempt(updateExercise(exercise.id, result).then(() => true))
      onClose()
      if (!saved || !bar || !barForPast || !withoutBar) return
      const undo = await attempt(addBarToPastSets(exercise.id, bar))
      if (undo) showToast(t.exerciseForm.barAdded(withoutBar), { undo })
      return
    }
    const created = await attempt(createExercise(result))
    onClose()
    if (created) onCreated?.(created)
  }

  return (
    <Dialog title={exercise ? t.exerciseForm.editTitle : t.exerciseForm.createTitle} onClose={onClose}>
      <form
        className="form"
        onSubmit={(event) => {
          event.preventDefault()
          event.stopPropagation() // this dialog can sit inside another form
          void save()
        }}
      >
        <div className="form-field">
          <label htmlFor={`${id}-name`}>{t.exerciseForm.name}</label>
          <input
            id={`${id}-name`}
            className="text-input"
            value={fields.name}
            autoFocus={!exercise && !initialName}
            aria-invalid={Boolean(errors.name)}
            onChange={(event) => set({ name: event.currentTarget.value })}
          />
          <ErrorText text={errors.name} />
        </div>

        <fieldset className="form-field">
          <legend>{t.exerciseForm.measures}</legend>
          <div className="chip-row">
            {MEASURES.map((measure) => (
              <Chip
                key={measure}
                on={fields.measures.includes(measure)}
                onClick={() => set({ measures: toggle(fields.measures, measure) })}
              >
                {t.measures[measure]}
              </Chip>
            ))}
          </div>
          <ErrorText text={errors.measures} />
        </fieldset>

        {usesLoad && (
          <div className="form-pair">
            <fieldset className="form-field">
              <legend>{t.exerciseForm.unit}</legend>
              <Segmented<Unit>
                label={t.exerciseForm.unit}
                value={fields.unit}
                options={[
                  { value: 'kg', label: t.units.kg },
                  { value: 'lb', label: t.units.lb },
                ]}
                onChange={(unit) => set({ unit })}
              />
            </fieldset>
            <div className="form-field">
              <label htmlFor={`${id}-step`}>{t.exerciseForm.step}</label>
              <NumberInput
                id={`${id}-step`}
                className="text-input short-input"
                value={step}
                onChange={(value) => {
                  setStep(value)
                  setErrors({})
                }}
              />
              <ErrorText text={errors.step} />
            </div>
          </div>
        )}

        {fields.measures.includes('weight') && (
          <fieldset className="form-field">
            <legend>{t.exerciseForm.weightMode}</legend>
            <Segmented<WeightMode>
              label={t.exerciseForm.weightMode}
              value={fields.weightMode}
              options={(['total', 'perArm', 'perSide'] as const).map((value) => ({
                value,
                label: t.weightModes[value],
              }))}
              onChange={(weightMode) => set({ weightMode })}
            />
            {fields.weightMode === 'perSide' && <p className="hint">{t.weightModeHint.perSide}</p>}
          </fieldset>
        )}

        {usesBar && (
          <div className="form-field">
            <label htmlFor={`${id}-bar`}>{t.exerciseForm.bar}</label>
            <div className="bar-inputs">
              <NumberInput
                id={`${id}-bar`}
                className="text-input short-input"
                value={barWeight}
                onChange={setBarWeight}
              />
              <Segmented<Unit>
                label={`${t.exerciseForm.bar}: ${t.exerciseForm.unit}`}
                value={barUnit}
                options={[
                  { value: 'kg', label: t.units.kg },
                  { value: 'lb', label: t.units.lb },
                ]}
                onChange={setBarUnit}
              />
            </div>
            <p className="hint">{t.exerciseForm.barHint}</p>
            {Boolean(barWeight) && withoutBar > 0 && (
              <label className="check">
                <input
                  type="checkbox"
                  checked={barForPast}
                  onChange={(event) => setBarForPast(event.currentTarget.checked)}
                />
                <span>{t.exerciseForm.barForPast(withoutBar)}</span>
              </label>
            )}
          </div>
        )}

        <label className="check">
          <input
            type="checkbox"
            checked={fields.repsPerSide}
            onChange={(event) => set({ repsPerSide: event.currentTarget.checked })}
          />
          <span>
            {t.exerciseForm.repsPerSide}
            <small>{t.exerciseForm.repsPerSideHint}</small>
          </span>
        </label>
        {meaningChanged && (
          <p className="notice" role="status">
            {t.exerciseForm.meaningChanged(pastSets)}
          </p>
        )}

        {fields.measures.includes('reps') && (
          <label className="check">
            <input type="checkbox" checked={onBody} onChange={(event) => setOnBody(event.currentTarget.checked)} />
            <span>
              {t.bodyWeight.ofExercise}
              <small>{t.bodyWeight.ofExerciseHint}</small>
            </span>
          </label>
        )}

        <fieldset className="form-field">
          <legend>{t.rest.ofExercise}</legend>
          <Segmented<RestMode>
            label={t.rest.ofExercise}
            value={restMode}
            options={[
              { value: 'usual', label: t.rest.modes.usual(settings.rest ? formatSeconds(settings.rest) : t.rest.usualOff) },
              { value: 'own', label: t.rest.modes.own },
              { value: 'none', label: t.rest.modes.none },
            ]}
            onChange={setRestMode}
          />
          {restMode === 'own' && <TimeField label={t.rest.running} value={ownRest} step={REST_STEP} onChange={setOwnRest} />}
        </fieldset>

        <div className="form-field">
          <label htmlFor={`${id}-note`}>{t.exercises.permanentNote}</label>
          <input
            id={`${id}-note`}
            className="text-input"
            placeholder={t.exercises.permanentNoteHint}
            value={fields.note}
            onChange={(event) => set({ note: event.currentTarget.value })}
          />
        </div>

        <fieldset className="form-field">
          <legend>{t.exerciseForm.usualFor}</legend>
          <div className="chip-row">
            {types
              .filter((type) => !type.archived || fields.usualFor.includes(type.id))
              .map((type) => (
                <Chip
                  key={type.id}
                  on={fields.usualFor.includes(type.id)}
                  onClick={() => set({ usualFor: toggle(fields.usualFor, type.id) })}
                >
                  {type.name}
                </Chip>
              ))}
          </div>
          <p className="hint">{t.exerciseForm.usualForHint}</p>
        </fieldset>

        <div className="form-field">
          <label htmlFor={`${id}-aliases`}>{t.exerciseForm.aliases}</label>
          <input
            id={`${id}-aliases`}
            className="text-input"
            value={aliases}
            onChange={(event) => {
              setAliases(event.currentTarget.value)
              setErrors({})
            }}
          />
          <p className="hint">{t.exerciseForm.aliasesHint}</p>
        </div>

        <div className="dialog-actions">
          <button type="button" className="button" onClick={onClose}>
            {t.common.cancel}
          </button>
          <button type="submit" className="button button-primary">
            {exercise ? t.common.save : typeId ? t.exerciseForm.createAndAdd : t.exerciseForm.create}
          </button>
        </div>
      </form>
    </Dialog>
  )
}

const ErrorText = ({ text }: { text?: string }) =>
  text ? (
    <p className="error" role="alert">
      {text}
    </p>
  ) : null
