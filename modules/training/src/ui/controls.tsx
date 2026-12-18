import { Minus, Plus } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { parseNumber, stepValue } from '../domain/numbers'
import { t } from '../i18n'

/** An on/off choice. */
export function Chip({ on, onClick, children, label }: { on: boolean; onClick: () => void; children: ReactNode; label?: string }) {
  return (
    <button type="button" className="chip" aria-pressed={on} aria-label={label} onClick={onClick}>
      {children}
    </button>
  )
}

interface ChoiceProps<T extends string> {
  label: string
  value: T
  options: readonly { value: T; label: string }[]
  onChange: (value: T) => void
}

/** One of a few options, all visible. */
export function Segmented<T extends string>({ label, value, options, onChange }: ChoiceProps<T>) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((option) => (
        <button key={option.value} type="button" aria-pressed={option.value === value} onClick={() => onChange(option.value)}>
          {option.label}
        </button>
      ))}
    </div>
  )
}

interface NumberInputProps {
  id?: string
  label?: string
  value: number | undefined
  onChange: (value: number | undefined) => void
  onStep?: (direction: -1 | 1) => void
  className?: string
  placeholder?: string
}

/** A number typed freely. While it has focus it keeps the text as typed, such as "6." on the way to 6.5. */
export function NumberInput({ id, label, value, onChange, onStep, className, placeholder }: NumberInputProps) {
  const [typed, setTyped] = useState<string | null>(null)
  const shown = value === undefined ? '' : String(value)
  return (
    <input
      id={id}
      aria-label={label}
      className={className}
      type="text"
      inputMode="decimal"
      enterKeyHint="done"
      autoComplete="off"
      placeholder={placeholder}
      // A change from elsewhere, such as the +/- buttons, replaces the typed text.
      value={typed !== null && parseNumber(typed) === value ? typed : shown}
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => {
        const text = event.currentTarget.value
        // Letters are ignored rather than clearing the number.
        if (text.trim() && parseNumber(text) === undefined) return
        setTyped(text)
        onChange(parseNumber(text))
      }}
      onBlur={() => setTyped(null)}
      onKeyDown={(event) => {
        if (!onStep || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return
        event.preventDefault()
        onStep(event.key === 'ArrowUp' ? 1 : -1)
      }}
    />
  )
}

const HOLD_DELAY = 450
const HOLD_INTERVAL = 90

/** A large + or − button that repeats while held. */
function StepButton({ label, onStep, children }: { label: string; onStep: () => void; children: ReactNode }) {
  const latest = useRef(onStep)
  useEffect(() => {
    latest.current = onStep
  })
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const repeated = useRef(false)

  const stop = () => clearTimeout(timer.current)
  useEffect(() => stop, [])

  const repeat = () => {
    repeated.current = true
    latest.current()
    timer.current = setTimeout(repeat, HOLD_INTERVAL)
  }

  return (
    <button
      type="button"
      className="step-button"
      aria-label={label}
      onPointerDown={() => {
        repeated.current = false
        stop()
        timer.current = setTimeout(repeat, HOLD_DELAY)
      }}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onContextMenu={(event) => event.preventDefault()}
      onClick={() => {
        if (!repeated.current) onStep()
        repeated.current = false
      }}
    >
      {children}
    </button>
  )
}

interface FieldRowProps {
  label: string
  hint?: string
  inputId?: string
  onStep: (direction: -1 | 1) => void
  children: ReactNode
}

function FieldRow({ label, hint, inputId, onStep, children }: FieldRowProps) {
  return (
    <div className="field-row" role="group" aria-label={label}>
      <label className="field-label" htmlFor={inputId}>
        {label}
        {hint && <small>{hint}</small>}
      </label>
      <div className="stepper">
        <StepButton label={t.set.decrease(label)} onStep={() => onStep(-1)}>
          <Minus aria-hidden />
        </StepButton>
        <div className="stepper-value">{children}</div>
        <StepButton label={t.set.increase(label)} onStep={() => onStep(1)}>
          <Plus aria-hidden />
        </StepButton>
      </div>
    </div>
  )
}

interface NumberFieldProps {
  label: string
  hint?: string
  value: number | undefined
  step: number
  placeholder?: string
  suffix?: ReactNode
  onChange: (value: number | undefined) => void
}

export function NumberField({ label, hint, value, step, placeholder, suffix, onChange }: NumberFieldProps) {
  const id = useId()
  const onStep = (direction: -1 | 1) => onChange(stepValue(value, direction * step))
  return (
    <FieldRow label={label} hint={hint} inputId={id} onStep={onStep}>
      <NumberInput id={id} value={value} onChange={onChange} onStep={onStep} placeholder={placeholder} />
      {suffix}
    </FieldRow>
  )
}

const TIME_STEP = 5

/** Minutes and seconds in separate boxes: phone number keyboards have no colon. */
export function TimeInputs({ label, value, step = TIME_STEP, onChange }: { label: string; value: number | undefined; step?: number; onChange: (seconds: number | undefined) => void }) {
  const minutes = value === undefined ? undefined : Math.floor(value / 60)
  const seconds = value === undefined ? undefined : value % 60
  const set = (m: number | undefined, s: number | undefined) =>
    onChange(m === undefined && s === undefined ? undefined : Math.round((m ?? 0) * 60 + (s ?? 0)))
  const onStep = (direction: -1 | 1) => onChange(stepValue(value, direction * step))
  return (
    <span className="time-inputs">
      <NumberInput label={t.set.minutesOf(label)} value={minutes} onChange={(m) => set(m, seconds)} onStep={onStep} />
      <span>{t.set.minutes}</span>
      <NumberInput label={t.set.secondsOf(label)} value={seconds} onChange={(s) => set(minutes, s)} onStep={onStep} />
      <span>{t.set.seconds}</span>
    </span>
  )
}

export function TimeField({ label, hint, value, step = TIME_STEP, onChange }: Omit<NumberFieldProps, 'step' | 'suffix' | 'placeholder'> & { step?: number }) {
  return (
    <FieldRow label={label} hint={hint} onStep={(direction) => onChange(stepValue(value, direction * step))}>
      <TimeInputs label={label} value={value} step={step} onChange={onChange} />
    </FieldRow>
  )
}

interface NoteFieldProps {
  label: string
  value: string
  onSave: (value: string) => void
  placeholder?: string
  autoFocus?: boolean
}

/** Saves while typing. It keeps its own text, so a slow save never moves the cursor. */
export function NoteField({ label, value, onSave, placeholder, autoFocus }: NoteFieldProps) {
  const id = useId()
  const [typed, setTyped] = useState<string | null>(null)
  return (
    <div className="note-field">
      <label htmlFor={id}>{label}</label>
      <textarea
        id={id}
        rows={2}
        autoFocus={autoFocus}
        placeholder={placeholder}
        value={typed ?? value}
        onChange={(event) => {
          setTyped(event.currentTarget.value)
          onSave(event.currentTarget.value)
        }}
        onBlur={() => setTyped(null)}
      />
    </div>
  )
}

export function EmptyState({ title, children }: { title?: string; children?: ReactNode }) {
  return (
    <div className="empty">
      {title && <h3>{title}</h3>}
      {children && <p>{children}</p>}
    </div>
  )
}
