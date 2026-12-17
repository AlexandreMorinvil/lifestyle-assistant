import { ArrowUpDown, Pencil, Plus, StickyNote, X } from 'lucide-react'
import { useState } from 'react'
import { useData } from '../../db/DataProvider'
import type { Bar, Exercise, Measure, Part, SetDraft, SetRecord, Unit } from '../../db/types'
import { totalLoad, usualBar } from '../../domain/bar'
import { round } from '../../domain/numbers'
import { isTimed, measuresFor, nextDrop, stepFor } from '../../domain/setRules'
import { t } from '../../i18n'
import { Chip, NumberField, TimeField } from '../../ui/controls'
import { PauseEditor } from './PauseEditor'

interface Props {
  exercise: Exercise
  draft: SetDraft
  onChange: (draft: SetDraft) => void
  /** The same set last time, for its pauses. */
  lastTime?: SetRecord
}

/** The values of one set. Used for the next set and for correcting a logged one. */
export function SetForm({ exercise, draft, onChange, lastTime }: Props) {
  const [noteOpen, setNoteOpen] = useState(false)
  const [barOpen, setBarOpen] = useState(false)
  const { parts, bar, failed, note } = draft
  const usesBar = exercise.weightMode === 'perSide' && exercise.measures.includes('weight')

  const setPart = (index: number, part: Part) =>
    onChange({ ...draft, parts: parts.map((other, i) => (i === index ? part : other)) })

  return (
    <div className="set-form">
      {parts.map((part, index) => (
        <div key={index} className={index ? 'part part-drop' : 'part'}>
          {index > 0 && (
            <div className="part-title">
              <h4>{t.set.drop(index)}</h4>
              <button
                type="button"
                className="icon-button"
                aria-label={t.set.removeDrop(index)}
                onClick={() => onChange({ ...draft, parts: parts.filter((_, i) => i !== index) })}
              >
                <X aria-hidden />
              </button>
            </div>
          )}
          <PartFields
            exercise={exercise}
            part={part}
            bar={usesBar ? bar : undefined}
            lastTime={lastTime?.parts[index]}
            onChange={(next) => setPart(index, next)}
          />
        </div>
      ))}

      <div className="chip-row">
        <button
          type="button"
          className="chip"
          onClick={() => onChange({ ...draft, parts: [...parts, nextDrop(exercise, parts[parts.length - 1])] })}
        >
          <Plus aria-hidden />
          {t.set.addDrop}
        </button>
        <Chip on={failed} onClick={() => onChange({ ...draft, failed: !failed })}>
          {t.set.failed}
        </Chip>
        {usesBar && !barOpen && (
          <button
            type="button"
            className="chip"
            onClick={() => {
              setBarOpen(true)
              if (!bar) onChange({ ...draft, bar: usualBar(parts[0].unit ?? exercise.unit) })
            }}
          >
            {bar ? <Pencil aria-hidden /> : <Plus aria-hidden />}
            {bar ? t.set.barWeight(`${bar.weight} ${t.units[bar.unit]}`) : t.set.bar}
          </button>
        )}
        {!note && !noteOpen && (
          <button type="button" className="chip" onClick={() => setNoteOpen(true)}>
            <StickyNote aria-hidden />
            {t.set.addNote}
          </button>
        )}
      </div>
      {usesBar && barOpen && (
        <BarField value={bar} unit={exercise.unit} onChange={(next) => onChange({ ...draft, bar: next })} />
      )}
      {(note || noteOpen) && (
        <input
          className="text-input"
          aria-label={t.set.addNote}
          placeholder={t.set.noteHint}
          autoFocus={noteOpen}
          enterKeyHint="done"
          value={note}
          onChange={(event) => onChange({ ...draft, note: event.currentTarget.value })}
        />
      )}
    </div>
  )
}

interface BarFieldProps {
  value: Bar | undefined
  unit: Unit
  onChange: (bar: Bar | undefined) => void
}

function BarField({ value, unit: usual, onChange }: BarFieldProps) {
  // Kept while the field is emptied to type another number.
  const [unit, setUnit] = useState(value?.unit ?? usual)
  return (
    <NumberField
      label={t.set.bar}
      value={value?.weight}
      step={unit === 'kg' ? 2.5 : 5}
      suffix={
        <UnitButton
          unit={unit}
          onChange={(next) => {
            setUnit(next)
            if (value) onChange({ ...value, unit: next })
          }}
        />
      }
      onChange={(weight) => onChange(weight === undefined ? undefined : { weight, unit })}
    />
  )
}

/** Only the unit changes: the number is what is written on the machine. */
function UnitButton({ unit, onChange }: { unit: Unit; onChange: (unit: Unit) => void }) {
  const other: Unit = unit === 'kg' ? 'lb' : 'kg'
  return (
    <button
      type="button"
      className="unit-button"
      aria-label={t.set.unit(t.units[unit], t.units[other])}
      onClick={() => onChange(other)}
    >
      {t.units[unit]}
      <ArrowUpDown aria-hidden />
    </button>
  )
}

