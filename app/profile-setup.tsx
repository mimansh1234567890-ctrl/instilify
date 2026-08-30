import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  ActivityIndicator,
  Animated,
  Image,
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
import { useAuth } from '@/lib/auth';
import { confirm } from '@/lib/confirm';
import { api } from '@/lib/api';
import { showToast } from '@/components/Toast';
import { setBiometricEnabled, isBiometricAvailable, getBiometricType } from '@/lib/biometric';
import { SYMBOL, parseMoney, toMinor } from '../lib/money';
import { ScreenTitle } from '@/components/ScreenTitle';

const NICHES = [
  { label: 'Lifestyle', icon: 'sparkles-outline' as const },
  { label: 'Tech', icon: 'laptop-outline' as const },
  { label: 'Fashion', icon: 'shirt-outline' as const },
  { label: 'Fitness', icon: 'barbell-outline' as const },
  { label: 'Food', icon: 'restaurant-outline' as const },
  { label: 'Travel', icon: 'airplane-outline' as const },
  { label: 'Gaming', icon: 'game-controller-outline' as const },
  { label: 'Beauty', icon: 'color-wand-outline' as const },
  { label: 'Music', icon: 'musical-notes-outline' as const },
  { label: 'Film', icon: 'film-outline' as const },
  { label: 'Education', icon: 'book-outline' as const },
  { label: 'Comedy', icon: 'happy-outline' as const },
];

const CATEGORIES = [
  { label: 'Video', icon: 'videocam-outline' as const },
  { label: 'Photo', icon: 'camera-outline' as const },
  { label: 'Blog', icon: 'create-outline' as const },
  { label: 'Podcast', icon: 'mic-outline' as const },
  { label: 'Streaming', icon: 'radio-outline' as const },
  { label: 'Music', icon: 'musical-notes-outline' as const },
];

/**
 * Labels paired with the value the server stores.
 *
 * The list sent `label.toLowerCase()` — `instagram`, `twitter/x` — against a
 * `@IsIn(ContentPlatform)` that wants `INSTAGRAM`, `TWITTER`. Every creator
 * signup failed validation at the last step. Twitch was offered and is not in
 * the enum at all, so it could never have been saved; Facebook is, and is.
 */
const PLATFORMS = [
  { label: 'Instagram', value: 'INSTAGRAM', icon: 'logo-instagram' as const },
  { label: 'TikTok', value: 'TIKTOK', icon: 'logo-tiktok' as const },
  { label: 'YouTube', value: 'YOUTUBE', icon: 'logo-youtube' as const },
  { label: 'Twitter/X', value: 'TWITTER', icon: 'logo-twitter' as const },
  { label: 'LinkedIn', value: 'LINKEDIN', icon: 'logo-linkedin' as const },
  { label: 'Facebook', value: 'FACEBOOK', icon: 'logo-facebook' as const },
];

const INDUSTRIES = [
  { label: 'Sportswear', icon: 'football-outline' as const },
  { label: 'Fashion', icon: 'shirt-outline' as const },
  { label: 'Tech', icon: 'phone-portrait-outline' as const },
  { label: 'Beauty', icon: 'color-wand-outline' as const },
  { label: 'Food & Beverage', icon: 'fast-food-outline' as const },
  { label: 'Health', icon: 'medkit-outline' as const },
  { label: 'Finance', icon: 'cash-outline' as const },
  { label: 'Entertainment', icon: 'ticket-outline' as const },
  { label: 'Education', icon: 'school-outline' as const },
  { label: 'Travel', icon: 'map-outline' as const },
  { label: 'Automotive', icon: 'car-outline' as const },
  { label: 'Real Estate', icon: 'home-outline' as const },
];

