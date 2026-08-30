import { render, screen } from '@testing-library/react-native';

import { Toggle } from '../Toggle';

/**
 * A switch has to say what it switches.
 *
 * Every call site put the words in a sibling `<Text>` — "Face ID", "Dark
 * mode", "Reduce motion" — which a sighted person reads and a screen reader
 * never reaches. Measured by tabbing through the running app: the two switches
 * on /settings announced as "switch, off" with no name at all.
 *
 * The prop is optional in the type because the control still functions without
 * it. The second test is what makes it non-optional in practice.
 */
describe('Toggle', () => {
  it('announces what it controls', async () => {
    await render(<Toggle value={false} onValueChange={() => {}} label="Reduce motion" />);
    expect(screen.getByRole('switch', { name: 'Reduce motion' })).toBeTruthy();
  });

  it('reports its state, not just its name', async () => {
    await render(<Toggle value onValueChange={() => {}} label="Face ID" />);
    expect(screen.getByRole('switch', { name: 'Face ID' }).props.value).toBe(true);
  });

  it('is used with a label everywhere in the app', () => {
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

    const unlabelled: string[] = [];
    for (const file of walk('app').concat(walk('components'))) {
      const src = fs.readFileSync(file, 'utf8');
      // Each <Toggle …> element, however many lines it spans.
      for (const m of src.matchAll(/<Toggle\b[^>]*?\/>/gs)) {
        if (!/\blabel=/.test(m[0])) unlabelled.push(`${file}: ${m[0].replace(/\s+/g, ' ').slice(0, 60)}`);
      }
    }
    expect(unlabelled).toEqual([]);
  });
});
