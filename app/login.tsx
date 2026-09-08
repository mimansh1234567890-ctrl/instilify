import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput, View,
} from 'react-native';

import { Seal } from '@/components/Seal';
import { PressableScale } from '@/components/motion';
import { alpha, gradients, palette , radius, spacing} from '@/constants/theme';
import { duration, stagger } from '@/constants/motion';
import { useAuth } from '@/lib/auth';
import { showToast } from '@/components/Toast';
import { ScreenTitle } from '@/components/ScreenTitle';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function LoginScreen() {
  const router = useRouter();
  const { signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const passwordRef = useRef<TextInput>(null);

  // ── Entrance Animations ──
  const logoScale = useRef(new Animated.Value(0.5)).current;
  const logoOpacity = useRef(new Animated.Value(0)).current;
  const cardTranslateY = useRef(new Animated.Value(60)).current;
  const cardOpacity = useRef(new Animated.Value(0)).current;
  const bottomOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    /**
     * Staggered, not sequenced.
     *
     * `Animated.sequence` made each stage wait for the previous one to finish,
     * and the first two are springs — so "Don't have an account? Create one"
     * did not reach full opacity until 2,446ms after load, measured. The one
     * route out of this screen for somebody who does not have an account was
     * invisible for two and a half seconds.
     *
     * The stages now overlap: the whole entrance is over in about 400ms, the
     * order still reads top to bottom, and the durations come from the motion
     * tokens rather than three numbers picked here.
     */
    Animated.parallel([
      Animated.parallel([
        Animated.spring(logoScale, { toValue: 1, tension: 60, friction: 8, useNativeDriver: true }),
        Animated.timing(logoOpacity, {
          toValue: 1, duration: duration.base, useNativeDriver: true,
        }),
      ]),
      Animated.parallel([
        Animated.spring(cardTranslateY, {
          toValue: 0, tension: 50, friction: 10, delay: stagger.step, useNativeDriver: true,
        }),
        Animated.timing(cardOpacity, {
          toValue: 1, duration: duration.base, delay: stagger.step, useNativeDriver: true,
        }),
      ]),
      Animated.timing(bottomOpacity, {
        toValue: 1, duration: duration.base, delay: stagger.step * 2, useNativeDriver: true,
      }),
    ]).start();

  }, []);

  const handleLogin = async () => {
    const trimmed = email.trim();

    if (!trimmed || !password) {
      setError('Please enter your email and password.');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      return;
    }
    if (!EMAIL_RE.test(trimmed)) {
      setError('That email address does not look right.');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      return;
    }
    // Server enforces MinLength(8); telling the user 6 was wrong guidance.
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      return;
    }

    setError(null);
    setLoading(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

    try {
      const result = await signIn(trimmed, password);

      /**
       * A correct password is not the whole sign-in when the account has a
       * second factor. There is no session yet, so celebrating here would be a
       * success animation for something that has not happened — and the router
       * would push into an app the user cannot load.
       */
      if (result.twoFactorRequired) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
        router.push({
          pathname: '/two-factor-challenge',
          params: { pendingToken: result.pendingToken },
        });
        return;
      }

      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showToast('success', 'Welcome back!', 'Signed in successfully');
    } catch (err: any) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      const msg = err.message?.toLowerCase() || '';
      if (msg.includes('not found') || msg.includes('no user')) {
        setError('No account found with this email. Want to create one?');
      } else if (msg.includes('invalid') || msg.includes('password') || msg.includes('credentials')) {
        setError('Invalid email or password. Please try again.');
      } else if (msg.includes('google')) {
        setError('This account uses Google sign-in. Tap "Continue with Google" instead.');
      } else if (msg.includes('network') || msg.includes('fetch')) {
        setError('No internet connection. Please check your network.');
      } else {
        setError(err.message || 'Could not sign you in. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={s.container}>
      <ScreenTitle hidden>Sign in</ScreenTitle>
      {/* Background orbs with pulse */}
      <Animated.View style={[s.orb, { top: -80, left: -60, backgroundColor: alpha(palette.primary, 0.08), opacity: logoOpacity }]} />
      <Animated.View style={[s.orb, { bottom: 100, right: -80, width: 300, height: 300, backgroundColor: alpha(palette.brandStrong, 0.05), opacity: logoOpacity }]} />

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {/* Logo with entrance animation */}
          <Animated.View style={[s.logoWrap, { opacity: logoOpacity, transform: [{ scale: logoScale }] }]}>
            {/*
              The seal, and no tile behind it.

              This was the Logomark — two uprights with a form between them —
              inside a brand-gradient rounded square. Two things were wrong with
              that. The company had two marks, which is the one option that is
              definitely wrong; and a mark that needs a coloured tile to sit on
              is a mark that cannot stand on its own ground.

              The seal is drawn ON ink, which is what this screen already is, so
              the tile just goes. See docs/DESIGN_SYSTEM.md for why this mark
              won and the other was retired.
            */}
            <Seal size={60} style={s.logoMark} />
            <Text style={s.logoText}>
              Insti<Text style={s.logoAccent}>lify</Text>
            </Text>
            <Text style={s.tagline}>Where brands and creators get paid</Text>
          </Animated.View>

          {/* Form Card with slide-up */}
          <Animated.View style={[s.card, { opacity: cardOpacity, transform: [{ translateY: cardTranslateY }] }]}>
            <Text style={s.cardTitle}>Welcome back</Text>
            <Text style={s.cardSub}>Sign in to your account</Text>

            {/* No biometric button here. It cannot work on this screen: the
                session is restored before login is reachable, so a scan has
                nothing to unlock — it used to show "Welcome back!" over a
                screen that did not change. Biometric is an app lock now, in
                Settings, gating the app once a session exists. */}

            {/* Google button */}
            <PressableScale
              style={s.googleBtn}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                // "Coming Soon" implied it was unbuilt. It is built on both
                // sides — `api.googleAuth` and the server's verifier — and
                // waits on a GOOGLE_CLIENT_ID plus the native sign-in
                // dependency. Saying that is more use than a release promise.
                showToast(
                  'info',
                  'Not configured yet',
                  'Google sign-in needs a client ID on this build. Use email and password for now.',
                );
              }}>
              <Ionicons name="logo-google" size={18} color={palette.text} />
              <Text style={s.googleText}>Continue with Google</Text>
            </PressableScale>

            <View style={s.divider}>
              <View style={s.divLine} />
              <Text style={s.divText}>or</Text>
              <View style={s.divLine} />
            </View>

            {/* Email */}
            <View style={[s.inputWrap, email && EMAIL_RE.test(email.trim()) ? s.inputValid : null]}>
              <Ionicons name="mail-outline" size={18} color={palette.textGhost} style={s.inputIcon} />
              <TextInput
                value={email}
                onChangeText={(v) => {
                  setEmail(v);
                  if (error) setError(null);
                }}
                placeholder="Email address"
                placeholderTextColor={palette.textGhost}
                keyboardType="email-address"
                autoCapitalize="none"
                autoComplete="email"
                textContentType="emailAddress"
                returnKeyType="next"
                onSubmitEditing={() => passwordRef.current?.focus()}
                editable={!loading}
                style={s.input}
              />
              {!!email && EMAIL_RE.test(email.trim()) && (
                <Ionicons name="checkmark-circle" size={18} color={palette.mint} />
              )}
            </View>

            {/* Password */}
            <View style={s.inputWrap}>
              <Ionicons name="lock-closed-outline" size={18} color={palette.textGhost} style={s.inputIcon} />
              <TextInput
                ref={passwordRef}
                value={password}
                onChangeText={(v) => {
                  setPassword(v);
                  if (error) setError(null);
                }}
                placeholder="Password"
                placeholderTextColor={palette.textGhost}
                secureTextEntry={!showPw}
                autoComplete="current-password"
                textContentType="password"
                returnKeyType="go"
                onSubmitEditing={handleLogin}
                editable={!loading}
                style={s.input}
              />
              <PressableScale
                onPress={() => setShowPw(!showPw)}
                style={s.eyeBtn}
                accessibilityRole="button"
                accessibilityLabel={showPw ? 'Hide password' : 'Show password'}>
                <Ionicons name={showPw ? 'eye-off-outline' : 'eye-outline'} size={18} color={palette.textGhost} />
              </PressableScale>
            </View>

            {!!error && (
              <Animated.View style={s.errorRow}>
                <Ionicons name="alert-circle-outline" size={15} color={palette.danger} />
                <Text style={s.errorText}>{error}</Text>
              </Animated.View>
            )}

            <PressableScale
              style={s.forgotBtn}
              onPress={() => router.push('/forgot-password')}>
              <Text style={s.forgotText}>Forgot password?</Text>
            </PressableScale>

            {/* Sign In */}
            <PressableScale onPress={handleLogin} disabled={loading}>
              <LinearGradient
                colors={gradients.primary}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={[s.signInBtn, loading && { opacity: 0.7 }]}>
                {loading ? (
                  <ActivityIndicator color={palette.onPrimary} />
                ) : (
                  <>
                    <Text style={s.signInText}>Sign In</Text>
                    <Ionicons name="arrow-forward" size={18} color={palette.onPrimary} />
                  </>
                )}
              </LinearGradient>
            </PressableScale>
          </Animated.View>

          {/* Sign Up Link with fade */}
          <Animated.View style={[s.bottomRow, { opacity: bottomOpacity }]}>
            <Text style={s.bottomText}>Don&apos;t have an account? </Text>
            <PressableScale onPress={() => router.push('/register')}>
              <Text style={s.bottomLink}>Create one</Text>
            </PressableScale>
          </Animated.View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  orb: { position: 'absolute', width: 400, height: 400, borderRadius: 200 },
  scroll: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: spacing.xxl, paddingVertical: 40 },

  logoWrap: { alignItems: 'center', marginBottom: 36 },
  logoMark: { marginBottom: spacing.lg },
  logoText: { color: palette.text, fontSize: 34, fontWeight: '800', letterSpacing: -0.5 },
  logoAccent: { color: palette.primary },
  tagline: { color: palette.textGhost, fontSize: 13, fontWeight: '500', marginTop: spacing.xs },

  card: {
    backgroundColor: palette.surface,
    borderRadius: radius.xxl,
    padding: spacing.xxl,
    borderWidth: 1,
    borderColor: palette.border,
  },
  cardTitle: { color: palette.text, fontSize: 24, fontWeight: '800', letterSpacing: -0.3 },
  cardSub: { color: palette.textFaint, fontSize: 14, marginTop: spacing.xs, marginBottom: spacing.xl },

  biometricBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    backgroundColor: alpha(palette.primary, 0.06),
    borderRadius: radius.lg,
    paddingVertical: 14,
    borderWidth: 1,
    borderColor: alpha(palette.primary, 0.15),
    marginBottom: 10,
  },
  biometricIcon: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    backgroundColor: alpha(palette.primary, 0.1),
    alignItems: 'center',
    justifyContent: 'center',
  },
  biometricText: { color: palette.primary, fontSize: 15, fontWeight: '600' },

  googleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    backgroundColor: palette.fill,
    borderRadius: radius.lg,
    paddingVertical: 14,
    borderWidth: 1,
    borderColor: palette.border,
  },
  googleText: { color: palette.text, fontSize: 15, fontWeight: '600' },

  divider: { flexDirection: 'row', alignItems: 'center', marginVertical: spacing.xl, gap: spacing.md },
  divLine: { flex: 1, height: 1, backgroundColor: palette.border },
  divText: { color: palette.textGhost, fontSize: 12, fontWeight: '600' },

  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: palette.fill,
    borderRadius: radius.lg,
    paddingHorizontal: 14,
    marginBottom: spacing.md,
    borderWidth: 1.5,
    borderColor: palette.border,
  },
  inputValid: { borderColor: alpha(palette.mint, 0.4) },
  inputIcon: { marginRight: 10 },
  input: { flex: 1, color: palette.text, fontSize: 15, paddingVertical: 14 },
  eyeBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },

  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: alpha(palette.danger, 0.08),
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    marginBottom: spacing.xs,
  },
  errorText: { color: palette.danger, fontSize: 12.5, flex: 1, lineHeight: 17 },

  forgotBtn: { alignSelf: 'flex-end', marginTop: spacing.sm, marginBottom: spacing.xl },
  forgotText: { color: palette.primary, fontSize: 13, fontWeight: '600' },

  signInBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    borderRadius: radius.lg,
    paddingVertical: spacing.lg,
    minHeight: 54,
  },
  signInText: { color: palette.onPrimary, fontSize: 16, fontWeight: '700' },

  bottomRow: { flexDirection: 'row', justifyContent: 'center', marginTop: spacing.xxl },
  bottomText: { color: palette.textFaint, fontSize: 14 },
  bottomLink: { color: palette.primary, fontSize: 14, fontWeight: '700' },
});
