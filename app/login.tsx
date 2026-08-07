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
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import { alpha, gradients, palette } from '@/constants/theme';
import { useAuth } from '@/lib/auth';
import { showToast } from '@/components/Toast';
import {
  isBiometricAvailable,
  getBiometricType,
  authenticateWithBiometric,
  isBiometricEnabled,
} from '@/lib/biometric';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function LoginScreen() {
  const router = useRouter();
  const { signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [biometricType, setBiometricType] = useState<'face' | 'fingerprint' | null>(null);
  const passwordRef = useRef<TextInput>(null);

  // ── Entrance Animations ──
  const logoScale = useRef(new Animated.Value(0.5)).current;
  const logoOpacity = useRef(new Animated.Value(0)).current;
  const cardTranslateY = useRef(new Animated.Value(60)).current;
  const cardOpacity = useRef(new Animated.Value(0)).current;
  const bottomOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.sequence([
      // Logo bounces in
      Animated.parallel([
        Animated.spring(logoScale, { toValue: 1, tension: 60, friction: 8, useNativeDriver: true }),
        Animated.timing(logoOpacity, { toValue: 1, duration: 400, useNativeDriver: true }),
      ]),
      // Card slides up
      Animated.parallel([
        Animated.spring(cardTranslateY, { toValue: 0, tension: 50, friction: 10, useNativeDriver: true }),
        Animated.timing(cardOpacity, { toValue: 1, duration: 350, useNativeDriver: true }),
      ]),
      // Bottom fades in
      Animated.timing(bottomOpacity, { toValue: 1, duration: 300, useNativeDriver: true }),
    ]).start();

    // Check biometric
    checkBiometric();
  }, []);

  const checkBiometric = async () => {
    const available = await isBiometricAvailable();
    const enabled = await isBiometricEnabled();
    if (available && enabled) {
      const type = await getBiometricType();
      setBiometricType(type);
    }
  };

  const handleBiometric = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const success = await authenticateWithBiometric();
    if (success) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showToast('success', 'Welcome back!', 'Authenticated with biometrics');
      // The auth context handles session restore — biometric just confirms identity
    }
  };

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
      await signIn(trimmed, password);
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
      {/* Background orbs with pulse */}
      <Animated.View style={[s.orb, { top: -80, left: -60, backgroundColor: alpha(palette.primary, 0.08), opacity: logoOpacity }]} />
      <Animated.View style={[s.orb, { bottom: 100, right: -80, width: 300, height: 300, backgroundColor: alpha(palette.mint, 0.05), opacity: logoOpacity }]} />

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {/* Logo with entrance animation */}
          <Animated.View style={[s.logoWrap, { opacity: logoOpacity, transform: [{ scale: logoScale }] }]}>
            <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.logoGrad}>
              <Ionicons name="sparkles" size={28} color="#fff" />
            </LinearGradient>
            <Text style={s.logoText}>
              Insti<Text style={s.logoAccent}>lify</Text>
            </Text>
            <Text style={s.tagline}>Where Influence Meets Intelligence</Text>
          </Animated.View>

          {/* Form Card with slide-up */}
          <Animated.View style={[s.card, { opacity: cardOpacity, transform: [{ translateY: cardTranslateY }] }]}>
            <Text style={s.cardTitle}>Welcome back</Text>
            <Text style={s.cardSub}>Sign in to your account</Text>

            {/* Biometric button */}
            {biometricType && (
              <TouchableOpacity style={s.biometricBtn} onPress={handleBiometric} activeOpacity={0.7}>
                <View style={s.biometricIcon}>
                  <Ionicons
                    name={biometricType === 'face' ? 'scan-outline' : 'finger-print-outline'}
                    size={24}
                    color={palette.primary}
                  />
                </View>
                <Text style={s.biometricText}>
                  Sign in with {biometricType === 'face' ? 'Face ID' : 'Touch ID'}
                </Text>
              </TouchableOpacity>
            )}

            {/* Google button */}
            <TouchableOpacity
              style={s.googleBtn}
              activeOpacity={0.7}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                showToast('info', 'Coming Soon', 'Google sign-in will be available in the next update');
              }}>
              <Ionicons name="logo-google" size={18} color={palette.text} />
              <Text style={s.googleText}>Continue with Google</Text>
            </TouchableOpacity>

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
              {email && EMAIL_RE.test(email.trim()) && (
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
              <TouchableOpacity
                onPress={() => setShowPw(!showPw)}
                style={s.eyeBtn}
                accessibilityRole="button"
                accessibilityLabel={showPw ? 'Hide password' : 'Show password'}>
                <Ionicons name={showPw ? 'eye-off-outline' : 'eye-outline'} size={18} color={palette.textGhost} />
              </TouchableOpacity>
            </View>

            {error && (
              <Animated.View style={s.errorRow}>
                <Ionicons name="alert-circle-outline" size={15} color={palette.danger} />
                <Text style={s.errorText}>{error}</Text>
              </Animated.View>
            )}

            <TouchableOpacity
              style={s.forgotBtn}
              onPress={() => router.push('/forgot-password')}>
              <Text style={s.forgotText}>Forgot password?</Text>
            </TouchableOpacity>

            {/* Sign In */}
            <TouchableOpacity onPress={handleLogin} activeOpacity={0.8} disabled={loading}>
              <LinearGradient
                colors={gradients.primary}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={[s.signInBtn, loading && { opacity: 0.7 }]}>
                {loading ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <>
                    <Text style={s.signInText}>Sign In</Text>
                    <Ionicons name="arrow-forward" size={18} color="#fff" />
                  </>
                )}
              </LinearGradient>
            </TouchableOpacity>
          </Animated.View>

          {/* Sign Up Link with fade */}
          <Animated.View style={[s.bottomRow, { opacity: bottomOpacity }]}>
            <Text style={s.bottomText}>Don&apos;t have an account? </Text>
            <TouchableOpacity onPress={() => router.push('/register')}>
              <Text style={s.bottomLink}>Create one</Text>
            </TouchableOpacity>
          </Animated.View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  orb: { position: 'absolute', width: 400, height: 400, borderRadius: 200 },
  scroll: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 24, paddingVertical: 40 },

  logoWrap: { alignItems: 'center', marginBottom: 36 },
  logoGrad: { width: 68, height: 68, borderRadius: 24, alignItems: 'center', justifyContent: 'center', marginBottom: 16 },
  logoText: { color: palette.text, fontSize: 34, fontWeight: '800', letterSpacing: -0.5 },
  logoAccent: { color: palette.primary },
  tagline: { color: palette.textGhost, fontSize: 13, fontWeight: '500', marginTop: 4 },

  card: {
    backgroundColor: palette.surface,
    borderRadius: 24,
    padding: 24,
    borderWidth: 1,
    borderColor: palette.border,
  },
  cardTitle: { color: palette.text, fontSize: 24, fontWeight: '800', letterSpacing: -0.3 },
  cardSub: { color: palette.textFaint, fontSize: 14, marginTop: 4, marginBottom: 20 },

  biometricBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    backgroundColor: alpha(palette.primary, 0.06),
    borderRadius: 16,
    paddingVertical: 14,
    borderWidth: 1,
    borderColor: alpha(palette.primary, 0.15),
    marginBottom: 10,
  },
  biometricIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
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
    backgroundColor: palette.fillRaised,
    borderRadius: 16,
    paddingVertical: 14,
    borderWidth: 1,
    borderColor: palette.borderStrong,
  },
  googleText: { color: palette.text, fontSize: 15, fontWeight: '600' },

  divider: { flexDirection: 'row', alignItems: 'center', marginVertical: 20, gap: 12 },
  divLine: { flex: 1, height: 1, backgroundColor: palette.border },
  divText: { color: palette.textGhost, fontSize: 12, fontWeight: '600' },

  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: palette.fill,
    borderRadius: 16,
    paddingHorizontal: 14,
    marginBottom: 12,
    borderWidth: 1.5,
    borderColor: palette.border,
  },
  inputValid: { borderColor: alpha(palette.mint, 0.4) },
  inputIcon: { marginRight: 10 },
  input: { flex: 1, color: palette.text, fontSize: 15, paddingVertical: 14 },
  eyeBtn: { padding: 4 },

  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: alpha(palette.danger, 0.08),
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 4,
  },
  errorText: { color: palette.danger, fontSize: 12.5, flex: 1, lineHeight: 17 },

  forgotBtn: { alignSelf: 'flex-end', marginTop: 8, marginBottom: 20 },
  forgotText: { color: palette.primary, fontSize: 13, fontWeight: '600' },

  signInBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 16,
    paddingVertical: 16,
    minHeight: 54,
  },
  signInText: { color: '#fff', fontSize: 16, fontWeight: '700' },

  bottomRow: { flexDirection: 'row', justifyContent: 'center', marginTop: 24 },
  bottomText: { color: palette.textFaint, fontSize: 14 },
  bottomLink: { color: palette.primary, fontSize: 14, fontWeight: '700' },
});
