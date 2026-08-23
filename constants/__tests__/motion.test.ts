import { duration, pressScale, spring, stagger, travel } from '../motion';

/**
 * The motion tokens, checked for the properties that make motion feel designed
 * rather than applied.
 *
 * These are not arbitrary numbers defended by taste. Each assertion below is a
 * rule that, when broken, produces a specific complaint people actually make
 * about apps.
 */
describe('motion tokens', () => {
  it('keeps press feedback beneath the threshold where a tap reads as lag', () => {
    // Past roughly a tenth of a second the response stops feeling caused by the
    // finger, which is when people tap a second time.
    expect(duration.instant).toBeLessThanOrEqual(100);
  });

  it('keeps every duration short enough not to be waited through', () => {
    for (const d of Object.values(duration)) {
      expect(d).toBeLessThanOrEqual(400);
    }
  });

  it('orders the durations by the size of what is moving', () => {
    expect(duration.instant).toBeLessThan(duration.base);
    expect(duration.base).toBeLessThan(duration.slow);
  });

  it('damps presses hard enough that nothing visibly bounces', () => {
    // Underdamped springs read as a toy on a control that moves money.
    const critical = 2 * Math.sqrt(spring.press.stiffness * spring.press.mass);
    expect(spring.press.damping).toBeGreaterThan(critical * 0.6);
  });

  it('caps the stagger so a long list does not become a queue', () => {
    expect(stagger.max).toBeLessThanOrEqual(8);
    // The longest anyone waits for the last visible row to arrive.
    expect(stagger.step * stagger.max).toBeLessThanOrEqual(400);
  });

  it('moves entering elements far enough to have a direction, not a journey', () => {
    expect(travel.sm).toBeGreaterThan(0);
    expect(travel.md).toBeLessThanOrEqual(24);
  });

  it('presses in by an amount that is felt rather than watched', () => {
    expect(pressScale).toBeGreaterThan(0.92);
    expect(pressScale).toBeLessThan(1);
  });
});
