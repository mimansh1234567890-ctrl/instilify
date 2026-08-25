/**
 * How wide a day cell is, so a week fits in a row.
 *
 * Lives here rather than in the screen because it is arithmetic, and the bug
 * it had was arithmetic: the row subtracted `6 * 4` for margins before
 * dividing by seven. The margins belong to the cells, not to the gaps between
 * them — seven cells at margin 2 is 28px, not 24 — so every row came out 4px
 * wider than the space it had, at every screen width. The seventh cell
 * wrapped, and each week rendered as six days beneath a seven-day header,
 * putting every date on the wrong weekday.
 */

export const DAYS_IN_WEEK = 7;

/** Margin applied to each side of a cell, so 2 * 2 per cell. */
export const CELL_MARGIN = 2;

export function dayCellSize(windowWidth: number, horizontalPadding: number): number {
  const usable = windowWidth - horizontalPadding * 2 - DAYS_IN_WEEK * CELL_MARGIN * 2;
  return usable / DAYS_IN_WEEK;
}

/** What one row actually occupies, cells plus their margins. */
export function weekRowWidth(cellSize: number): number {
  return (cellSize + CELL_MARGIN * 2) * DAYS_IN_WEEK;
}
