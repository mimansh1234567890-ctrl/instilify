import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PressableScale } from '@/components/motion';
import { initials } from '@/constants/mockData';
import { alpha, gradients, palette , radius, spacing} from '@/constants/theme';
import { useAuth, type Role, type SelectableRole } from '@/lib/auth';
import { showToast } from '@/components/Toast';
import { ScreenTitle } from '@/components/ScreenTitle';

const BIO_LIMIT = 140;

/** Role values are the server's enum (`CREATOR` / `BRAND`); the label is what
 *  the user reads. Keeping both in one table means no case-mapping at the
 *  call site — that mismatch is what broke this screen's types. */
/**
 * Every role an account can hold, not only the two a person picks.
 *
 * This listed CREATOR and BRAND, and the row below renders whichever entry
 * matches. An agency or a staff account matched nothing, so "Account type"
 * appeared with an empty box under it — the screen quietly had no answer for
 * accounts it does not let you change anyway.
 */
const ROLES: { value: Role; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { value: 'CREATOR', label: 'Creator', icon: 'color-palette-outline' as const },
  { value: 'BRAND', label: 'Brand', icon: 'business-outline' as const },
  { value: 'AGENCY', label: 'Agency', icon: 'people-outline' as const },
  { value: 'ADMIN', label: 'Staff', icon: 'shield-outline' as const },
  { value: 'SUPER_ADMIN', label: 'Staff', icon: 'shield-outline' as const },
];

