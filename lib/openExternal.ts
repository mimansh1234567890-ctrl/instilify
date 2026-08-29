import { Linking } from 'react-native';

/**
 * Opening a link that came from somebody else's data.
 *
 * `brandProfile.website` was validated as `@IsString() @Length(0, 200)` and
 * nothing else, so the server accepted `javascript:alert(document.cookie)`,
 * `file:///etc/passwd` and `http://localhost:6380` — verified by storing all
 * three through the API. app/brand-detail.tsx then handed the value straight
 * to `Linking.openURL`, on a profile any creator can open.
 *
 * The field is validated properly now, but rows written before that are still
 * in the database and a second opinion at the point of opening costs nothing.
 * Deliverable and document links get the same treatment: those URLs are typed
 * in or uploaded too.
 *
 * `mailto:` and `tel:` are allowed because the CRM builds them deliberately.
 * Everything else — javascript:, data:, file:, intent:, anything unknown — is
 * refused rather than handed to the platform to interpret.
 */
const ALLOWED = ['http:', 'https:', 'mailto:', 'tel:'] as const;

export function schemeOf(url: string): string | null {
  const m = /^([a-z][a-z0-9+.-]*):/i.exec(url.trim());
  return m ? m[1].toLowerCase() + ':' : null;
}

/** True when this is a link worth handing to the platform. */
export function isOpenable(url: string | null | undefined): boolean {
  if (!url || !url.trim()) return false;
  const scheme = schemeOf(url);
  // A bare "instilify.com" has no scheme; it is opened as https below.
  if (!scheme) return /^[\w-]+(\.[\w-]+)+/.test(url.trim());
  return (ALLOWED as readonly string[]).includes(scheme);
}

/**
 * Opens the link, or does nothing and reports why.
 *
 * Returns the reason rather than showing it, so the caller decides whether a
 * refusal deserves a toast or silence.
 */
export async function openExternal(
  url: string | null | undefined,
): Promise<{ opened: true } | { opened: false; reason: string }> {
  if (!url || !url.trim()) return { opened: false, reason: 'There is no link here.' };
  if (!isOpenable(url)) {
    return { opened: false, reason: 'That link does not look like a web address, so it was not opened.' };
  }
  const target = schemeOf(url) ? url.trim() : `https://${url.trim()}`;
  try {
    await Linking.openURL(target);
    return { opened: true };
  } catch {
    return { opened: false, reason: 'Nothing on this device could open that link.' };
  }
}
