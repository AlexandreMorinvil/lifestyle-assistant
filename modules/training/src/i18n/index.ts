import { en } from './en'

/** Every visible string comes from here. A second language only needs another file of the same shape. */
export type Strings = typeof en
export const t: Strings = en
