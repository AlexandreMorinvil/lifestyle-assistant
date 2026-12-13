// @ts-check
// The #/move/<page> routes: picks the overview, the trends, or the overview with the steps dialog open.
import { isValidDateKey, todayKey } from '../../core/dates.js';
import { renderActivityOverview } from './overview.js';
import { renderActivityTrends } from './trends.js';

/**
 * @param {string} [sub] The page: `overview` (default), `trends` (or its old names `stats` and `history`) or `log`.
 * @param {string} [arg] A day, for the overview and the steps dialog.
 */
export function renderActivity(sub = 'overview', arg) {
  if (sub === 'trends' || sub === 'stats' || sub === 'history') {
    renderActivityTrends();
    return;
  }
  if (sub === 'log') {
    const key = isValidDateKey(arg) && arg <= todayKey() ? arg : todayKey();
    renderActivityOverview(key, { openEditorFor: key });
    return;
  }
  renderActivityOverview(arg);
}
