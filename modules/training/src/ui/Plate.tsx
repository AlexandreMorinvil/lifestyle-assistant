import type { CSSProperties } from 'react'
import type { SessionType } from '../db/types'

// Named colors are stored in older logs. Custom colors are stored as six-digit hex.
const presets = {
  yellow: '#e7af0c', blue: '#2263d1', red: '#d3342b', green: '#1f8f53',
  orange: '#e06b12', violet: '#7a4fd0', teal: '#0f8c94', gray: '#6b7680',
  crimson: '#de2340', coral: '#ff887a', burgundy: '#72243b', gold: '#e5a53d',
} as const
export type TypeColor = keyof typeof presets
export const TYPE_COLORS = Object.keys(presets) as TypeColor[]

// Only pass known colors into CSS, including values restored from a backup.
export function plateColor(type: Pick<SessionType, 'color'> | undefined): string {
  const color = type?.color ?? 'gray'
  if (/^#[0-9a-f]{6}$/i.test(color)) return color.toLowerCase()
  return Object.hasOwn(presets, color) ? presets[color as TypeColor] : presets.gray
}

/** A weight plate in the session type's color. The name is always written next to it. */
export function Plate({ type, size = 28 }: { type: Pick<SessionType, 'color'> | undefined; size?: number }) {
  return (
    <svg className="plate" viewBox="0 0 32 32" width={size} height={size} style={{ '--plate': plateColor(type) } as CSSProperties} aria-hidden>
      <path fillRule="evenodd" d="M16 1a15 15 0 1 0 0 30 15 15 0 0 0 0-30Zm0 11.5a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7Z" />
      <circle cx="16" cy="16" r="10.5" />
    </svg>
  )
}