export default function EditProfileScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user, updateUser } = useAuth();

  const [name, setName] = useState(user?.name ?? '');
  const [handle, setHandle] = useState(user?.handle ?? '');
  const [bio, setBio] = useState(user?.bio ?? '');
  /* Read-only: the server decides this, and it is not a profile field.

     Typed as the full Role rather than the selectable pair. An agency or a
     staff account has a role the two-way picker below cannot represent, and
     defaulting them to CREATOR would have shown them the wrong one of the two
     as if they had chosen it. */
  const role: Role = user?.role ?? 'CREATOR';
  /**
   * A brand cannot fund an escrow without one.
   *
   * Onboarding collects it, so anyone who signed up before that — or skipped
   * setup — had no way to add one and would hit a wall at the only step that
   * matters. This is that way.
   */
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    const cleanName = name.trim();
    if (cleanName.length < 2) {
      setError('Please enter your full name.');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      return;
    }

    const cleanHandle = '@' + handle.replace(/^@+/, '').toLowerCase().replace(/[^a-z0-9_.]/g, '');
    if (cleanHandle.length < 3) {
      setError('Handle needs at least 2 characters.');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      return;
    }

    if (role === 'BRAND' && phone.replace(/\D/g, '').length < 10) {
      setError('Brands need a phone number — funding an escrow requires one.');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      return;
    }

    setError(null);
    setSaving(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      /**
       * Role is deliberately not sent.
       *
       * `UpdateProfileDto` does not accept it and the pipe forbids unknown
       * properties, so including it made every save 400 — a regression from
       * routing this through the API at all. Worth keeping out for a better
       * reason than that: role decides what a person may do, so flipping it
       * from a profile form is a privilege change, not an edit.
       */
      await updateUser({
        name: cleanName,
        handle: cleanHandle,
        bio: bio.trim(),
        ...(phone.trim() && { phone: phone.trim() }),
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showToast('success', 'Profile updated!', 'Your changes have been saved');
      router.back();
    } catch {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setError('Could not save your profile. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView style={s.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={[s.header, { paddingTop: insets.top + 10 }]}>
        <PressableScale
          onPress={() => router.back()}
          style={s.iconBtn}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Close">
          <Ionicons name="close" size={22} color={palette.text} />
        </PressableScale>
        <ScreenTitle style={s.headerTitle}>Edit Profile</ScreenTitle>
        <View style={s.iconBtn} />
      </View>

      <ScrollView
        contentContainerStyle={{ padding: spacing.xl, paddingBottom: insets.bottom + 30 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}>
        <View style={s.avatarSection}>
          <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.avatarGrad}>
            <View style={s.avatarInner}>
              <Text style={s.avatarText}>{initials(name || 'IN')}</Text>
            </View>
          </LinearGradient>
          <Text style={s.avatarHint}>Photo uploads arrive with the media release</Text>
        </View>

        <Text style={s.label}>Display name</Text>
        <View style={s.inputWrap}>
          <TextInput
            value={name}
            onChangeText={(v) => {
              setName(v);
              if (error) setError(null);
            }}
            placeholder="Your name"
            placeholderTextColor={palette.textGhost}
            editable={!saving}
            style={s.input}
          />
        </View>

        <Text style={s.label}>Handle</Text>
        <View style={s.inputWrap}>
          <TextInput
            value={handle}
            onChangeText={(v) => {
              setHandle(v);
              if (error) setError(null);
            }}
            placeholder="@yourhandle"
            placeholderTextColor={palette.textGhost}
            autoCapitalize="none"
            autoCorrect={false}
            editable={!saving}
            style={s.input}
          />
        </View>

        <View style={s.bioLabelRow}>
          <Text style={[s.label, { marginBottom: 0 }]}>Bio</Text>
          <Text style={[s.counter, bio.length > BIO_LIMIT && { color: palette.danger }]}>
            {bio.length}/{BIO_LIMIT}
          </Text>
        </View>
        <View style={s.inputWrap}>
          <TextInput
            value={bio}
            onChangeText={(v) => setBio(v.slice(0, BIO_LIMIT))}
            placeholder="Tell brands what you're about"
            placeholderTextColor={palette.textGhost}
            multiline
            editable={!saving}
            style={[s.input, { minHeight: 88, textAlignVertical: 'top' }]}
          />
        </View>

        <Text style={s.label}>Phone{role === 'BRAND' ? '' : ' (optional)'}</Text>
        <View style={s.inputWrap}>
          <TextInput
            value={phone}
            onChangeText={setPhone}
            placeholder="10-digit mobile number"
            placeholderTextColor={palette.textGhost}
            keyboardType="phone-pad"
            editable={!saving}
            style={s.input}
            accessibilityLabel="Phone number"
          />
        </View>
        <Text style={s.hint}>
          {role === 'BRAND'
            ? 'Required to fund an escrow — the payment provider will not create an order without it.'
            : 'Used for payout verification.'}
        </Text>

        {/* Shown, not editable.
            This used to be a working-looking selector that only changed local
            state — so a creator could tap "Brand", see brand screens, and be
            refused by every brand endpoint. Changing role changes what you are
            allowed to do; it is not a profile field. */}
        <Text style={s.label}>Account type</Text>
        <View style={s.roleRow}>
          {ROLES.filter((r) => r.value === role).map((r) => (
            <View key={r.value} style={[s.roleBtn, s.roleBtnActive]}>
              <Ionicons name={r.icon} size={18} color={palette.brand} />
              <Text style={[s.roleText, s.roleTextActive]}>{r.label}</Text>
            </View>
          ))}
        </View>
        <Text style={s.hint}>
          Changing your account type affects what you can do on Instilify, so it is not something
          this screen can switch. Contact support if you need it changed.
        </Text>

        {!!error && (
          <View style={s.errorRow}>
            <Ionicons name="alert-circle-outline" size={15} color={palette.danger} />
            <Text style={s.errorText}>{error}</Text>
          </View>
        )}

        <PressableScale onPress={save} disabled={saving} style={{ marginTop: spacing.xxl }} accessibilityLabel="Save your profile">
          <LinearGradient
            colors={gradients.primary}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={[s.saveBtn, saving && { opacity: 0.7 }]}>
            {saving ? (
              <ActivityIndicator color={palette.onPrimary} />
            ) : (
              <>
                <Ionicons name="checkmark" size={19} color={palette.onPrimary} />
                <Text style={s.saveText}>Save Changes</Text>
              </>
            )}
          </LinearGradient>
        </PressableScale>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: palette.border,
  },
  iconBtn: { width: 44, height: 44, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1, textAlign: 'center', color: palette.text, fontSize: 17, fontWeight: '800', letterSpacing: -0.3 },

  avatarSection: { alignItems: 'center', marginBottom: 28, gap: 10 },
  avatarGrad: { width: 88, height: 88, borderRadius: 30, padding: 3 },
  avatarInner: { flex: 1, borderRadius: 27, backgroundColor: palette.bg, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: palette.text, fontSize: 28, fontWeight: '800' },
  avatarHint: { color: palette.textGhost, fontSize: 12 },

  hint: { color: palette.textGhost, fontSize: 12, lineHeight: 18, marginTop: -4, marginBottom: spacing.xs },
  label: { color: palette.textFaint, fontSize: 12.5, fontWeight: '700', marginBottom: spacing.sm, letterSpacing: 0.2 },
  inputWrap: {
    backgroundColor: palette.fill,
    borderRadius: radius.lg,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: palette.border,
    marginBottom: 18,
  },
  input: { color: palette.text, fontSize: 15, paddingVertical: 14 },

  bioLabelRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.sm },
  counter: { color: palette.textGhost, fontSize: 11.5, fontWeight: '600' },

  roleRow: { flexDirection: 'row', gap: 10 },
  roleBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingVertical: 14,
    borderRadius: radius.lg,
    backgroundColor: palette.fill,
    borderWidth: 1,
    borderColor: palette.border,
  },
  roleBtnActive: { backgroundColor: alpha(palette.primary, 0.12), borderColor: alpha(palette.primary, 0.25) },
  roleText: { color: palette.textFaint, fontSize: 14, fontWeight: '600' },
  roleTextActive: { color: palette.primarySoft },

  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: alpha(palette.danger, 0.08),
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    marginTop: 18,
  },
  errorText: { color: palette.danger, fontSize: 12.5, flex: 1, lineHeight: 17 },

  saveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    borderRadius: radius.lg,
    paddingVertical: spacing.lg,
    minHeight: 54,
  },
  saveText: { color: palette.onPrimary, fontSize: 16, fontWeight: '700' },
});
