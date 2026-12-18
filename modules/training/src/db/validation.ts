import { isDay } from '../domain/plans'
import { t } from '../i18n'
import type { Kind } from '../sync/protocol'

export class BackupError extends Error {}

type Fields = Record<string, unknown>

export const isObject = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isText = (value: unknown) => typeof value === 'string'
const isFlag = (value: unknown) => typeof value === 'boolean'
const isAmount = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0
export const isDate = (value: unknown) => typeof value === 'string' && !Number.isNaN(Date.parse(value))
const isTexts = (value: unknown) => Array.isArray(value) && value.every(isText)
const isOneOf = (...options: string[]) => (value: unknown) => options.includes(value as string)
const isUnit = isOneOf('kg', 'lb')
const isMeasure = isOneOf('reps', 'weight', 'assist', 'band', 'time', 'distance')
const isBar = (value: unknown) => isObject(value) && isAmount(value.weight) && isUnit(value.unit)
const maybe = (test: (value: unknown) => boolean) => (value: unknown) => value === undefined || test(value)

export function check(valid: boolean, where: string): asserts valid {
  if (!valid) throw new BackupError(t.settings.backupErrors.damaged(where))
}

function checkFields(value: unknown, where: string, tests: Record<string, (value: unknown) => boolean>): Fields {
  check(isObject(value), where)
  for (const [field, test] of Object.entries(tests)) check(test(value[field]), `${where}.${field}`)
  return value
}

export function checkRecords(list: unknown, where: Kind) {
  check(Array.isArray(list), where)
  const ids = new Set<unknown>()
  list.forEach((record, index) => {
    const path = `${where}[${index}]`
    checkRecord(where, record, path)
    const { id } = record as Fields
    check(!ids.has(id), `${path}.id`)
    ids.add(id)
  })
}

/** Checks one record fully. The sync server uses it too, so it never stores what a backup would refuse. */
export function checkRecord(kind: Kind, record: unknown, where: string) {
  checkFields(record, where, { id: isText, createdAt: isDate, updatedAt: isDate })
  CHECKS[kind](record, where)
}

const checkSessionType = (record: unknown, where: string) =>
  void checkFields(record, where, { name: isText, color: isText, order: isAmount, archived: isFlag })

const checkExercise = (record: unknown, where: string) =>
  void checkFields(record, where, {
    name: isText,
    aliases: isTexts,
    measures: (value) => Array.isArray(value) && value.every(isMeasure),
    unit: isUnit,
    weightMode: isOneOf('total', 'perArm', 'perSide'),
    bar: maybe(isBar),
    repsPerSide: isFlag,
    step: isAmount,
    rest: maybe(isAmount),
    note: isText,
    usualFor: isTexts,
    liftsBody: maybe(isFlag),
    archived: isFlag,
  })

function checkRoutine(record: unknown, where: string) {
  const { items } = checkFields(record, where, { name: isText, typeId: isText, order: isAmount, items: Array.isArray })
  checkItems(items, where)
}

function checkPlan(record: unknown, where: string) {
  const { items } = checkFields(record, where, {
    day: (value) => typeof value === 'string' && isDay(value),
    typeId: isText,
    items: Array.isArray,
    note: isText,
    sessionId: (id) => id === null || isText(id),
  })
  checkItems(items, where)
}

function checkItems(items: unknown, where: string) {
  ;(items as unknown[]).forEach((item, index) =>
    checkFields(item, `${where}.items[${index}]`, {
      id: isText,
      exerciseId: isText,
      supersetId: (id) => id === null || isText(id),
    }),
  )
}

const checkBodyWeight = (record: unknown, where: string) =>
  void checkFields(record, where, { at: isDate, weight: (value) => isAmount(value) && value !== 0, unit: isUnit })

const checkSettings = (record: unknown, where: string) => void checkFields(record, where, { rest: isAmount, restStart: maybe(isOneOf('auto', 'manual', 'both')) })

function checkSession(record: unknown, where: string) {
  const session = checkFields(record, where, {
    typeId: isText,
    place: isText,
    startedAt: isDate,
    endedAt: (value) => value === null || isDate(value),
    timeKnown: isFlag,
    note: isText,
    entries: Array.isArray,
    source: isOneOf('app', 'import'),
    review: isTexts,
    original: maybe(isText),
  })
  ;(session.entries as unknown[]).forEach((value, entryIndex) => {
    const entryPath = `${where}.entries[${entryIndex}]`
    const entry = checkFields(value, entryPath, {
      id: isText,
      exerciseId: isText,
      supersetId: (id) => id === null || isText(id),
      note: isText,
      sets: Array.isArray,
    })
    ;(entry.sets as unknown[]).forEach((set, setIndex) => checkSet(set, `${entryPath}.sets[${setIndex}]`))
  })
}

function checkSet(value: unknown, where: string) {
  const set = checkFields(value, where, {
    id: isText,
    loggedAt: (at) => at === null || isDate(at),
    parts: (parts) => Array.isArray(parts) && parts.length > 0,
    bar: maybe(isBar),
    failed: isFlag,
    note: isText,
  })
  ;(set.parts as unknown[]).forEach((part, index) => {
    const path = `${where}.parts[${index}]`
    const { pauses } = checkFields(part, path, {
      reps: maybe(isAmount),
      weight: maybe(isAmount),
      assist: maybe(isAmount),
      unit: maybe(isUnit),
      band: maybe(isText),
      seconds: maybe(isAmount),
      meters: maybe(isAmount),
    })
    if (pauses !== undefined)
      checkFields(pauses, `${path}.pauses`, {
        level: isOneOf('some', 'many'),
        at: maybe((at) => Array.isArray(at) && at.every(isAmount)),
      })
  })
}

const CHECKS: Record<Kind, (record: unknown, where: string) => void> = {
  sessionTypes: checkSessionType,
  exercises: checkExercise,
  sessions: checkSession,
  routines: checkRoutine,
  settings: checkSettings,
  bodyWeights: checkBodyWeight,
  plans: checkPlan,
}
