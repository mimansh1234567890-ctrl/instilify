import { render, screen } from '@testing-library/react-native';

import { Loading } from '../Loading';

/**
 * react-native-web renders ActivityIndicator as an <svg> with no role and no
 * text. Measured on /creator-score while its request was in flight: zero
 * controls, zero headings, nothing announced — a screen reader user was told
 * neither that something was coming nor which screen they were on.
 */
describe('Loading', () => {
  it('announces what is being waited for', async () => {
    await render(<Loading label="Loading your wallet" />);
    expect(screen.getByLabelText('Loading your wallet')).toBeTruthy();
  });

  it('has a default a screen reader can still use', async () => {
    await render(<Loading />);
    expect(screen.getByLabelText('Loading')).toBeTruthy();
  });

  it('is a progress indicator, not a button or plain text', async () => {
    await render(<Loading />);
    // Asserted on the prop rather than through getByRole: the testing library's
    // role query does not map `progressbar`, though the prop is what reaches
    // the platform.
    expect(screen.getByLabelText('Loading').props.accessibilityRole).toBe('progressbar');
  });
});

describe('screen-level waits across the app', () => {
  const fs = jest.requireActual<{
    readFileSync(p: string, e: string): string;
    readdirSync(p: string, o: { withFileTypes: true }): { name: string; isDirectory(): boolean }[];
  }>('fs');

  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const full = `${dir}/${e.name}`;
      if (e.isDirectory()) return e.name === '__tests__' ? [] : walk(full);
      return /\.tsx$/.test(e.name) ? [full] : [];
    });

  it('never leave a bare ActivityIndicator where a screen is waiting', () => {
    /**
     * A spinner inside a button is deliberately still an ActivityIndicator:
     * that button keeps its own name and busy state, and a second live region
     * announcing itself beside it would be noise. What this forbids is the
     * screen-level case — a wait with nothing to announce.
     */
    const offenders: string[] = [];
    for (const file of walk('app')) {
      const src = fs.readFileSync(file, 'utf8');
      for (const m of src.matchAll(/<ActivityIndicator[\s\S]{0,200}?\/>/g)) {
        const before = src.slice(Math.max(0, m.index! - 400), m.index!);
        const insideControl = /<(PressableScale|Pressable|TouchableOpacity)\b(?![\s\S]*<\/)/.test(before);
        const buttonSpinner = /color="#fff"|onPrimary/.test(m[0]);
        if (!insideControl && !buttonSpinner) offenders.push(`${file}: ${m[0].replace(/\s+/g, ' ').slice(0, 60)}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
