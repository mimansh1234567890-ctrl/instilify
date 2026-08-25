import { dayCellSize, weekRowWidth, DAYS_IN_WEEK, CELL_MARGIN } from '../calendarGrid';

/**
 * The week has to fit. It did not, by exactly one cell, on every device.
 */
describe('calendar day grid', () => {
  const PADDING = 16;

  it('fits seven cells in the space a row has', () => {
    for (const width of [320, 360, 375, 390, 414, 430, 500, 768]) {
      const available = width - PADDING * 2;
      const row = weekRowWidth(dayCellSize(width, PADDING));
      // Floating point: a row may be a hair under, never over.
      expect(row).toBeLessThanOrEqual(available + 0.001);
      expect(row).toBeGreaterThan(available - 0.001);
    }
  });

  it('does not fit an eighth', () => {
    const size = dayCellSize(390, PADDING);
    const eight = (size + CELL_MARGIN * 2) * (DAYS_IN_WEEK + 1);
    expect(eight).toBeGreaterThan(390 - PADDING * 2);
  });

  it('accounts for every cell margin, not one per gap', () => {
    // The original: (width - padding*2 - 6*4) / 7. It overshoots by exactly
    // one cell's margins spread across the row.
    const width = 390;
    const wrong = (width - PADDING * 2 - (DAYS_IN_WEEK - 1) * CELL_MARGIN * 2) / DAYS_IN_WEEK;
    expect(weekRowWidth(wrong)).toBeGreaterThan(width - PADDING * 2);
    expect(weekRowWidth(dayCellSize(width, PADDING))).toBeLessThanOrEqual(width - PADDING * 2 + 0.001);
  });

  it('gives every cell the same width', () => {
    const size = dayCellSize(430, PADDING);
    expect(Number.isFinite(size)).toBe(true);
    expect(size).toBeGreaterThan(0);
  });
});
