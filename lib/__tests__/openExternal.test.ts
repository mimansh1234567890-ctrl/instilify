import { isOpenable, schemeOf } from '../openExternal';

/**
 * `brandProfile.website` was `@IsString() @Length(0, 200)` and nothing more.
 * Stored through the real API and confirmed accepted with a 200:
 * `javascript:alert(document.cookie)`, `file:///etc/passwd`,
 * `http://localhost:6380`. brand-detail.tsx passed the value to
 * `Linking.openURL` on a profile any creator can open.
 */
describe('links from somebody else\'s data', () => {
  it.each([
    'javascript:alert(document.cookie)',
    'JavaScript:alert(1)',
    'file:///etc/passwd',
    'data:text/html,<script>alert(1)</script>',
    'intent://evil#Intent;scheme=http;end',
    'vbscript:msgbox(1)',
  ])('refuses %s', (url) => {
    expect(isOpenable(url)).toBe(false);
  });

  it.each([
    'https://instilify.com',
    'http://example.in/campaign',
    'mailto:someone@example.com',
    'tel:+919820011223',
    'northwind.in',
  ])('opens %s', (url) => {
    expect(isOpenable(url)).toBe(true);
  });

  it('treats an empty or whitespace link as nothing to open', () => {
    expect(isOpenable('')).toBe(false);
    expect(isOpenable('   ')).toBe(false);
    expect(isOpenable(null)).toBe(false);
  });

  it('reads the scheme case-insensitively, because that is how it gets past a check', () => {
    expect(schemeOf('JaVaScRiPt:alert(1)')).toBe('javascript:');
    expect(schemeOf('no-scheme-here.com')).toBeNull();
  });
});
