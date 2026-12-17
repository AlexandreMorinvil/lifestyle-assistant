import { ArrowDown, ArrowUp, Pencil, Plus } from 'lucide-react'
import { useId, useState } from 'react'
import { useData } from '../../db/DataProvider'
import { createSessionType, deleteSessionType, orderSessionTypes, updateSessionType } from '../../db/library'
import type { SessionType } from '../../db/types'
import { normalize } from '../../domain/search'
import { t } from '../../i18n'
import { Dialog } from '../../ui/Dialog'
import { Plate, plateColor, TYPE_COLORS } from '../../ui/Plate'
import { attempt, showToast } from '../../ui/toast'

export function SessionTypeSettings() {
  const { types } = useData()
  const [editing, setEditing] = useState<SessionType | 'new' | null>(null)

  const move = (index: number, direction: -1 | 1) => {
    const ids = types.map((type) => type.id)
    const target = index + direction
    if (!ids[target]) return
    ;[ids[index], ids[target]] = [ids[target], ids[index]]
    void attempt(orderSessionTypes(ids))
  }

  return (
    <section>
      <h2>{t.settings.types}</h2>
      <ul className="type-list">
        {types.map((type, index) => (
          <li key={type.id} data-archived={type.archived || undefined}>
            <Plate type={type} />
            <span className="type-list-name">{type.name}</span>
            {type.archived && <span className="badge">{t.settings.archivedBadge}</span>}
            <button
              type="button"
              className="icon-button"
              aria-label={t.session.moveUp(type.name)}
              disabled={index === 0}
              onClick={() => move(index, -1)}
            >
              <ArrowUp aria-hidden />
            </button>
            <button
              type="button"
              className="icon-button"
              aria-label={t.session.moveDown(type.name)}
              disabled={index === types.length - 1}
              onClick={() => move(index, 1)}
            >
              <ArrowDown aria-hidden />
            </button>
            <button
              type="button"
              className="icon-button"
              aria-label={`${t.common.edit} ${type.name}`}
              onClick={() => setEditing(type)}
            >
              <Pencil aria-hidden />
            </button>
          </li>
        ))}
      </ul>
      <button type="button" className="button" onClick={() => setEditing('new')}>
        <Plus aria-hidden />
        {t.settings.addType}
      </button>
      {editing && <TypeDialog type={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
    </section>
  )
}

function TypeDialog({ type, onClose }: { type?: SessionType; onClose: () => void }) {
  const { types, sessions, routines, plans } = useData()
  const [name, setName] = useState(type?.name ?? '')
  const [color, setColor] = useState<string>(
    () => type?.color ?? TYPE_COLORS.find((candidate) => !types.some((other) => other.color === candidate)) ?? 'gray',
  )
  const [hex, setHex] = useState(() => plateColor({ color }))
  const validHex = /^#?[0-9a-f]{6}$/i.test(hex.trim())
  const choose = (value: string) => {
    setColor(value)
    setHex(plateColor({ color: value }))
  }
  const [error, setError] = useState<string | null>(null)
  const id = useId()
  const used = [...sessions, ...routines, ...plans].some(({ typeId }) => typeId === type?.id)

  const save = async () => {
    if (!validHex) return
    const trimmed = name.trim()
    if (!trimmed) return setError(t.exerciseForm.nameMissing)
    if (types.some((other) => other.id !== type?.id && normalize(other.name) === normalize(trimmed)))
      return setError(t.settings.typeNameTaken)
    const order = Math.max(-1, ...types.map((other) => other.order)) + 1
    await attempt<unknown>(
      type
        ? updateSessionType(type.id, { name: trimmed, color })
        : createSessionType({ name: trimmed, color, order, archived: false }),
    )
    onClose()
  }

  const toggleArchived = async (current: SessionType) => {
    const archived = !current.archived
    await attempt(updateSessionType(current.id, { archived }))
    onClose()
    if (archived)
      showToast(t.settings.typeArchived(current.name), {
        undo: () => updateSessionType(current.id, { archived: false }),
      })
  }

  const remove = async (current: SessionType) => {
    const undo = await attempt(deleteSessionType(current.id))
    onClose()
    if (undo) showToast(t.settings.typeDeleted(current.name), { undo })
  }

  return (
    <Dialog title={type ? t.settings.editType : t.settings.newType} onClose={onClose}>
      <form
        className="form"
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <div className="form-field">
          <label htmlFor={`${id}-name`}>{t.settings.typeName}</label>
          <input
            id={`${id}-name`}
            className="text-input"
            value={name}
            autoFocus={!type}
            onChange={(event) => {
              setName(event.currentTarget.value)
              setError(null)
            }}
          />
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </div>
        <fieldset className="form-field">
          <legend>{t.settings.typeColor}</legend>
          <div className="color-row">
            {TYPE_COLORS.map((option) => (
              <button
                key={option}
                type="button"
                className="color-choice"
                aria-pressed={validHex && plateColor({ color: option }) === plateColor({ color })}
                aria-label={t.colors[option]}
                title={t.colors[option]}
                onClick={() => choose(option)}
              >
                <Plate type={{ color: option }} size={36} />
              </button>
            ))}
          </div>
          <div className="custom-color">
            <label htmlFor={id + '-custom'}>{t.settings.customColor}</label>
            <input
              id={id + '-custom'}
              type="color"
              value={plateColor({ color })}
              onChange={(event) => choose(event.currentTarget.value)}
            />
            <input
              className="text-input"
              aria-label={t.settings.hexColor}
              aria-invalid={!validHex}
              aria-describedby={!validHex ? id + '-hex-error' : undefined}
              value={hex}
              spellCheck={false}
              onChange={(event) => {
                const value = event.currentTarget.value
                setHex(value)
                const digits = value.trim().replace(/^#/, '')
                if (/^[0-9a-f]{6}$/i.test(digits)) setColor('#' + digits.toLowerCase())
              }}
            />
          </div>
          {!validHex && <p id={id + '-hex-error'} className="error">{t.settings.invalidColor}</p>}
        </fieldset>
        <div className="dialog-actions">
          <button type="button" className="button" onClick={onClose}>
            {t.common.cancel}
          </button>
          <button type="submit" className="button button-primary" disabled={!validHex}>
            {t.common.save}
          </button>
        </div>
        {type && (
          <div className="dialog-extra">
            <button type="button" className="text-button" onClick={() => void toggleArchived(type)}>
              {type.archived ? t.settings.restore : t.settings.archive}
            </button>
            {!used && (
              <button type="button" className="text-button text-danger" onClick={() => void remove(type)}>
                {t.settings.delete}
              </button>
            )}
          </div>
        )}
      </form>
    </Dialog>
  )
}
