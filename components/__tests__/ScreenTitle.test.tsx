import { render, screen } from '@testing-library/react-native';

import { ScreenTitle } from '../ScreenTitle';

/**
 * 98 of 108 routes offered a screen reader no heading at all — measured by
 * walking the running app. The titles were there; they were `<Text>`.
 */
describe('ScreenTitle', () => {
  it('is announced as a heading', async () => {
    await render(<ScreenTitle>Contracts</ScreenTitle>);
    expect(screen.getByRole('header', { name: 'Contracts' })).toBeTruthy();
  });

  it('keeps the style the screen was already applying', async () => {
    const style = { fontSize: 20, fontWeight: '700' as const };
    await render(<ScreenTitle style={style}>Analytics</ScreenTitle>);
    expect(screen.getByRole('header', { name: 'Analytics' }).props.style).toEqual(style);
  });

  it('does not truncate unless the screen asked it to', async () => {
    await render(<ScreenTitle>Revenue analytics</ScreenTitle>);
    expect(screen.getByRole('header').props.numberOfLines).toBeUndefined();
  });
});

describe('screen titles across the app', () => {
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

  it('are never a plain Text again', () => {
    // The shape this replaced. A screen that reintroduces it has a title no
    // screen reader can navigate to.
    const offenders = walk('app').filter((f) =>
      /<Text style=\{s\.headerTitle\}/.test(fs.readFileSync(f, 'utf8')),
    );
    expect(offenders).toEqual([]);
  });
});
