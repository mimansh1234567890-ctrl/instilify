import React, { useState, useRef, useEffect } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, TextInput, Dimensions,
  KeyboardAvoidingView, Platform, Animated,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { palette, gradients, alpha, radius, spacing } from '@/constants/theme';

const { width } = Dimensions.get('window');
const BOX_SIZE = 52;

export default function OTPScreen() {
  const router = useRouter();
  const { email } = useLocalSearchParams<{ email: string }>();
  const [otp, setOtp] = useState(['', '', '', '', '', '']);
  const [timer, setTimer] = useState(60);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const refs = useRef<(TextInput | null)[]>([]);

  // Countdown
  useEffect(() => {
    if (timer <= 0) return;
    const id = setInterval(() => setTimer(t => t - 1), 1000);
    return () => clearInterval(id);
  }, [timer]);

  // Entrance animation
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const slideAnim = useRef(new Animated.Value(30)).current;
  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, { toValue: 1, duration: 500, useNativeDriver: true }),
      Animated.spring(slideAnim, { toValue: 0, tension: 50, friction: 10, useNativeDriver: true }),
    ]).start();
  }, []);

  const handleChange = (text: string, index: number) => {
    if (error) setError(null);
    const digit = text.replace(/[^0-9]/g, '');
    const newOtp = [...otp];
    newOtp[index] = digit;
    setOtp(newOtp);

    if (digit && index < 5) {
      refs.current[index + 1]?.focus();
    }
  };

  const handleKeyPress = (e: any, index: number) => {
    if (e.nativeEvent.key === 'Backspace' && !otp[index] && index > 0) {
      refs.current[index - 1]?.focus();
      const newOtp = [...otp];
      newOtp[index - 1] = '';
      setOtp(newOtp);
    }
  };

  const handleVerify = async () => {
    const code = otp.join('');
    if (code.length !== 6) {
      setError('Please enter the complete 6-digit code');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }
    setLoading(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    // Simulate verification
    setTimeout(() => {
      setLoading(false);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.replace('/profile-setup');
    }, 1500);
  };

  const handleResend = () => {
    if (timer > 0) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setTimer(60);
    setOtp(['', '', '', '', '', '']);
    refs.current[0]?.focus();
  };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {/* Header */}
        <View style={s.header}>
          <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
            <Ionicons name="arrow-back" size={22} color={palette.text} />
          </TouchableOpacity>
        </View>

        <Animated.View style={[s.content, { opacity: fadeAnim, transform: [{ translateY: slideAnim }] }]}>
          {/* Icon */}
          <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.iconCircle}>
            <Ionicons name="mail-open" size={28} color="#fff" />
          </LinearGradient>

          <Text style={s.title}>Verify Your Email</Text>
          <Text style={s.subtitle}>
            We sent a 6-digit code to{'\n'}
            <Text style={s.email}>{email || 'your email'}</Text>
          </Text>

          {/* OTP Boxes */}
          <View style={s.otpRow}>
            {otp.map((digit, i) => (
              <TextInput
                key={i}
                ref={ref => { refs.current[i] = ref; }}
                value={digit}
                onChangeText={t => handleChange(t, i)}
                onKeyPress={e => handleKeyPress(e, i)}
                keyboardType="number-pad"
                maxLength={1}
                style={[
                  s.otpBox,
                  digit ? s.otpBoxFilled : null,
                  error ? s.otpBoxError : null,
                ]}
                selectionColor={palette.primary}
                autoFocus={i === 0}
              />
            ))}
          </View>

          {/* Error */}
          {error ? (
            <View style={s.errorRow}>
              <Ionicons name="alert-circle" size={14} color={palette.danger} />
              <Text style={s.errorText}>{error}</Text>
            </View>
          ) : null}

          {/* Timer */}
          <View style={s.timerRow}>
            <Text style={s.timerText}>
              {timer > 0 ? `Resend code in ${timer}s` : "Didn't receive the code?"}
            </Text>
            {timer === 0 && (
              <TouchableOpacity onPress={handleResend}>
                <Text style={s.resendBtn}>Resend</Text>
              </TouchableOpacity>
            )}
          </View>

          {/* Verify Button */}
          <TouchableOpacity onPress={handleVerify} disabled={loading} activeOpacity={0.8}>
            <LinearGradient
              colors={otp.join('').length === 6 ? gradients.brand : [palette.surfaceHigh, palette.surfaceHigh]}
              start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
              style={s.verifyBtn}
            >
              <Text style={[s.verifyBtnText, otp.join('').length < 6 && { color: palette.textGhost }]}>
                {loading ? 'Verifying...' : 'Verify'}
              </Text>
            </LinearGradient>
          </TouchableOpacity>
        </Animated.View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  header: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  backBtn: {
    width: 36, height: 36, borderRadius: radius.md,
    backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center',
  },
  content: { flex: 1, alignItems: 'center', paddingHorizontal: spacing.xl, paddingTop: 40 },
  iconCircle: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.xl },
  title: { fontSize: 26, fontWeight: '800', color: palette.text, marginBottom: spacing.sm },
  subtitle: { fontSize: 14, color: palette.textDim, textAlign: 'center', lineHeight: 22 },
  email: { color: palette.primary, fontWeight: '600' },
  otpRow: {
    flexDirection: 'row', gap: 10, marginTop: 36, marginBottom: spacing.lg,
  },
  otpBox: {
    width: BOX_SIZE, height: BOX_SIZE + 4, borderRadius: radius.lg,
    backgroundColor: palette.surfaceRaised, borderWidth: 1.5, borderColor: palette.border,
    fontSize: 22, fontWeight: '800', color: palette.text, textAlign: 'center',
  },
  otpBoxFilled: { borderColor: palette.primary },
  otpBoxError: { borderColor: palette.danger },
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: spacing.md },
  errorText: { fontSize: 13, color: palette.danger, fontWeight: '500' },
  timerRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 30 },
  timerText: { fontSize: 13, color: palette.textDim },
  resendBtn: { fontSize: 13, fontWeight: '700', color: palette.primary },
  verifyBtn: {
    width: width - spacing.xl * 2, paddingVertical: 16,
    borderRadius: radius.lg, alignItems: 'center',
  },
  verifyBtnText: { fontSize: 16, fontWeight: '700', color: '#fff' },
});
