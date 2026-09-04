import { useFonts } from 'expo-font';
import { Stack, useRouter, useSegments } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Platform, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import 'react-native-reanimated';

import { palette } from '@/constants/theme';
import { configureForegroundBehaviour } from '@/lib/push';
import { usePushNavigation } from '@/lib/usePushNavigation';
import { useReducedMotion } from '@/components/motion';
import { inertOffscreenScreens } from '@/lib/inertOffscreen';
import { screenTransition } from '@/lib/screenTransition';
import { AuthProvider, useAuth } from '@/lib/auth';
import { CampaignsProvider } from '@/lib/campaigns';

// Must be set before any notification arrives, not when one does.
configureForegroundBehaviour();
import { ChatProvider } from '@/lib/chat';
import { NotificationsProvider } from '@/lib/notifications';
import { ToastProvider } from '@/components/Toast';
import { LoadingScreen } from '@/components/LoadingScreen';
import { BiometricGate } from '@/components/BiometricGate';

export {
  // Catch any errors thrown by the Layout component.
  ErrorBoundary,
} from 'expo-router';

export const unstable_settings = {
  // Ensure that reloading on `/modal` keeps a back button present.
  initialRouteName: '(tabs)',
};

// Prevent the splash screen from auto-hiding before asset loading is complete.
SplashScreen.preventAutoHideAsync();

/** Routes reachable while signed out. Everything else redirects to /login. */
const PUBLIC_ROUTES = ['login', 'register', 'onboarding', 'forgot-password'];

/** Routes reachable during profile setup (before profile is complete). */
const SETUP_ROUTES = ['profile-setup'];

export default function RootLayout() {
  const [loaded, error] = useFonts({
    SpaceMono: require('../assets/fonts/SpaceMono-Regular.ttf'),
  });

  // Expo Router uses Error Boundaries to catch errors in the navigation tree.
  useEffect(() => {
    if (error) throw error;
  }, [error]);

  if (!loaded) {
    return null;
  }

  return (
    <SafeAreaProvider>
      <ToastProvider>
        <AuthProvider>
          <CampaignsProvider>
            <ChatProvider>
              <NotificationsProvider>
                <RootLayoutNav />
              </NotificationsProvider>
            </ChatProvider>
          </CampaignsProvider>
        </AuthProvider>
      </ToastProvider>
    </SafeAreaProvider>
  );
}