interface PartFieldsProps {
  exercise: Exercise
  part: Part
  bar?: Bar
  lastTime?: Part
  onChange: (part: Part) => void
}

function PartFields({ exercise, part, bar, lastTime, onChange }: PartFieldsProps) {
  // Fields stay visible while they are emptied, even ones the exercise no longer records.
  const [measures] = useState(() => measuresFor(exercise, part))
  const unit = part.unit ?? exercise.unit
  const step = stepFor(exercise, unit)
  const hasReps = measures.includes('reps')
  const timed = !hasReps && measures.includes('time')

  const unitChoice = <UnitButton unit={unit} onChange={(next) => onChange({ ...part, unit: next })} />
  const weightHint =
    bar && part.weight !== undefined
      ? t.set.perSideTotal(totalLoad(part.weight, unit, bar), unit)
      : t.weightModeHint[exercise.weightMode]

  const fields: Record<Measure, () => React.ReactNode> = {
    reps: () => (
      <NumberField
        key="reps"
        label={t.measures.reps}
        hint={exercise.repsPerSide ? t.set.perSide : undefined}
        value={part.reps}
        step={1}
        onChange={(reps) => onChange({ ...part, reps })}
      />
    ),
    weight: () => (
      <NumberField
        key="weight"
        label={t.measures.weight}
        hint={weightHint}
        value={part.weight}
        step={step}
        suffix={unitChoice}
        onChange={(weight) => onChange({ ...part, weight })}
      />
    ),
    assist: () => (
      <NumberField
        key="assist"
        label={t.measures.assist}
        value={part.assist}
        step={step}
        placeholder="0"
        suffix={unitChoice}
        onChange={(assist) => onChange({ ...part, assist })}
      />
    ),
    time: () => (
      <TimeField
        key="time"
        label={t.measures.time}
        hint={exercise.repsPerSide && !hasReps ? t.set.perSide : undefined}
        value={part.seconds}
        onChange={(seconds) => onChange({ ...part, seconds })}
      />
    ),
    distance: () => (
      <NumberField
        key="distance"
        label={t.measures.distance}
        value={part.meters === undefined ? undefined : round(part.meters / 1000)}
        step={0.1}
        suffix={<span className="suffix">{t.km}</span>}
        onChange={(km) => onChange({ ...part, meters: km === undefined ? undefined : Math.round(km * 1000) })}
      />
    ),
    band: () => <BandField key="band" value={part.band} onChange={(band) => onChange({ ...part, band })} />,
  }

  return (
    <>
      {measures.filter((measure) => measure !== 'band').map((measure) => fields[measure]())}
      <PauseEditor
        part={part}
        timed={timed || isTimed(part)}
        positions={hasReps || measures.includes('time')}
        repsPerSide={exercise.repsPerSide}
        lastTime={lastTime?.pauses}
        onChange={(pauses) => onChange({ ...part, pauses })}
      />
      {measures.includes('band') && fields.band()}
    </>
  )
}

const COMMON_BANDS = ['yellow', 'red', 'red-orange', 'orange']

function BandField({ value, onChange }: { value: string | undefined; onChange: (band: string | undefined) => void }) {
  const { sessions } = useData()
  const [bands] = useState(() => {
    const used = sessions.flatMap((s) => s.entries.flatMap((e) => e.sets.flatMap((set) => set.parts.map((p) => p.band))))
    return [...new Set([...COMMON_BANDS, ...used.filter((band) => band !== undefined)])]
  })
  const custom = value !== undefined && !bands.includes(value)
  const [typing, setTyping] = useState(custom)
  // Rarely used, so it only takes space once there is a band.
  const [open, setOpen] = useState(value !== undefined)
  if (!open)
    return (
      <div>
        <button type="button" className="chip" onClick={() => setOpen(true)}>
          <Plus aria-hidden />
          {t.measures.band}
        </button>
      </div>
    )
  return (
    <div className="chip-row" role="group" aria-label={t.measures.band}>
      <span className="chip-row-label">{t.measures.band}</span>
      {bands.map((band) => (
        <Chip
          key={band}
          on={!typing && value === band}
          onClick={() => {
            setTyping(false)
            onChange(value === band ? undefined : band)
          }}
        >
          {band}
        </Chip>
      ))}
      {typing ? (
        <input
          className="text-input band-input"
          aria-label={t.set.otherBand}
          placeholder={t.set.otherBand}
          autoFocus={!custom}
          value={value ?? ''}
          onChange={(event) => onChange(event.currentTarget.value || undefined)}
        />
      ) : (
        <button
          type="button"
          className="chip"
          onClick={() => {
            onChange(undefined)
            setTyping(true)
          }}
        >
          {t.set.otherBand}
        </button>
      )}
    </div>
  )
}
