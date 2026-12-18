import type { Settings } from './types'

/** Fixed, so that two devices change the same record. */
export const SETTINGS_ID = 'settings'

export type SettingValues = Required<Pick<Settings, 'rest' | 'restStart'>>

const DEFAULTS: SettingValues = { rest: 90, restStart: 'auto' }

/** The record is only written when the user changes something, so there is nothing to agree on before. */
export const withDefaults = <T extends Partial<Settings>>(stored: T | undefined) => ({ ...DEFAULTS, ...stored })