export default function ProfileSetupScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user, completeProfileSetup } = useAuth();
  const isCreator = user?.role === 'CREATOR';

  const [step, setStep] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [avatar, setAvatar] = useState<string | null>(null);

  // Creator fields
  const [handle, setHandle] = useState(user?.handle || '');
  const [bio, setBio] = useState('');
  const [niche, setNiche] = useState('');
  const [category, setCategory] = useState('');
  const [selectedPlatforms, setSelectedPlatforms] = useState<string[]>([]);
  const [rate, setRate] = useState('');

  // Brand fields
  const [companyName, setCompanyName] = useState('');
  /**
   * Required before a brand can fund anything.
   *
   * The payment provider will not create an order without a customer phone, so
   * the server refuses funding without one — and nothing in the app ever asked
   * for it. A brand would complete onboarding, set up a campaign, and hit a
   * wall at the only step that matters.
   */
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [industry, setIndustry] = useState('');
  const [website, setWebsite] = useState('');

  const totalSteps = isCreator ? 4 : 3; // Added avatar step
  const progress = (step + 1) / totalSteps;

  // ── Animations ──
  const stepAnim = useRef(new Animated.Value(0)).current;
  const cardScale = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    // Bounce card on step change
    Animated.sequence([
      Animated.timing(cardScale, { toValue: 0.97, duration: 100, useNativeDriver: true }),
      Animated.spring(cardScale, { toValue: 1, tension: 100, friction: 10, useNativeDriver: true }),
    ]).start();
  }, [step]);

  const togglePlatform = (p: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setSelectedPlatforms(prev =>
      prev.includes(p) ? prev.filter(x => x !== p) : [...prev, p]
    );
  };

  const pickAvatar = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
    });
    if (!result.canceled) {
      setAvatar(result.assets[0].uri);
      showToast('success', 'Looking great!', 'Avatar selected');
    }
  };

  const canProceed = () => {
    if (isCreator) {
      if (step === 0) return true; // avatar is optional
      if (step === 1) return handle.trim().length >= 2;
      if (step === 2) return niche !== '' && category !== '';
      if (step === 3) return selectedPlatforms.length > 0;
    } else {
      if (step === 0) return true; // avatar optional
      if (step === 1) {
        // Ten digits, ignoring spaces, dashes and a +91. Loose on purpose:
        // rejecting a real number is worse than letting the provider reject a
        // fake one.
        const digits = phone.replace(/\D/g, '');
        return companyName.trim().length >= 2 && industry !== '' && digits.length >= 10;
      }
      if (step === 2) return true; // website optional
    }
    return true;
  };

  const handleNext = async () => {
    if (!canProceed()) {
      setError('Please fill in the required fields.');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      return;
    }
    setError(null);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

    if (step < totalSteps - 1) {
      setStep(step + 1);
      return;
    }

    // Final step — submit
    setLoading(true);
    try {
      /**
       * Upload the picture before saving the profile.
       *
       * The image sat in local state and was never sent, so "Tap to upload"
       * uploaded nothing — the avatar appeared for the rest of the session and
       * was gone on next launch. Failing to upload should not lose the rest of
       * the profile, so a failure here is reported and the save continues
       * without a picture.
       */
      let avatarUrl: string | undefined;
      if (avatar) {
        try {
          const uploaded = await api.uploadFile(avatar, 'image/jpeg');
          avatarUrl = uploaded.url;
        } catch {
          showToast('info', 'Picture not uploaded', 'You can add one later from your profile.');
        }
      }

      await api.updateMe({
        handle: handle.trim(),
        bio: bio.trim(),
        ...(avatarUrl && { avatarUrl }),
        ...(!isCreator && phone.trim() && { phone: phone.trim() }),
      });

      if (!isCreator) {
        // BrandProfile had nothing writing to it, so the company name and
        // industry collected two screens ago were dropped on the floor.
        await api.updateBrandProfile({
          companyName: companyName.trim(),
          industry,
          website: website.trim(),
        });
      }

      if (isCreator) {
        await api.updateCreatorProfile({
          niche,
          category,
          platforms: selectedPlatforms,
          // Through toMinor, not a hand-rolled * 100: one boundary, one
          // place to be wrong.
          ratePerPost: rate ? toMinor(parseMoney(rate)) : 0,
        });
      }

      /**
       * Ask before turning biometrics on.
       *
       * This enabled Face ID silently at the end of onboarding and told the
       * user afterwards. Whatever the intent, a security setting that switches
       * itself on is one the user did not choose — and the toast saying
       * "enabled!" made it look like something they had agreed to.
       */
      if (await isBiometricAvailable()) {
        const type = await getBiometricType();
        const label = type === 'face' ? 'Face ID' : 'Touch ID';
        /* Alert.alert resolves nothing on web, so this promise never
           settled there and profile setup stopped at the last step. */
        if (await confirm({
          title: `Use ${label} to sign in?`,
          message: 'You can change this any time in Settings.',
          confirmLabel: `Use ${label}`,
          cancelLabel: 'Not now',
        })) {
          await setBiometricEnabled(true);
        }
      }

      await completeProfileSetup();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showToast('success', 'Profile complete', 'Welcome to Instilify');
      router.replace('/(tabs)');
    } catch (err: any) {
      setError(err.message || 'Something went wrong. Please try again.');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setLoading(false);
    }
  };

  const handleBack = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setStep(step - 1);
  };

  // ── Step Renderers ──

  const renderAvatarStep = () => (
    <>
      <Text style={s.stepTitle}>Add a profile photo</Text>
      <Text style={s.stepDesc}>Help people recognize you {isCreator ? '— brands love seeing your face!' : '— show your brand identity!'}</Text>

      <PressableScale onPress={pickAvatar} style={s.avatarPicker} accessibilityLabel="Choose a profile photo">
        {avatar ? (
          <Image source={{ uri: avatar }} style={s.avatarImage} />
        ) : (
          <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.avatarPlaceholder}>
            <Ionicons name="camera-outline" size={32} color={palette.onPrimary} />
          </LinearGradient>
        )}
        <View style={s.avatarBadge}>
          <Ionicons name={avatar ? 'pencil' : 'add'} size={14} color="#fff" />
        </View>
      </PressableScale>

      <Text style={s.avatarHint}>Tap to upload</Text>

      {!avatar && (
        <PressableScale onPress={() => { setStep(step + 1); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); }} style={s.skipBtn}>
          <Text style={s.skipText}>Skip for now</Text>
          <Ionicons name="arrow-forward" size={14} color={palette.textGhost} />
        </PressableScale>
      )}
    </>
  );

  const renderCreatorStep = () => {
    const creatorStep = step - 1; // offset by avatar step
    switch (creatorStep) {
      case 0:
        return (
          <>
            <Text style={s.stepTitle}>Set up your handle</Text>
            <Text style={s.stepDesc}>This is how brands will find and tag you</Text>

            <Text style={s.label}>Username</Text>
            <View style={[s.inputWrap, handle.length >= 2 && s.inputValid]}>
              <Text style={s.atSign}>@</Text>
              <TextInput
                value={handle}
                onChangeText={v => { setHandle(v.toLowerCase().replace(/[^a-z0-9_]/g, '')); setError(null); }}
                placeholder="yourhandle"
                placeholderTextColor={palette.textGhost}
                autoCapitalize="none"
                autoCorrect={false}
                style={s.input}
              />
              {handle.length >= 2 && <Ionicons name="checkmark-circle" size={18} color={palette.mint} />}
            </View>

            <Text style={s.label}>Bio</Text>
            <View style={[s.inputWrap, { minHeight: 90, alignItems: 'flex-start', paddingTop: spacing.md }]}>
              <TextInput
                value={bio}
                onChangeText={v => { setBio(v); setError(null); }}
                placeholder="Tell brands about yourself..."
                placeholderTextColor={palette.textGhost}
                multiline
                maxLength={160}
                style={[s.input, { paddingVertical: 0 }]}
              />
            </View>
            <View style={s.charCountRow}>
              <View style={[s.charBar, { width: `${(bio.length / 160) * 100}%` } as any]} />
              <Text style={s.charCount}>{bio.length}/160</Text>
            </View>
          </>
        );

      case 1:
        return (
          <>
            <Text style={s.stepTitle}>What's your niche?</Text>
            <Text style={s.stepDesc}>Select your primary content area</Text>

            <Text style={s.label}>Niche</Text>
            <View style={s.chipGrid}>
              {NICHES.map(n => (
                <PressableScale
                  key={n.label}
                  onPress={() => { setNiche(n.label); setError(null); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); }}
                  style={[s.chip, niche === n.label && s.chipActive]}>
                  <Ionicons name={n.icon} size={15}
                    color={niche === n.label ? palette.primarySoft : palette.textFaint} />
                  <Text style={[s.chipText, niche === n.label && s.chipTextActive]}>{n.label}</Text>
                </PressableScale>
              ))}
            </View>

            <Text style={[s.label, { marginTop: spacing.xl }]}>Content Type</Text>
            <View style={s.chipGrid}>
              {CATEGORIES.map(c => (
                <PressableScale
                  key={c.label}
                  onPress={() => { setCategory(c.label); setError(null); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); }}
                  style={[s.chip, category === c.label && s.chipActive]}>
                  <Ionicons name={c.icon} size={15}
                    color={category === c.label ? palette.primarySoft : palette.textFaint} />
                  <Text style={[s.chipText, category === c.label && s.chipTextActive]}>{c.label}</Text>
                </PressableScale>
              ))}
            </View>
          </>
        );

      case 2:
        return (
          <>
            <Text style={s.stepTitle}>Where are you active?</Text>
            <Text style={s.stepDesc}>Select your platforms (at least one)</Text>

            <View style={s.platformGrid}>
              {PLATFORMS.map(p => {
                // State holds the enum value, not the label, so what is
                // selected is exactly what gets sent.
                const active = selectedPlatforms.includes(p.value);
                return (
                  <PressableScale
                    key={p.value}
                    onPress={() => togglePlatform(p.value)}
                    style={[s.platformCard, active && s.platformActive]} accessibilityLabel="Select this platform">
                    <Ionicons name={p.icon} size={24} color={active ? palette.primary : palette.textGhost} />
                    <Text style={[s.platformLabel, active && s.platformLabelActive]}>{p.label}</Text>
                    {active && (
                      <View style={s.platformCheck}>
                        <Ionicons name="checkmark" size={12} color="#fff" />
                      </View>
                    )}
                  </PressableScale>
                );
              })}
            </View>

            <Text style={[s.label, { marginTop: spacing.xl }]}>Rate per post (optional)</Text>
            <View style={s.inputWrap}>
              <Text style={s.atSign}>{SYMBOL}</Text>
              <TextInput
                value={rate}
                onChangeText={setRate}
                placeholder="0.00"
                placeholderTextColor={palette.textGhost}
                keyboardType="decimal-pad"
                style={s.input}
              />
              <Text style={s.rateSuffix}>per post</Text>
            </View>
          </>
        );
    }
  };

  const renderBrandStep = () => {
    const brandStep = step - 1;
    switch (brandStep) {
      case 0:
        return (
          <>
            <Text style={s.stepTitle}>Tell us about your brand</Text>
            <Text style={s.stepDesc}>Creators will see this when you reach out</Text>

            <Text style={s.label}>Company Name</Text>
            <View style={[s.inputWrap, companyName.trim().length >= 2 && s.inputValid]}>
              <Ionicons name="business-outline" size={18} color={palette.textGhost} style={{ marginRight: 10 }} />
              <TextInput
                value={companyName}
                onChangeText={v => { setCompanyName(v); setError(null); }}
                placeholder="Your company name"
                placeholderTextColor={palette.textGhost}
                style={s.input}
              />
              {companyName.trim().length >= 2 && <Ionicons name="checkmark-circle" size={18} color={palette.mint} />}
            </View>

            <Text style={s.label}>Industry</Text>
            <View style={s.chipGrid}>
              {INDUSTRIES.map(i => (
                <PressableScale
                  key={i.label}
                  onPress={() => { setIndustry(i.label); setError(null); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); }}
                  style={[s.chip, industry === i.label && s.chipActive]}>
                  <Ionicons name={i.icon} size={15}
                    color={industry === i.label ? palette.primarySoft : palette.textFaint} />
                  <Text style={[s.chipText, industry === i.label && s.chipTextActive]}>{i.label}</Text>
                </PressableScale>
              ))}
            </View>
          </>
        );

      case 1:
        return (
          <>
            <Text style={s.stepTitle}>Almost there!</Text>
            <Text style={s.stepDesc}>Optional details to strengthen your profile</Text>

            <Text style={s.label}>Website (optional)</Text>
            <View style={s.inputWrap}>
              <Ionicons name="globe-outline" size={18} color={palette.textGhost} style={{ marginRight: 10 }} />
              <TextInput
                value={website}
                onChangeText={setWebsite}
                placeholder="https://yourcompany.com"
                placeholderTextColor={palette.textGhost}
                keyboardType="url"
                autoCapitalize="none"
                style={s.input}
              />
            </View>

            <Text style={s.label}>Bio</Text>
            <View style={[s.inputWrap, { minHeight: 90, alignItems: 'flex-start', paddingTop: spacing.md }]}>
              <TextInput
                value={bio}
                onChangeText={setBio}
                placeholder="Tell creators about your brand..."
                placeholderTextColor={palette.textGhost}
                multiline
                maxLength={160}
                style={[s.input, { paddingVertical: 0 }]}
              />
            </View>
            <View style={s.charCountRow}>
              <View style={[s.charBar, { width: `${(bio.length / 160) * 100}%` } as any]} />
              <Text style={s.charCount}>{bio.length}/160</Text>
            </View>
          </>
        );
    }
  };

  return (
    <View style={s.container}>
      <ScreenTitle hidden>Set up your profile</ScreenTitle>
      <View style={[s.orb, { top: -100, right: -80, backgroundColor: alpha(palette.primary, 0.06) }]} />

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView
          contentContainerStyle={[s.scroll, { paddingTop: insets.top + 20, paddingBottom: insets.bottom + 30 }]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>

          {/* Progress Bar */}
          <View style={s.progressWrap}>
            <View style={s.progressTrack}>
              <LinearGradient
                colors={gradients.brand}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={[s.progressFill, { width: `${progress * 100}%` as any }]}
              />
            </View>
            <Text style={s.progressText}>Step {step + 1} of {totalSteps}</Text>
          </View>

          {/* Header */}
          <View style={s.header}>
            <Ionicons name={isCreator ? 'color-palette-outline' : 'business-outline'}
              size={34} color={palette.brand} style={s.welcomeEmoji} />
            <View>
              <Text style={s.welcomeName}>Hey {user?.name?.split(' ')[0]}!</Text>
              <Text style={s.welcomeSub}>Let's make your profile stand out</Text>
            </View>
          </View>

          {/* Step Content */}
          <Animated.View style={[s.card, { transform: [{ scale: cardScale }] }]}>
            {step === 0 && renderAvatarStep()}
            {step > 0 && (isCreator ? renderCreatorStep() : renderBrandStep())}

            {!!error && (
              <View style={s.errorRow}>
                <Ionicons name="alert-circle-outline" size={15} color={palette.danger} />
                <Text style={s.errorText}>{error}</Text>
              </View>
            )}
          </Animated.View>

          {/* Navigation Buttons */}
          <View style={s.btnRow}>
            {step > 0 && (
              <PressableScale onPress={handleBack} style={s.backBtn}>
                <Ionicons name="arrow-back" size={20} color={palette.textFaint} />
                <Text style={s.backText}>Back</Text>
              </PressableScale>
            )}

            <PressableScale
              onPress={handleNext}
              disabled={loading || !canProceed()}
              style={{ flex: 1, marginLeft: step > 0 ? 12 : 0 }}>
              <LinearGradient
                colors={canProceed() ? gradients.brand : [palette.fill, palette.fill]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={[s.nextBtn, loading && { opacity: 0.7 }]}>
                {loading ? (
                  <ActivityIndicator color={palette.onPrimary} />
                ) : (
                  <>
                    <Text style={[s.nextText, !canProceed() && { color: palette.textGhost }]}>
                      {step === totalSteps - 1 ? 'Complete Setup' : 'Continue'}
                    </Text>
                    <Ionicons name="arrow-forward" size={18} color={canProceed() ? '#fff' : palette.textGhost} />
                  </>
                )}
              </LinearGradient>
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
  scroll: { flexGrow: 1, paddingHorizontal: spacing.xxl },

  progressWrap: { marginBottom: spacing.xxl },
  progressTrack: { height: 5, backgroundColor: palette.fill, borderRadius: 3, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: 3 },
  progressText: { color: palette.textGhost, fontSize: 12, fontWeight: '600', marginTop: spacing.sm, textAlign: 'right' },

  header: { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: spacing.xxl },
  welcomeEmoji: { marginRight: spacing.xs },
  welcomeName: { color: palette.text, fontSize: 26, fontWeight: '800', letterSpacing: -0.5 },
  welcomeSub: { color: palette.textFaint, fontSize: 13, marginTop: 2 },

  card: {
    backgroundColor: palette.surface,
    borderRadius: radius.xxl,
    padding: spacing.xxl,
    borderWidth: 1,
    borderColor: palette.border,
  },

  stepTitle: { color: palette.text, fontSize: 22, fontWeight: '800', letterSpacing: -0.3, marginBottom: 6 },
  stepDesc: { color: palette.textFaint, fontSize: 14, lineHeight: 20, marginBottom: spacing.xxl },

  label: { color: palette.textFaint, fontSize: 13, fontWeight: '600', marginBottom: spacing.sm, textTransform: 'uppercase', letterSpacing: 0.5 },

  inputWrap: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: palette.fill,
    borderRadius: radius.lg, paddingHorizontal: 14, marginBottom: 14,
    borderWidth: 1.5, borderColor: palette.border,
  },
  inputValid: { borderColor: alpha(palette.mint, 0.4) },
  atSign: { color: palette.textGhost, fontSize: 16, fontWeight: '600', marginRight: spacing.xs },
  input: { flex: 1, color: palette.text, fontSize: 15, paddingVertical: 14 },
  rateSuffix: { color: palette.textGhost, fontSize: 12, fontWeight: '600' },

  charCountRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: -8, marginBottom: spacing.lg },
  charBar: { height: 2, borderRadius: 1, backgroundColor: palette.primary },
  charCount: { color: palette.textGhost, fontSize: 11, fontWeight: '600' },

  avatarPicker: { alignItems: 'center', marginBottom: spacing.lg, marginTop: spacing.sm },
  avatarPlaceholder: { width: 120, height: 120, borderRadius: 40, alignItems: 'center', justifyContent: 'center' },
  avatarImage: { width: 120, height: 120, borderRadius: 40 },
  avatarBadge: {
    position: 'absolute', bottom: 0, right: '35%',
    width: 32, height: 32, borderRadius: 16,
    backgroundColor: palette.primary, alignItems: 'center', justifyContent: 'center',
    borderWidth: 3, borderColor: palette.surface,
  },
  avatarHint: { color: palette.textGhost, fontSize: 13, fontWeight: '500', textAlign: 'center', marginBottom: spacing.md },
  skipBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: spacing.md },
  skipText: { color: palette.textGhost, fontSize: 14, fontWeight: '600' },

  chipGrid: { minHeight: 44, justifyContent: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: { minHeight: 44, justifyContent: 'center',
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: 14, paddingVertical: 10, borderRadius: radius.xl,
    backgroundColor: palette.fill, borderWidth: 1.5, borderColor: palette.border,
  },
  chipActive: { minHeight: 44, justifyContent: 'center', backgroundColor: alpha(palette.primary, 0.12), borderColor: alpha(palette.primary, 0.3) },
  chipText: { minHeight: 44, justifyContent: 'center', color: palette.textFaint, fontSize: 13, fontWeight: '600' },
  chipTextActive: { minHeight: 44, justifyContent: 'center', color: palette.primarySoft },

  platformGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  platformCard: {
    width: '30.5%', alignItems: 'center', paddingVertical: spacing.lg,
    borderRadius: radius.lg, backgroundColor: palette.fill,
    borderWidth: 1.5, borderColor: palette.border,
  },
  platformActive: { backgroundColor: alpha(palette.primary, 0.08), borderColor: alpha(palette.primary, 0.25) },
  platformLabel: { color: palette.textGhost, fontSize: 11, fontWeight: '600', marginTop: 6 },
  platformLabelActive: { color: palette.primary },
  platformCheck: {
    position: 'absolute', top: 6, right: 6,
    width: 20, height: 20, borderRadius: 10,
    backgroundColor: palette.primary, alignItems: 'center', justifyContent: 'center',
  },

  errorRow: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: alpha(palette.danger, 0.08), borderRadius: radius.md,
    paddingHorizontal: spacing.md, paddingVertical: 10, marginTop: spacing.lg,
  },
  errorText: { color: palette.danger, fontSize: 12.5, flex: 1, lineHeight: 17 },

  btnRow: { flexDirection: 'row', alignItems: 'center', marginTop: spacing.xxl },
  backBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: spacing.lg, paddingHorizontal: spacing.md },
  backText: { color: palette.textFaint, fontSize: 15, fontWeight: '600' },
  nextBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm,
    borderRadius: radius.lg, paddingVertical: spacing.lg, minHeight: 54,
  },
  nextText: { color: palette.onPrimary, fontSize: 16, fontWeight: '700' },
});
