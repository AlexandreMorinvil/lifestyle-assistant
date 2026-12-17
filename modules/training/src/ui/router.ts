/** Internal links always stay under the host category or its settings. */
export const linkTo = (...parts: string[]) => {
  if (parts[0] === 'settings') return '#/settings/training'
  return '#/training/' + (parts.map(encodeURIComponent).join('/') || 'today')
}

export function navigate(...parts: string[]) {
  window.location.hash = linkTo(...parts)
}

/** For a page that should not stay in the Back history, such as a deleted session. */
export function replaceRoute(...parts: string[]) {
  window.location.replace(linkTo(...parts))
}
