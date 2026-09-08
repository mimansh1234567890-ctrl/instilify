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
import { useAuth, type SelectableRole } from '@/lib/auth';
import { showToast } from '@/components/Toast';
import { api } from '@/lib/api';
import { ScreenTitle } from '@/components/ScreenTitle';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const PASSWORD_RULES = [
  { label: 'At least 8 characters', test: (p: string) => p.length >= 8 },
  { label: 'One uppercase letter', test: (p: string) => /[A-Z]/.test(p) },
  { label: 'One number', test: (p: string) => /\d/.test(p) },
  { label: 'One special character', test: (p: string) => /[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(p) },
];

export default function RegisterScreen() {
  const router = useRouter();
  const { signUp } = useAuth();
  const [role, setRole] = useState<'creator' | 'brand'>('creator');
  const [form, setForm] = useState({ name: '', email: '', password: '', referral: '' });
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [agreed, setAgreed] = useState(false);
  const emailRef = useRef<TextInput>(null);
  const passwordRef = useRef<TextInput>(null);

  // ── Animations ──
  const logoScale = useRef(new Animated.Value(0.5)).current;
  const logoOpacity = useRef(new Animated.Value(0)).current;
  const cardY = useRef(new Animated.Value(50)).current;
  const cardOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.sequence([
      Animated.parallel([
        Animated.spring(logoScale, { toValue: 1, tension: 60, friction: 8, useNativeDriver: true }),
        Animated.timing(logoOpacity, { toValue: 1, duration: 400, useNativeDriver: true }),
      ]),
      Animated.parallel([
        Animated.spring(cardY, { toValue: 0, tension: 50, friction: 10, useNativeDriver: true }),
        Animated.timing(cardOpacity, { toValue: 1, duration: 350, useNativeDriver: true }),
      ]),
    ]).start();
  }, []);

  const set = (key: keyof typeof form) => (v: string) => {
    setForm((prev) => ({ ...prev, [key]: v }));
    if (error) setError(null);
  };

  const passwordScore = PASSWORD_RULES.filter(r => r.test(form.password)).length;
  /* Both of the top two branches were the same hex, so "Good" and "Strong"
     rendered in one colour — the meter had four labels and three states. The
     hex was palette.mint written out. */
  const strengthColor =
    passwordScore === 0 ? palette.border
    : passwordScore <= 1 ? palette.danger
    : passwordScore <= 2 ? palette.amber
    : passwordScore <= 3 ? palette.brand
    : palette.mint;
  const strengthLabel = passwordScore === 0 ? '' : passwordScore <= 1 ? 'Weak' : passwordScore <= 2 ? 'Fair' : passwordScore <= 3 ? 'Good' : 'Strong';

  const handleRegister = async () => {
    // The checkbox was rendered, toggled, and never read — so "I agree" was
    // a decoration on a screen that creates a binding account. Consent is also
    // recorded server-side at signup; agreeing here is what that record means.
    if (!agreed) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      setError('Please accept the Terms and Privacy Policy to continue.');
      return;
    }

    const name = form.name.trim();
    const email = form.email.trim();

    if (!name || !email || !form.password) {
      setError('Please fill in every field.');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      return;
    }
    if (name.length < 2) {
      setError('Please enter your full name.');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      return;
    }
    if (!EMAIL_RE.test(email)) {
      setError('That email address does not look right.');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      return;
    }
    if (passwordScore < 2) {
      setError('Please create a stronger password.');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      return;
    }

    setError(null);
    setLoading(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

    try {
      await signUp(name, email, form.password, role === 'creator' ? 'CREATOR' : 'BRAND');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showToast('success', 'Account created', 'Let\'s set up your profile');

      /*
       * The referral loop had no closing half.
       *
       * The referral screen shares "use my referral code X when you sign up",
       * `POST /referrals/apply/:code` has always existed, and nothing in the
       * app called it or offered anywhere to type a code — so every referral
       * anyone sent was uncloseable, and the person who shared it was told
       * they would be credited.
       *
       * Applied after the account exists, because the endpoint attributes the
       * *signed-in* user. It never blocks the sign-up: a wrong code should
       * cost somebody a credit, not an account, and the server's own reason is
       * worth repeating — it distinguishes an expired code from a self-referral
       * from one already used.
       */
      const code = form.referral.trim();
      if (code) {
        try {
          await api.applyReferralCode(code);
          showToast('success', 'Referral applied', `${code.toUpperCase()} is credited to whoever invited you.`);
        } catch (err) {
          showToast('info', 'Referral code not applied',
            err instanceof Error ? err.message : 'Your account is set up either way.');
        }
      }
    } catch (err: any) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      const msg = err.message?.toLowerCase() || '';
      if (msg.includes('already') || msg.includes('exists') || msg.includes('duplicate') || msg.includes('conflict')) {
        setError('An account with this email already exists. Try signing in instead.');
      } else if (msg.includes('network') || msg.includes('fetch')) {
        setError('No internet connection. Please check your network.');
      } else {
        setError(err.message || 'Could not create your account. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={s.container}>
      <ScreenTitle hidden>Create an account</ScreenTitle>
      <View style={[s.orb, { top: -100, right: -80, backgroundColor: alpha(palette.brandStrong, 0.05) }]} />
      <View style={[s.orb, { bottom: 50, left: -100, width: 350, height: 350, backgroundColor: alpha(palette.primary, 0.06) }]} />

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {/* Logo */}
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
            <Seal size={56} style={s.logoMark} />
            <Text style={s.logoText}>
              Join <Text style={s.logoAccent}>Instilify</Text>
            </Text>
            {/* A claim about platform size nobody measured. The product's actual
                promise is what replaces it. */}
            <Text style={s.tagline}>Work that gets paid, with the money held in escrow</Text>
          </Animated.View>

          {/* Form Card */}
          <Animated.View style={[s.card, { opacity: cardOpacity, transform: [{ translateY: cardY }] }]}>
            {/* Role Toggle with haptic */}
            <View style={s.roleToggle}>
              {(['creator', 'brand'] as const).map((r) => (
                <PressableScale
                  key={r}
                  onPress={() => {
                    setRole(r);
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  }}
                  style={[s.roleBtn, role === r && s.roleBtnActive]}>
                  {/* Drawn, not an emoji: every other icon in the app is a
                      stroke glyph on the same grid, and two stock emoji beside
                      them read as somebody else's artwork. */}
                  <Ionicons
                    name={r === 'creator' ? 'color-palette-outline' : 'business-outline'}
                    size={22}
                    color={role === r ? palette.brand : palette.textDim}
                  />
                  <View>
                    <Text style={[s.roleText, role === r && s.roleTextActive]}>{r === 'creator' ? 'Creator' : 'Brand'}</Text>
                    <Text style={s.roleDesc}>{r === 'creator' ? 'I create content' : 'I run campaigns'}</Text>
                  </View>
                </PressableScale>
              ))}
            </View>

            {/* Google */}
            <PressableScale
              style={s.googleBtn}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                showToast('success', 'Authenticating', 'Signing in with Google...');
                setTimeout(() => router.replace('/'), 1500);
              }}>
              <Ionicons name="logo-google" size={18} color={palette.text} />
              <Text style={s.googleText}>Sign up with Google</Text>
            </PressableScale>

            <View style={s.divider}>
              <View style={s.divLine} />
              <Text style={s.divText}>or</Text>
              <View style={s.divLine} />
            </View>

            {/* Name */}
            <View style={s.inputWrap}>
              <Ionicons name="person-outline" size={18} color={palette.textGhost} style={s.inputIcon} />
              <TextInput
                value={form.name}
                onChangeText={set('name')}
                placeholder="Full name"
                placeholderTextColor={palette.textGhost}
                autoComplete="name"
                textContentType="name"
                returnKeyType="next"
                onSubmitEditing={() => emailRef.current?.focus()}
                editable={!loading}
                style={s.input}
              />
              {form.name.trim().length >= 2 && <Ionicons name="checkmark-circle" size={18} color={palette.mint} />}
            </View>

            {/* Email */}
            <View style={[s.inputWrap, form.email && EMAIL_RE.test(form.email.trim()) ? s.inputValid : null]}>
              <Ionicons name="mail-outline" size={18} color={palette.textGhost} style={s.inputIcon} />
              <TextInput
                ref={emailRef}
                value={form.email}
                onChangeText={set('email')}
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
              {!!form.email && EMAIL_RE.test(form.email.trim()) && <Ionicons name="checkmark-circle" size={18} color={palette.mint} />}
            </View>

            {/* Password */}
            <View style={s.inputWrap}>
              <Ionicons name="lock-closed-outline" size={18} color={palette.textGhost} style={s.inputIcon} />
              <TextInput
                ref={passwordRef}
                value={form.password}
                onChangeText={set('password')}
                placeholder="Create password"
                placeholderTextColor={palette.textGhost}
                secureTextEntry={!showPw}
                autoComplete="new-password"
                textContentType="newPassword"
                returnKeyType="go"
                onSubmitEditing={handleRegister}
                editable={!loading}
                style={s.input}
              />
              {/* /login named this one; these two were missed, and a
                  signed-in audit could not see them at all — both screens
                  redirect away when there is a session. */}
              <PressableScale
                onPress={() => setShowPw(!showPw)}
                style={s.eyeBtn}
                accessibilityRole="button"
                accessibilityLabel={showPw ? 'Hide password' : 'Show password'}>
                <Ionicons name={showPw ? 'eye-off-outline' : 'eye-outline'} size={18} color={palette.textGhost} />
              </PressableScale>
            </View>
            {/* Optional, and the only place in the product a code can be entered. */}
            <View style={s.inputWrap}>
              <Ionicons name="gift-outline" size={18} color={palette.textGhost} style={s.inputIcon} />
              <TextInput
                value={form.referral}
                onChangeText={set('referral')}
                placeholder="Referral code (optional)"
                placeholderTextColor={palette.textGhost}
                autoCapitalize="characters"
                autoCorrect={false}
                editable={!loading}
                accessibilityLabel="Referral code, optional"
                style={s.input}
              />
            </View>

            {/* Password Strength Bar */}
            {form.password.length > 0 && (
              <View style={s.strengthSection}>
                <View style={s.strengthBars}>
                  {[1, 2, 3, 4].map(level => (
                    <View key={level} style={[s.strengthBar, passwordScore >= level && { backgroundColor: strengthColor }]} />
                  ))}
                  <Text style={[s.strengthLabel, { color: strengthColor }]}>{strengthLabel}</Text>
                </View>
                <View style={s.rulesList}>
                  {PASSWORD_RULES.map((rule, i) => (
                    <View key={i} style={s.ruleRow}>
                      <Ionicons
                        name={rule.test(form.password) ? 'checkmark-circle' : 'ellipse-outline'}
                        size={14}
                        color={rule.test(form.password) ? palette.mint : palette.textGhost}
                      />
                      <Text style={[s.ruleText, rule.test(form.password) && { color: palette.textFaint }]}>{rule.label}</Text>
                    </View>
                  ))}
                </View>
              </View>
            )}

            {!!error && (
              <View style={s.errorRow}>
                <Ionicons name="alert-circle-outline" size={15} color={palette.danger} />
                <Text style={s.errorText}>{error}</Text>
              </View>
            )}

            {/* Terms */}
            {/* Registration is blocked until this is ticked, and it was a
                <View> with a tick drawn inside it: nothing told assistive
                technology it was a checkbox, and nothing told anyone whether
                it was on. A person using a screen reader met a required
                control they could not read the state of. */}
            <PressableScale
              style={s.termsRow}
              onPress={() => setAgreed(!agreed)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: agreed }}
              {...(Platform.OS === 'web' ? { 'aria-checked': agreed } : null)}
              accessibilityLabel="I agree to the Terms of Service and Privacy Policy">
              <View style={[s.checkbox, agreed && s.checkboxActive]}>
                {!!agreed && <Ionicons name="checkmark" size={14} color="#fff" />}
              </View>
              <Text style={s.terms}>
                I agree to the <Text style={s.termsLink}>Terms of Service</Text> and{' '}
                <Text style={s.termsLink}>Privacy Policy</Text>
              </Text>
            </PressableScale>

            {/* Register */}
            <PressableScale onPress={handleRegister} disabled={loading} accessibilityLabel="Create your account">
              <LinearGradient
                colors={gradients.primary}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={[s.registerBtn, loading && { opacity: 0.7 }]}>
                {loading ? (
                  <ActivityIndicator color={palette.onPrimary} />
                ) : (
                  <>
                    <Text style={s.registerText}>Create Account</Text>
                    <Ionicons name="arrow-forward" size={18} color={palette.onPrimary} />
                  </>
                )}
              </LinearGradient>
            </PressableScale>
          </Animated.View>

          {/* Sign In Link */}
          <View style={s.bottomRow}>
            <Text style={s.bottomText}>Already have an account? </Text>
            <PressableScale onPress={() => router.replace('/login')}>
              <Text style={s.bottomLink}>Sign in</Text>
            </PressableScale>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  orb: { position: 'absolute', width: 400, height: 400, borderRadius: 200 },
  scroll: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: spacing.xxl, paddingVertical: 40 },

  logoWrap: { alignItems: 'center', marginBottom: 30 },
  logoMark: { marginBottom: spacing.lg },
  logoText: { color: palette.text, fontSize: 28, fontWeight: '800', letterSpacing: -0.5 },
  logoAccent: { color: palette.primary },
  tagline: { color: palette.textGhost, fontSize: 13, fontWeight: '500', marginTop: spacing.xs },

  card: { backgroundColor: palette.surface, borderRadius: radius.xxl, padding: spacing.xxl, borderWidth: 1, borderColor: palette.border },

  roleToggle: { flexDirection: 'row', gap: 10, marginBottom: spacing.xl },
  roleBtn: {
    flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10,
    paddingVertical: 14, paddingHorizontal: 14, borderRadius: radius.lg,
    backgroundColor: palette.fill, borderWidth: 1.5, borderColor: palette.border,
  },
  roleBtnActive: { backgroundColor: alpha(palette.primary, 0.08), borderColor: alpha(palette.primary, 0.25) },
  roleEmoji: { fontSize: 24 },
  roleText: { color: palette.textFaint, fontSize: 14, fontWeight: '700' },
  roleTextActive: { color: palette.primarySoft },
  roleDesc: { color: palette.textGhost, fontSize: 10, marginTop: 1 },

  googleBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10,
    backgroundColor: palette.fill, borderRadius: radius.lg, paddingVertical: 14,
    borderWidth: 1, borderColor: palette.border,
  },
  googleText: { color: palette.text, fontSize: 15, fontWeight: '600' },

  divider: { flexDirection: 'row', alignItems: 'center', marginVertical: 18, gap: spacing.md },
  divLine: { flex: 1, height: 1, backgroundColor: palette.border },
  divText: { color: palette.textGhost, fontSize: 12, fontWeight: '600' },

  inputWrap: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: palette.fill,
    borderRadius: radius.lg, paddingHorizontal: 14, marginBottom: spacing.md,
    borderWidth: 1.5, borderColor: palette.border,
  },
  inputValid: { borderColor: alpha(palette.mint, 0.4) },
  inputIcon: { marginRight: 10 },
  input: { flex: 1, color: palette.text, fontSize: 15, paddingVertical: 14 },
  eyeBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },

  strengthSection: { marginBottom: spacing.lg, marginTop: -4 },
  strengthBars: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginBottom: spacing.sm },
  strengthBar: { flex: 1, height: 3, borderRadius: 1.5, backgroundColor: palette.border },
  strengthLabel: { fontSize: 11, fontWeight: '700', marginLeft: spacing.sm, minWidth: 36 },
  rulesList: { gap: spacing.xs },
  ruleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  ruleText: { color: palette.textGhost, fontSize: 11.5 },

  errorRow: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: alpha(palette.danger, 0.08), borderRadius: radius.md,
    paddingHorizontal: spacing.md, paddingVertical: 10, marginBottom: spacing.sm,
  },
  errorText: { color: palette.danger, fontSize: 12.5, flex: 1, lineHeight: 17 },

  termsRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: 18 },
  checkbox: {
    width: 22, height: 22, borderRadius: 7, borderWidth: 1.5, borderColor: palette.border,
    alignItems: 'center', justifyContent: 'center', marginTop: 1,
  },
  checkboxActive: { backgroundColor: palette.primary, borderColor: palette.primary },
  terms: { color: palette.textGhost, fontSize: 12, lineHeight: 18, flex: 1 },
  termsLink: { color: palette.primary, fontWeight: '600' },

  registerBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm,
    borderRadius: radius.lg, paddingVertical: spacing.lg, minHeight: 54,
  },
  registerText: { color: palette.onPrimary, fontSize: 16, fontWeight: '700' },

  bottomRow: { flexDirection: 'row', justifyContent: 'center', marginTop: spacing.xxl },
  bottomText: { color: palette.textFaint, fontSize: 14 },
  bottomLink: { color: palette.primary, fontSize: 14, fontWeight: '700' },
});
