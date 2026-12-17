/** Accepts "47.5", "47,5" and " 47.5 ". Returns undefined for anything that is not a number of 0 or more. */
export function parseNumber(text: string): number | undefined {
  const cleaned = text.trim().replace(',', '.')
  if (!/^(\d+\.?\d*|\.\d+)$/.test(cleaned)) return undefined
  return round(Number(cleaned))
}

/** Removes binary rounding noise such as 0.30000000000000004. */
export const round = (value: number) => Math.round(value * 1000) / 1000

export const stepValue = (value: number | undefined, delta: number) => Math.max(0, round((value ?? 0) + delta))
