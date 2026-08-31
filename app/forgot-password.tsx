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
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PressableScale } from '@/components/motion';
import { alpha, gradients, palette , radius, spacing} from '@/constants/theme';
import { api } from '@/lib/api';
import { showToast } from '@/components/Toast';
import { ScreenTitle } from '@/components/ScreenTitle';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Step = 'email' | 'otp' | 'password' | 'done';

export default function ForgotPasswordScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState(['', '', '', '', '', '']);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resendCooldown, setResendCooldown] = useState(0);

  const otpRefs = useRef<(TextInput | null)[]>([]);
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const slideAnim = useRef(new Animated.Value(30)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, { toValue: 1, duration: 400, useNativeDriver: true }),
      Animated.spring(slideAnim, { toValue: 0, tension: 50, friction: 10, useNativeDriver: true }),
    ]).start();
  }, [step]);

  // Resend countdown timer
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setInterval(() => setResendCooldown(c => c - 1), 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  const handleSendOtp = async () => {
    const trimmed = email.trim();
    if (!trimmed || !EMAIL_RE.test(trimmed)) {
      setError('Please enter a valid email address.');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      return;
    }
    setError(null);
    setLoading(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      await api.forgotPassword(trimmed);
      setStep('otp');
      setResendCooldown(60);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showToast('success', 'Code sent!', `Check your inbox at ${trimmed}`);
    } catch (err: any) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setError(err.message || 'Could not send reset code. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async () => {
    const code = otp.join('');
    if (code.length < 6) {
      setError('Please enter the full 6-digit code.');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      return;
    }
    setError(null);
    setLoading(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      await api.verifyOtp(email.trim(), code);
      setStep('password');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showToast('success', 'Code verified!', 'Now set your new password');
    } catch (err: any) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setError(err.message || 'Invalid or expired code. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async () => {
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setError(null);
    setLoading(true);
    try {
      await api.resetPassword(email.trim(), otp.join(''), password);
      setStep('done');
    } catch (err: any) {
      setError(err.message || 'Could not reset password. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleOtpChange = (text: string, index: number) => {
    const newOtp = [...otp];
    newOtp[index] = text.slice(-1); // Only keep last char
    setOtp(newOtp);
    setError(null);

    // Auto-focus next
    if (text && index < 5) {
      otpRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpKeyPress = (key: string, index: number) => {
    if (key === 'Backspace' && !otp[index] && index > 0) {
      otpRefs.current[index - 1]?.focus();
    }
  };

  return (
    <View style={s.container}>
      <ScreenTitle hidden>Reset your password</ScreenTitle>
      <View style={[s.orb, { top: -100, left: -80, backgroundColor: alpha(palette.primary, 0.06) }]} />

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView
          contentContainerStyle={[s.scroll, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 30 }]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>

          {/* Back Button */}
          <PressableScale onPress={() => router.back()} style={s.backBtn} accessibilityLabel="Go back">
            <Ionicons name="arrow-back" size={22} color={palette.text} />
          </PressableScale>

          {/* Header */}
          <View style={s.header}>
            <LinearGradient colors={gradients.primary} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.iconCircle}>
              <Ionicons
                name={step === 'done' ? 'checkmark' : step === 'otp' ? 'keypad' : step === 'password' ? 'lock-closed' : 'mail'}
                size={28}
                color={palette.onPrimary}
              />
            </LinearGradient>
          </View>

          <View style={s.card}>
            {/* STEP: EMAIL */}
            {step === 'email' && (
              <>
                <Text style={s.title}>Reset your password</Text>
                <Text style={s.desc}>Enter your email address and we'll send you a 6-digit verification code.</Text>

                <View style={s.inputWrap}>
                  <Ionicons name="mail-outline" size={18} color={palette.textGhost} style={s.inputIcon} />
                  <TextInput
                    value={email}
                    onChangeText={v => { setEmail(v); setError(null); }}
                    placeholder="Email address"
                    placeholderTextColor={palette.textGhost}
                    keyboardType="email-address"
                    autoCapitalize="none"
                    autoComplete="email"
                    editable={!loading}
                    style={s.input}
                  />
                </View>

                {!!error && (
                  <View style={s.errorRow}>
                    <Ionicons name="alert-circle-outline" size={15} color={palette.danger} />
                    <Text style={s.errorText}>{error}</Text>
                  </View>
                )}

                <PressableScale onPress={handleSendOtp} disabled={loading}>
                  <LinearGradient colors={gradients.primary} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[s.btn, loading && { opacity: 0.7 }]}>
                    {loading ? <ActivityIndicator color={palette.onPrimary} /> : <Text style={s.btnText}>Send Code</Text>}
                  </LinearGradient>
                </PressableScale>
              </>
            )}

            {/* STEP: OTP */}
            {step === 'otp' && (
              <>
                <Text style={s.title}>Enter verification code</Text>
                <Text style={s.desc}>We sent a 6-digit code to <Text style={{ color: palette.primary, fontWeight: '600' }}>{email.trim()}</Text></Text>

                <View style={s.otpRow}>
                  {otp.map((digit, i) => (
                    <TextInput
                      key={i}
                      ref={ref => { otpRefs.current[i] = ref; }}
                      value={digit}
                      onChangeText={text => handleOtpChange(text, i)}
                      onKeyPress={({ nativeEvent }) => handleOtpKeyPress(nativeEvent.key, i)}
                      keyboardType="number-pad"
                      maxLength={1}
                      style={[s.otpBox, digit && s.otpBoxFilled]}
                      editable={!loading}
                    />
                  ))}
                </View>

                {!!error && (
                  <View style={s.errorRow}>
                    <Ionicons name="alert-circle-outline" size={15} color={palette.danger} />
                    <Text style={s.errorText}>{error}</Text>
                  </View>
                )}

                <PressableScale onPress={handleVerifyOtp} disabled={loading}>
                  <LinearGradient colors={gradients.primary} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[s.btn, loading && { opacity: 0.7 }]}>
                    {loading ? <ActivityIndicator color={palette.onPrimary} /> : <Text style={s.btnText}>Verify Code</Text>}
                  </LinearGradient>
                </PressableScale>

                <PressableScale onPress={handleSendOtp} style={s.resendBtn} disabled={loading || resendCooldown > 0}>
                  <Text style={s.resendText}>
                    {resendCooldown > 0
                      ? `Resend in ${resendCooldown}s`
                      : <>Didn't receive it? <Text style={{ color: palette.primary, fontWeight: '700' }}>Resend</Text></>}
                  </Text>
                </PressableScale>
              </>
            )}

            {/* STEP: NEW PASSWORD */}
            {step === 'password' && (
              <>
                <Text style={s.title}>Create new password</Text>
                <Text style={s.desc}>Your new password must be at least 8 characters.</Text>

                <View style={s.inputWrap}>
                  <Ionicons name="lock-closed-outline" size={18} color={palette.textGhost} style={s.inputIcon} />
                  <TextInput
                    value={password}
                    onChangeText={v => { setPassword(v); setError(null); }}
                    placeholder="New password"
                    placeholderTextColor={palette.textGhost}
                    secureTextEntry={!showPw}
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

                <View style={s.inputWrap}>
                  <Ionicons name="lock-closed-outline" size={18} color={palette.textGhost} style={s.inputIcon} />
                  <TextInput
                    value={confirmPassword}
                    onChangeText={v => { setConfirmPassword(v); setError(null); }}
                    placeholder="Confirm new password"
                    placeholderTextColor={palette.textGhost}
                    secureTextEntry={!showPw}
                    onSubmitEditing={handleResetPassword}
                    editable={!loading}
                    style={s.input}
                  />
                </View>

                {/* Strength indicator */}
                <View style={s.strengthRow}>
                  {[1, 2, 3, 4].map(level => (
                    <View
                      key={level}
                      style={[
                        s.strengthBar,
                        password.length >= level * 3 && {
                          backgroundColor: password.length >= 12 ? palette.mint : password.length >= 8 ? palette.amber : palette.danger,
                        },
                      ]}
                    />
                  ))}
                  <Text style={s.strengthText}>
                    {password.length === 0 ? '' : password.length < 8 ? 'Weak' : password.length < 12 ? 'Good' : 'Strong'}
                  </Text>
                </View>

                {!!error && (
                  <View style={s.errorRow}>
                    <Ionicons name="alert-circle-outline" size={15} color={palette.danger} />
                    <Text style={s.errorText}>{error}</Text>
                  </View>
                )}

                <PressableScale onPress={handleResetPassword} disabled={loading}>
                  <LinearGradient colors={gradients.primary} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[s.btn, loading && { opacity: 0.7 }]}>
                    {loading ? <ActivityIndicator color="#fff" /> : <Text style={s.btnText}>Reset Password</Text>}
                  </LinearGradient>
                </PressableScale>
              </>
            )}

            {/* STEP: DONE */}
            {step === 'done' && (
              <>
                <View style={s.doneWrap}>
                  <View style={s.doneCircle}>
                    <Ionicons name="checkmark" size={40} color={palette.mint} />
                  </View>
                  <Text style={s.title}>Password reset!</Text>
                  <Text style={s.desc}>Your password has been successfully changed. You can now sign in with your new password.</Text>
                </View>

                <PressableScale onPress={() => router.replace('/login')}>
                  <LinearGradient colors={gradients.primary} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={s.btn}>
                    <Text style={s.btnText}>Back to Sign In</Text>
                  </LinearGradient>
                </PressableScale>
              </>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  orb: { position: 'absolute', width: 400, height: 400, borderRadius: 200 },
  scroll: { flexGrow: 1, paddingHorizontal: spacing.xxl },

  backBtn: { width: 44, height: 44, borderRadius: 14, backgroundColor: palette.surface, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: palette.border, marginBottom: spacing.xxl },

  header: { alignItems: 'center', marginBottom: 30 },
  iconCircle: { width: 72, height: 72, borderRadius: radius.xxl, alignItems: 'center', justifyContent: 'center' },

  card: { backgroundColor: palette.surface, borderRadius: radius.xxl, padding: spacing.xxl, borderWidth: 1, borderColor: palette.border },

  title: { color: palette.text, fontSize: 22, fontWeight: '800', letterSpacing: -0.3, marginBottom: spacing.sm },
  desc: { color: palette.textFaint, fontSize: 14, lineHeight: 21, marginBottom: spacing.xxl },

  inputWrap: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: palette.fill,
    borderRadius: radius.lg, paddingHorizontal: 14, marginBottom: spacing.md,
    borderWidth: 1, borderColor: palette.border,
  },
  inputIcon: { marginRight: 10 },
  input: { flex: 1, color: palette.text, fontSize: 15, paddingVertical: 14 },
  eyeBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },

  otpRow: { flexDirection: 'row', justifyContent: 'center', gap: spacing.sm, marginBottom: spacing.xxl },
  otpBox: {
    width: 48, height: 56, borderRadius: 14, backgroundColor: palette.fill,
    borderWidth: 1.5, borderColor: palette.border, color: palette.text,
    fontSize: 22, fontWeight: '700', textAlign: 'center',
  },
  otpBoxFilled: { borderColor: palette.primary, backgroundColor: alpha(palette.primary, 0.06) },

  strengthRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginBottom: spacing.xl, marginTop: spacing.xs },
  strengthBar: { flex: 1, height: 3, borderRadius: 1.5, backgroundColor: palette.border },
  strengthText: { color: palette.textGhost, fontSize: 11, fontWeight: '600', marginLeft: spacing.sm, minWidth: 40 },

  errorRow: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: alpha(palette.danger, 0.08), borderRadius: radius.md,
    paddingHorizontal: spacing.md, paddingVertical: 10, marginBottom: spacing.lg,
  },
  errorText: { color: palette.danger, fontSize: 12.5, flex: 1, lineHeight: 17 },

  btn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm,
    borderRadius: radius.lg, paddingVertical: spacing.lg, minHeight: 54,
  },
  btnText: { color: palette.onPrimary, fontSize: 16, fontWeight: '700' },

  resendBtn: { alignItems: 'center', marginTop: spacing.lg },
  resendText: { color: palette.textFaint, fontSize: 13 },

  doneWrap: { alignItems: 'center', marginBottom: spacing.xxl },
  doneCircle: {
    width: 80, height: 80, borderRadius: 40,
    backgroundColor: alpha(palette.mint, 0.1), alignItems: 'center', justifyContent: 'center', marginBottom: spacing.xl,
  },
});
