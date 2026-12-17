// @ts-check
// Saves a text file: a download in a browser, Android's file picker in the app.
import { getBodyPlugin } from '../../body-bridge.js';

/**
 * @param {{ name: string, type: string, content: string }} file
 * @returns {Promise<boolean>} False when the person closed the file picker.
 */
export async function saveTextFile({ name, type, content }) {
  const plugin = getBodyPlugin();
  if (plugin) return Boolean((await plugin.exportFile({ name, type, content }))?.saved);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type: `${type};charset=utf-8` }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
  return true;
}
