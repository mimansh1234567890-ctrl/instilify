import { Redirect, Stack } from 'expo-router';

import { Loading } from '@/components/Loading';
import { useAuth } from '@/lib/auth';
import { useStaff } from '@/lib/useStaff';

/**
 * The staff area.
 *
 * `server/src/operations/` has had thirteen endpoints behind a `StaffGuard`
 * since it landed, and nothing in the app could call one of them — the API
 * client had no method for any. Everything under here is a view onto those,
 * plus the dispute resolution the disputes module already exposes.
 *
 * The gate is a courtesy, not a boundary. `StaffGuard` on the server is the
 * boundary, and it refuses vaguely on purpose so the existence of the surface
 * is not itself a signal. This redirect only stops the app offering controls
 * that are guaranteed to be refused.
 */
export default function AdminLayout() {
  const { user } = useAuth();
  const { isStaff } = useStaff();

  // `user` is null for a moment on launch while the session is verified.
  // Redirecting on that would bounce staff out of their own area on every
  // cold start.
  if (user === null) return <Loading label="Checking your access" />;
  if (!isStaff) return <Redirect href="/" />;

  return <Stack screenOptions={{ headerShown: false }} />;
}
