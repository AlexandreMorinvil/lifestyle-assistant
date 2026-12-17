import { useState } from 'react'
import { ArrowLeft, FileSpreadsheet } from 'lucide-react'
import { useData } from '../../db/DataProvider'
import { toLocalInput } from '../../domain/time'
import { BackupSettings } from './BackupSettings'
import { ImportSettings } from './ImportSettings'
import { linkTo } from '../../ui/router'
import { showToast } from '../../ui/toast'

function cell(value: unknown) {
  const raw = String(value ?? '')
  const text = typeof value === 'string' && /^[\s\u0000-\u001f]*[=+@-]/.test(raw) ? "'" + raw : raw
  return '"' + text.replaceAll('"', '""') + '"'
}
function downloadCSV(name: string, records: unknown[][]) {
  const csv = records.map((row) => row.map(cell).join(',')).join('\r\n')
  const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = 'sports-tracker-' + name + '-' + toLocalInput(new Date().toISOString()).slice(0, 10) + '.csv'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
  showToast('CSV prepared for download')
}

function Spreadsheet() {
  const { sessions, bodyWeights, typesAndNone, typeById, exerciseById } = useData()
  const [kind, setKind] = useState('sets')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [type, setType] = useState('')
  const [exercise, setExercise] = useState('')
  const inRange = (at: string) => {
    const d = toLocalInput(at).slice(0, 10)
    return (!from || d >= from) && (!to || d <= to)
  }
  const scope = sessions.filter((s) => inRange(s.startedAt) && (!type || type === s.typeId))
  const ids = new Set(scope.flatMap((s) => s.entries.map((e) => e.exerciseId)))
  const available = Array.from(exerciseById.values())
    .filter((e) => ids.has(e.id))
    .sort((a, b) => a.name.localeCompare(b.name))
  const rows: unknown[][] = []
  const common = ['Session ID', 'Local date', 'Type', 'Location', 'Start UTC', 'End UTC', 'Source', 'Session note']
  if (kind === 'body') {
    rows.push(['Local date', 'Recorded UTC', 'Body weight', 'Unit'])
    for (const w of bodyWeights) if (inRange(w.at)) rows.push([toLocalInput(w.at).slice(0, 10), w.at, w.weight, w.unit])
  } else {
    rows.push([
      ...common,
      ...(kind === 'sessions'
        ? ['Exercises', 'Sets', 'Duration (min)', 'Review']
        : [
            'Exercise',
            'Set',
            'Part',
            'Reps',
            'Reps per side',
            'Load',
            'Unit',
            'Load mode',
            'Bar',
            'Bar unit',
            'Assistance',
            'Band',
            'Seconds',
            'Meters',
            'Pauses',
            'Pause positions',
            'Failed',
            'Set note',
            'Exercise note',
            'Logged UTC',
            'Superset',
          ]),
    ])
    for (const s of scope) {
      const head = [
        s.id,
        toLocalInput(s.startedAt).slice(0, 10),
        typeById.get(s.typeId)?.name ?? s.typeId,
        s.place,
        s.timeKnown ? s.startedAt : '',
        s.timeKnown ? s.endedAt : '',
        s.source,
        s.note,
      ]
      if (kind === 'sessions') {
        rows.push([
          ...head,
          s.entries.filter((e) => e.sets.length).length,
          s.entries.reduce((n, e) => n + e.sets.length, 0),
          s.timeKnown && s.endedAt ? Math.round((Date.parse(s.endedAt) - Date.parse(s.startedAt)) / 60000) : '',
          s.review.join(' / '),
        ])
      } else
        for (const e of s.entries) {
          if (exercise && exercise !== e.exerciseId) continue
          const ex = exerciseById.get(e.exerciseId)
          e.sets.forEach((set, i) =>
            set.parts.forEach((p, j) =>
              rows.push([
                ...head,
                ex?.name ?? e.exerciseId,
                i + 1,
                j + 1,
                p.reps,
                ex?.repsPerSide,
                p.weight,
                p.unit,
                ex?.weightMode,
                set.bar?.weight,
                set.bar?.unit,
                p.assist,
                p.band,
                p.seconds,
                p.meters,
                p.pauses?.level,
                p.pauses?.at?.join(' / '),
                set.failed,
                set.note,
                e.note,
                set.loggedAt,
                e.supersetId,
              ]),
            ),
          )
        }
    }
  }
  return (
    <section className="spreadsheet">
      <h2>Spreadsheet export</h2>
      <p className="hint">
        Dates use your local time. Each drop gets its own row in the sets file. Weights keep their original units.
      </p>
      <label>
        Include
        <select className="text-input" value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="sets">Sets and drops</option>
          <option value="sessions">Session summaries</option>
          <option value="body">Training weights</option>
        </select>
      </label>
      <div className="date-inputs">
        <label>
          From
          <input
            className="text-input"
            type="date"
            value={from}
            onChange={(e) => {
              setFrom(e.target.value)
              setExercise('')
            }}
          />
        </label>
        <label>
          Through
          <input
            className="text-input"
            type="date"
            value={to}
            onChange={(e) => {
              setTo(e.target.value)
              setExercise('')
            }}
          />
        </label>
      </div>
      {kind !== 'body' && (
        <label>
          Session type
          <select
            className="text-input"
            value={type}
            onChange={(e) => {
              setType(e.target.value)
              setExercise('')
            }}
          >
            <option value="">All types</option>
            {typesAndNone.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {kind === 'sets' && (
        <label>
          Exercise
          <select className="text-input" value={exercise} onChange={(e) => setExercise(e.target.value)}>
            <option value="">All exercises</option>
            {available.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <p aria-live="polite">
        {from && to && from > to
          ? 'The end date must be on or after the start date.'
          : (rows.length - 1).toLocaleString('en') + ' rows selected'}
      </p>
      <button className="button button-primary" disabled={rows.length < 2} onClick={() => downloadCSV(kind, rows)}>
        <FileSpreadsheet />
        Download CSV
      </button>
    </section>
  )
}
export function DataCenter() {
  return (
    <main className="page settings">
      <div className="title-row">
        <a className="icon-button" aria-label="Back" href={linkTo('settings')}>
          <ArrowLeft />
        </a>
        <h1>Export & import</h1>
      </div>
      <div className="settings-columns data-columns">
        <Spreadsheet />
        <div className="settings-columns backup-column">
          <BackupSettings />
          <ImportSettings />
        </div>
      </div>
    </main>
  )
}
