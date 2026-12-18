import { useId } from 'react'
import { useData } from '../db/DataProvider'
import { t } from '../i18n'

/** Suggests the places used before. */
export function PlaceInput({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const { sessions } = useData()
  const id = useId()
  const places = [...new Set(sessions.map((session) => session.place).filter(Boolean))].slice(0, 10)
  return (
    <div className="form-field">
      <label htmlFor={id}>{t.today.place}</label>
      <input
        id={id}
        className="text-input"
        list={`${id}-places`}
        placeholder={t.today.placeHint}
        autoComplete="off"
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
      />
      <datalist id={`${id}-places`}>
        {places.map((place) => (
          <option key={place} value={place} />
        ))}
      </datalist>
    </div>
  )
}
