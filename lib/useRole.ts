import { useAuth } from './auth';

/**
 * Which side of the marketplace the signed-in user is on.
 *
 * Instilify is two-sided — brands fund and run campaigns, creators apply to
 * them — but the app showed both sides to everyone. A creator saw "New
 * Campaign"; a brand saw "Apply". The server now rejects those calls with
 * 403, so the UI has to stop offering them in the first place: a button that
 * is guaranteed to fail is worse than no button.
 */
export function useRole() {
  const { user } = useAuth();
  const role = user?.role;

  const isBrand = role === 'BRAND';
  const isCreator = role === 'CREATOR';

  return {
    role,
    isBrand,
    isCreator,
    /** Brands run campaigns: create, edit, fund and release escrow. */
    canRunCampaigns: isBrand,
    /** Creators apply to campaigns and withdraw earnings. */
    canApply: isCreator,
    canWithdraw: isCreator,
    /** Both sides browse creators, but only brands can invite. */
    canInvite: isBrand,
  };
}