function RootLayoutNav() {
  const { user, ready, hasOnboarded, hasProfile } = useAuth();

  /**
   * Where a tapped push actually takes somebody.
   *
   * Held until the gate below has settled, because it redirects on every
   * segment change until the session resolves — navigating to a deal before
   * then means the gate replaces it a tick later and the push appears to do
   * nothing.
   *
   * `hasProfile` is part of the condition and not only `ready`: an account
   * mid-setup is pushed to `/profile-setup` by that same gate, and a deal
   * screen underneath it would be a flash the person never asked for.
   */
  usePushNavigation(ready && !!user && hasProfile);
  const segments = useSegments();
  const router = useRouter();

  /**
   * Navigation is the animation this app performs most — every screen change.
   *
   * It was `slide_from_right` unconditionally, so somebody who had asked their
   * phone to reduce motion still got a full slide on every push. The entrances
   * inside screens read that setting; the transitions between them did not.
   *
   * `fade` rather than `none`: a screen that simply appears is disorienting,
   * and the setting asks for less movement, not for less feedback.
   *
   * Above the `if (!ready)` return, and that is the whole point. It was below
   * it, so the first render — session still resolving — never called this hook
   * and the next one did. React counts hooks per render and crashed the app on
   * every launch: "Rendered more hooks than during the previous render."
   */
  const reducedMotion = useReducedMotion();
  const transition = screenTransition(reducedMotion);

  // Hold the splash until fonts *and* the persisted session have both resolved,
  // otherwise the login screen flashes before the restored user lands.
  useEffect(() => {
    if (ready) {
      SplashScreen.hideAsync();
    }
  }, [ready]);

  useEffect(() => {
    if (!ready) return;

    const root = segments[0];
    const onPublicRoute = PUBLIC_ROUTES.includes(root as string);
    const onSetupRoute = SETUP_ROUTES.includes(root as string);

    if (!user) {
      // ── Not logged in ──
      if (!hasOnboarded) {
        // First-time user → onboarding
        if (root !== 'onboarding') router.replace('/onboarding');
      } else if (!onPublicRoute) {
        // Returning user, not on login/register → push to login
        router.replace('/login');
      }
    } else if (!hasProfile) {
      // ── Logged in but profile incomplete ──
      if (!onSetupRoute) {
        router.replace('/profile-setup');
      }
    } else if (onPublicRoute || onSetupRoute) {
      // ── Logged in with complete profile, on auth/setup page → go home ──
      router.replace('/(tabs)');
    }
  }, [ready, user, hasOnboarded, hasProfile, segments, router]);

  /* After the router has settled on a screen, take the one it just left out of
     the tab order. See lib/inertOffscreen.ts — the previous screen stays in the
     document at zero height with all of its controls still focusable. */
  useEffect(() => {
    if (!ready) return;
    const id = setTimeout(inertOffscreenScreens, 350);
    return () => clearTimeout(id);
  }, [ready, segments]);

  if (!ready) {
    return <LoadingScreen />;
  }

  return (
    <BiometricGate>
      {/* `backgroundColor` was removed from expo-status-bar in SDK 54's
          edge-to-edge Android model; the bar is translucent over the app bg. */}
      <StatusBar style="light" />
      {/*
        * One landmark, so a screen reader has somewhere to skip to.
        *
        * Measured across sixteen screens: zero landmarks. There is no shared
        * screen header in this app — every screen writes its own — so headings
        * cannot be fixed from here, but the main region can, and it is the one
        * that lets somebody jump past the navigation to the content.
        */}
      <View style={{ flex: 1 }} {...(Platform.OS === 'web' ? { role: 'main' } : null)}>
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: palette.bg },
          animation: transition,
        }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="onboarding" options={{ animation: 'fade', gestureEnabled: false }} />
        <Stack.Screen name="login" options={{ animation: 'fade', gestureEnabled: false }} />
        <Stack.Screen name="register" />
        <Stack.Screen name="forgot-password" />
        <Stack.Screen name="profile-setup" options={{ animation: transition, gestureEnabled: false }} />
        <Stack.Screen name="discover" />
        <Stack.Screen name="conversation" />
        <Stack.Screen name="analytics" />
        <Stack.Screen name="notifications" />
        <Stack.Screen name="campaign-new" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
        <Stack.Screen name="campaign-apply" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
        <Stack.Screen name="campaign-detail" />
        {/* The deal loop: negotiate a price, deliver against it, get paid,
            review, and rebook. These were built server-first and had no way in
            from the app until now. */}
        <Stack.Screen name="negotiate" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
        <Stack.Screen name="deal-timeline" />
        <Stack.Screen name="deliverable-history" />
        <Stack.Screen name="milestone" />
        <Stack.Screen name="campaign-edit" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
        <Stack.Screen name="milestone-new" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
        <Stack.Screen name="financial-centre" />
        <Stack.Screen name="creator-score" />
        <Stack.Screen name="my-applications" />
        <Stack.Screen name="work" />
        <Stack.Screen name="change-password" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
        <Stack.Screen name="send-proposal" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
        <Stack.Screen name="saved-creators" />
        <Stack.Screen name="leave-review" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
        <Stack.Screen name="creator-detail" />
        <Stack.Screen name="contracts" />
        <Stack.Screen name="crm" />
        <Stack.Screen name="invoices" />
        <Stack.Screen name="settings" />
        <Stack.Screen name="edit-profile" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
        <Stack.Screen name="ai-assistant" />
        <Stack.Screen name="media-kit" />
        <Stack.Screen name="search" />
        <Stack.Screen name="calendar" />
        <Stack.Screen name="reports" />
        <Stack.Screen name="referral" />
        <Stack.Screen name="documents" />
        {/* No `app/otp.tsx` exists — the OTP step lives inside
            forgot-password.tsx, so this route pointed at nothing. */}
        <Stack.Screen name="support" />
        <Stack.Screen name="portfolio" />
        <Stack.Screen name="withdraw" />
        <Stack.Screen name="escrow" />
        <Stack.Screen name="disputes" />
        <Stack.Screen name="payout-account" />
        <Stack.Screen name="team" />
        <Stack.Screen name="brand-detail" />
        <Stack.Screen name="resolution" />
        <Stack.Screen name="proof" />
        <Stack.Screen name="content-library" />
        <Stack.Screen name="proposals" />

        <Stack.Screen name="milestones" />
        <Stack.Screen name="reviews" />
        <Stack.Screen name="payouts" />
        <Stack.Screen name="campaign-analytics" />
        <Stack.Screen name="contacts" />
        <Stack.Screen name="audience" />
        <Stack.Screen name="rate-card" />
        <Stack.Screen name="saved" />
        <Stack.Screen name="campaign-marketplace" />
        <Stack.Screen name="invoice-create" />
        <Stack.Screen name="invoice-detail" />
        <Stack.Screen name="contract-detail" />
        <Stack.Screen name="tax-center" />
        <Stack.Screen name="revenue-analytics" />
        <Stack.Screen name="payment-methods" />
        <Stack.Screen name="creator-wrapped" />
        <Stack.Screen name="ai-insights" />
        <Stack.Screen name="content-review" />
        <Stack.Screen name="achievements" />
        <Stack.Screen name="security-settings" />

        <Stack.Screen name="caption-generator" />
        <Stack.Screen name="leaderboard" />
        <Stack.Screen name="connect-socials" />
        <Stack.Screen name="deal-tracker" />
        <Stack.Screen name="tags-segments" />
        <Stack.Screen name="outreach-templates" />
        <Stack.Screen name="follow-up-queue" />
        <Stack.Screen name="contract-create" />

        <Stack.Screen name="file-browser" />
        <Stack.Screen name="content-performance" />
        <Stack.Screen name="platform-breakdown" />
        <Stack.Screen name="growth-tracker" />

        <Stack.Screen name="media-kit-editor" />
        <Stack.Screen name="content-scheduler" />
        <Stack.Screen name="hashtag-research" />
        <Stack.Screen name="collab-finder" />
        <Stack.Screen name="privacy-settings" />
        <Stack.Screen name="subscription" />
        <Stack.Screen name="help-center" />
        <Stack.Screen name="audit-logs" />

        {/* Agency screens */}
        <Stack.Screen name="agency-dashboard" />
        <Stack.Screen name="agency-clients" />
        <Stack.Screen name="agency-roster" />
        <Stack.Screen name="agency-billing" />
        {/* Missing routes that existed as files but were never registered */}
        <Stack.Screen name="contact-detail" />
        <Stack.Screen name="creator-performance" />
        <Stack.Screen name="tracking-links" />
        <Stack.Screen name="sessions" />
        <Stack.Screen name="two-factor-setup" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
        <Stack.Screen name="two-factor-challenge" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
        <Stack.Screen name="modal" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
      </Stack>
      </View>
    </BiometricGate>
  );
}
