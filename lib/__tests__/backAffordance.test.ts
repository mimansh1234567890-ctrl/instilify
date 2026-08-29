/**
 * Every stack route must offer a way back.
 *
 * `app/_layout.tsx` sets `headerShown: false` for the whole stack, so no route
 * gets a system back button — each one draws its own. Three did not:
 * /financial-centre, /saved-creators and /agency-dashboard. On web there is no
 * swipe-back gesture to fall back on, so all three were dead ends.
 *
 * /saved-creators was the worst of them. Its endpoint answers a creator with
 * 403, the screen renders that as a bare line of text, and the profile menu
 * offers the row to creators — so tapping it produced "Saved creators / This
 * action is for brand accounts" and nothing else on the screen at all.
 *
 * This is checked in source rather than by rendering because it is a property
 * of every route, and rendering ninety-eight of them takes minutes and a
 * running API. A screen that satisfies this can still be wrong; one that fails
 * it is wrong for certain.
 */

const fs = jest.requireActual<{
  readFileSync(p: string, encoding: string): string;
  existsSync(p: string): boolean;
}>('fs');

/**
 * Routes that deliberately have no way back.
 *
 * Each is a gate: leaving it by going back would skip the thing it exists to
 * ask for. All three offer a different exit instead — onboarding and
 * profile-setup continue forwards, and two-factor-challenge offers "Cancel and
 * sign in again", which returns to /login rather than into the account.
 */
const GATES = new Set([
  'onboarding',
  'profile-setup',
  'two-factor-challenge',
  'login',
  'register',
  'forgot-password',
  'reset-password',
  '(tabs)',
  '+not-found',
  'modal',
]);

/** Anything that takes the user back, however it is drawn. */
/*
 * `<ScreenHeader />` counts because it draws the control itself — a 44pt back
 * button wired to `router.back()`, tested in components/__tests__. Twenty
 * screens moved onto it and the literal `arrow-back` went with them; without
 * this the guard would call every one of them a dead end.
 *
 * `onBack={null}` is the opt-out for a screen with nowhere to go back to, so a
 * header carrying it does not satisfy the guard.
 */
const SHARED_HEADER = /<ScreenHeader(?![^>]*onBack=\{null\})/;
const BACK = /arrow-back|chevron-back|router\.back\(\)|navigation\.goBack|close-outline|Cancel and sign in/;

describe('every stack route can be left', () => {
  const layout = fs.readFileSync('app/_layout.tsx', 'utf8');

  it('still hides the system header, which is what makes this necessary', () => {
    expect(layout).toMatch(/headerShown:\s*false/);
  });

  const names = [...layout.matchAll(/<Stack\.Screen\s+name="([^"]+)"/g)].map((m) => m[1]);

  it('finds the routes to check', () => {
    expect(names.length).toBeGreaterThan(40);
  });

  it('draws a back control on every route that is not a gate', () => {
    const stuck: string[] = [];
    for (const name of names) {
      if (GATES.has(name)) continue;
      const file = `app/${name}.tsx`;
      if (!fs.existsSync(file)) continue;
      const src = fs.readFileSync(file, 'utf8');
      if (!BACK.test(src) && !SHARED_HEADER.test(src)) stuck.push(name);
    }
    expect(stuck).toEqual([]);
  });
});
