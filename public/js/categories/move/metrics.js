// @ts-check
// Move constants shared by its pages: day names, trend ranges and the colour of each activity level.

const ACTIVITY_LEVEL_COLORS = ['var(--act-0)', 'var(--act-1)', 'var(--act-2)', 'var(--act-3)', 'var(--act-stretch)'];

export const DOW_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** @type {[string, string][]} `[value, label]` of each range of Calendar & Trends. */
export const ACTIVITY_TREND_RANGES = [
  ['1w', '1 week'],
  ['4w', '4 weeks'],
  ['12w', '12 weeks'],
  ['26w', '6 months'],
  ['52w', '1 year'],
  ['logged', 'Logged period'],
  ['all', 'All time'],
];

/**
 * The colour of an activity level (0 sedentary … 4 peak, see `stepIntensityLevel()`), or the border colour when the
 * day is not logged.
 * @param {number | null} level
 */
export function activityLevelColor(level) {
  if (level == null) return 'var(--border)';
  return ACTIVITY_LEVEL_COLORS[Math.max(0, Math.min(4, level))] || 'var(--act-0)';
}
