/** Small per-device settings. A blocked or full localStorage never breaks the app. */
export function readLocal<T>(key: string): T | undefined {
  try {
    const text = localStorage.getItem('la.training.' + key)
    return text === null ? undefined : (JSON.parse(text) as T)
  } catch {
    return undefined
  }
}

export function writeLocal(key: string, value: unknown) {
  try {
    if (value === undefined) localStorage.removeItem('la.training.' + key)
    else localStorage.setItem('la.training.' + key, JSON.stringify(value))
  } catch {
    // Losing one of these is harmless.
  }
}
