import { AGENCY_SCOPE } from '../agency-copy';

/**
 * These strings are printed to people, directly beneath figures the client
 * renders as rupees. Both once ended "Currency is paise." — true of the
 * payload, false of everything on the screen around it. On the billing screen
 * it sat two lines above "₹885".
 */
describe('agency scope captions', () => {
  const captions = Object.entries(AGENCY_SCOPE);

  it.each(captions)('%s does not describe the payload to the reader', (_name, text) => {
    expect(text).not.toMatch(/paise|minor unit|BigInt/i);
  });

  it.each(captions)('%s still says what is being counted', (_name, text) => {
    expect(text).toMatch(/organisation/);
    expect(text.trim().endsWith('.')).toBe(true);
  });
});
