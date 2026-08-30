import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView,
  StyleSheet, Text, TextInput, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { showToast } from '@/components/Toast';
import { palette, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import { ScreenTitle } from '@/components/ScreenTitle';

/**
 * Creating the organisation a team works inside.
 *
 * This is the step that was missing entirely. Organisations, members, roles and
 * every agency view were already built, and nothing anywhere could create one —
 * so `User.orgId` was always null and all of it answered "Organization
 * required" to everybody who asked.
 */
export default function OrganizationCreateScreen() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [industry, setIndustry] = useState('');
  const [website, setWebsite] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ready = name.trim().length >= 2;

  const submit = async () => {
    if (!ready || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await api.createOrganization({
        name: name.trim(),
        // Sent only when filled in: an empty string is not an industry, and the
        // server validates a website's shape if one is given.
        ...(industry.trim() ? { industry: industry.trim() } : {}),
        ...(website.trim() ? { website: website.trim() } : {}),
      });
      showToast('success', 'Organisation created', 'You are its owner.');
      // Replaced, not pushed: going back to a form that would now be refused is
      // a dead end.
      router.replace('/agency-dashboard');
    } catch (err: any) {
      setError(err?.message ?? 'Could not create the organisation');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      <View style={s.header}>
        <Pressable onPress={() => router.back()} hitSlop={12} accessibilityRole="button" accessibilityLabel="Go back">
          <Ionicons name="chevron-back" size={24} color={palette.text} />
        </Pressable>
        <ScreenTitle style={s.headerTitle}>New organisation</ScreenTitle>
        <View style={{ width: 24 }} />
      </View>

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
          <Text style={s.lede}>
            An organisation is how a team shares campaigns, a creator roster and billing. You become
            its owner, and can invite people afterwards.
          </Text>

          <Text style={s.label}>Name</Text>
          <TextInput
            style={s.input}
            value={name}
            onChangeText={setName}
            placeholder="Bright Media"
            placeholderTextColor={palette.textMuted}
            autoCapitalize="words"
            editable={!submitting}
            accessibilityLabel="Organisation name"
          />

          <Text style={s.label}>Industry <Text style={s.optional}>optional</Text></Text>
          <TextInput
            style={s.input}
            value={industry}
            onChangeText={setIndustry}
            placeholder="Advertising"
            placeholderTextColor={palette.textMuted}
            editable={!submitting}
            accessibilityLabel="Industry"
          />

          <Text style={s.label}>Website <Text style={s.optional}>optional</Text></Text>
          <TextInput
            style={s.input}
            value={website}
            onChangeText={setWebsite}
            placeholder="https://brightmedia.in"
            placeholderTextColor={palette.textMuted}
            autoCapitalize="none"
            keyboardType="url"
            editable={!submitting}
            accessibilityLabel="Website"
          />

          {error ? (
            <Text style={s.error} accessibilityRole="alert" accessibilityLiveRegion="polite">
              {error}
            </Text>
          ) : null}

          <Pressable
            style={[s.submit, (!ready || submitting) && s.disabled]}
            onPress={submit}
            disabled={!ready || submitting}
            accessibilityRole="button"
            accessibilityState={{ disabled: !ready || submitting, busy: submitting }}
          >
            {submitting ? (
              <View style={s.row}>
                <ActivityIndicator size="small" color="#fff" />
                <Text style={s.submitText}>Creating…</Text>
              </View>
            ) : (
              <Text style={s.submitText}>Create organisation</Text>
            )}
          </Pressable>

          <Text style={s.footnote}>
            You can belong to one organisation at a time. Leaving one is up to you; nobody can move
            you into another.
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.bg },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: spacing.lg, paddingVertical: spacing.md,
  },
  headerTitle: { fontSize: 16, fontWeight: '600', color: palette.text },
  body: { padding: spacing.lg, paddingBottom: spacing.xxl },
  lede: { color: palette.textMuted, fontSize: 14, lineHeight: 20, marginBottom: spacing.xl },
  label: { color: palette.text, fontSize: 13, fontWeight: '600', marginBottom: spacing.sm },
  optional: { color: palette.textDim, fontWeight: '400' },
  input: {
    borderWidth: 1, borderColor: palette.border, borderRadius: radius.md,
    backgroundColor: palette.surfaceRaised, paddingHorizontal: spacing.md,
    paddingVertical: 13, fontSize: 15, color: palette.text, marginBottom: spacing.lg,
  },
  error: { color: palette.danger, fontSize: 13, marginBottom: spacing.md },
  submit: {
    backgroundColor: palette.primary, borderRadius: radius.md,
    paddingVertical: 15, alignItems: 'center', marginTop: spacing.sm,
  },
  disabled: { opacity: 0.5 },
  submitText: { color: palette.onPrimary, fontSize: 15, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  footnote: {
    color: palette.textDim, fontSize: 12, lineHeight: 18,
    textAlign: 'center', marginTop: spacing.lg,
  },
});
