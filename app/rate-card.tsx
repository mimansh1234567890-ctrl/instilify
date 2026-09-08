import React, { useState } from 'react';
import {
  View, Text, ScrollView, StyleSheet, Dimensions, TextInput,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { Rule, Sheet } from '@/components/Sheet';
import { PressableScale } from '@/components/motion';
import { alpha, figure, gradients, identity, onPaper, palette, radius, spacing } from '@/constants/theme';
import { shareText } from '@/lib/actions';
import { api } from '@/lib/api';
import { fromMinor, money } from '@/lib/money';
import Toast from 'react-native-toast-message';
import { useFocusEffect } from 'expo-router';
import { showToast } from '@/components/Toast';
import { ScreenTitle } from '@/components/ScreenTitle';

const { width } = Dimensions.get('window');

/**
 * One priced format, as `/profile/rate-card` sends it.
 *
 * The old shape was per-platform — Instagram/YouTube/TikTok, each with an icon
 * colour, a delivery time and a "Most Booked" flag. None of that exists:
 * CreatorProfile prices four *formats* and nothing records delivery times or
 * booking counts, so those fields could only ever have been decoration.
 */
type RateItem = {
  kind: 'post' | 'reel' | 'story' | 'video';
  label: string;
  /** Paise, as a string — BigInt does not survive JSON. */
  amountMinor: string;
  currency: 'INR';
};



function RateCardScreenContent() {
  const router = useRouter();
  const [view, setView] = useState<'individual' | 'packages'>('individual');
  const [rates, setRates] = useState<RateItem[]>([]);
  const [packages, setPackages] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useFocusEffect(
    React.useCallback(() => {
      const load = async () => {
        try {
          setLoading(true);
          const res = await api.getRateCard();
          setRates(res.rates || []);
          setPackages(res.packages || []);
        } catch (e: any) {
          Toast.show({ type: 'error', text1: 'Failed to load rate card', text2: e.message });
        } finally {
          setLoading(false);
        }
      };
      load();
    }, [])
  );

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn} accessibilityLabel="Go back">
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </PressableScale>
        <ScreenTitle style={s.headerTitle}>Rate Card</ScreenTitle>
        {/* Only when there is a rate card to share. It shared the string
            "Check this out on Instilify" — no rates, no link, no name — from a
            screen that is empty for everyone, so whoever received it got a
            sentence about nothing. */}
        {rates.length > 0 ? (
          <PressableScale onPress={() => shareText('Check this out on Instilify')} style={s.backBtn} accessibilityLabel="Share your rate card">
            <Ionicons name="share-outline" size={18} color={palette.text} />
          </PressableScale>
        ) : (
          <View style={s.backBtn} />
        )}
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Toggle */}
        <View style={s.toggleRow}>
          <PressableScale onPress={() => setView('individual')} style={[s.toggleBtn, view === 'individual' && s.toggleBtnActive]}>
            <Text style={[s.toggleText, view === 'individual' && s.toggleTextActive]}>Individual</Text>
          </PressableScale>
          <PressableScale onPress={() => setView('packages')} style={[s.toggleBtn, view === 'packages' && s.toggleBtnActive]}>
            <Text style={[s.toggleText, view === 'packages' && s.toggleTextActive]}>Packages</Text>
          </PressableScale>
        </View>

        {view === 'individual' ? (
          <>
            {/*
              A rate card is ONE card — the name says so.

              Each priced format was its own bordered box, which turns a
              creator's price list into a stack of unrelated offers. It is a
              single document handed to a brand, and a brand reads it by running
              down the right-hand column comparing numbers. So: rules between
              the rows, one sheet, and one column of figures that line up.
            */}
            {rates.length > 0 ? (
              <Sheet style={s.rateSheet}>
                {rates.map((item, i) => (
                  <View key={item.kind}>
                    {i > 0 && <Rule />}
                    <View style={s.rateRowItem}>
                      <Text style={s.rateName}>{item.label}</Text>
                      <Text style={[s.ratePrice, figure]}>{money(fromMinor(Number(item.amountMinor)))}</Text>
                    </View>
                  </View>
                ))}
              </Sheet>
            ) : (
              /* Not "this is not built" any more — it is, and this creator has
                 simply not priced anything. A format with no price is left out
                 rather than shown as ₹0, which would advertise free work. */
              <View style={s.addonNote}>
                <Ionicons name="pricetag-outline" size={16} color={palette.textDim} />
                <Text style={s.addonNoteText}>
                  You haven't set any rates yet. Add them in Edit Profile and they appear
                  here, on your public card, and in the filters brands search with.
                </Text>
              </View>
            )}

            {/* Add-ons listed five fixed prices — usage rights at ₹10,000,
                raw files at ₹5,000 — as though they were this creator's own
                terms. Every creator saw the same five, and nothing stored
                them. Extras are still agreed in the chat. */}
            <View style={s.addonNote}>
              <Ionicons name="information-circle-outline" size={16} color={palette.textDim} />
              <Text style={s.addonNoteText}>
                These are your standing prices. Extras — usage rights, rush delivery, raw
                files — are agreed per campaign in the chat, and go into the offer.
              </Text>
            </View>
          </>
        ) : (
          /* Packages have no model behind them: nothing in the schema stores a
             bundle, and /profile/rate-card returns only the four format rates.
             Rendering `packages.map` over an array that is always empty looked
             like a feature with no data rather than one that was never built. */
          <View style={s.addonNote}>
            <Ionicons name="cube-outline" size={16} color={palette.textDim} />
            <Text style={s.addonNoteText}>
              Bundles aren't built yet — there is nowhere to store one. Quote a package
              price in the campaign chat and it goes into the offer like any other term.
            </Text>
          </View>
        )}

        {/* Only shown when there are rates for it to be about.
            "All rates are negotiable ... Prices exclude 18% GST ... Contact for
            bulk campaign discounts" was printed under an empty list, describing
            the terms of prices that do not exist. */}
        {rates.length > 0 && (
          <View style={s.noteCard}>
            <Ionicons name="information-circle-outline" size={16} color={palette.textDim} />
            <Text style={s.noteText}>All rates are negotiable for long-term partnerships. Prices exclude 18% GST. Contact for bulk campaign discounts.</Text>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  backBtn: { width: 44, height: 44, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text },
  toggleRow: { flexDirection: 'row', marginHorizontal: spacing.lg, marginBottom: spacing.lg, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: 3, borderWidth: 1, borderColor: palette.border },
  toggleBtn: { flex: 1, paddingVertical: 10, borderRadius: radius.md, alignItems: 'center' },
  toggleBtnActive: { backgroundColor: alpha(palette.primary, 0.15) },
  toggleText: { fontSize: 13, fontWeight: '600', color: palette.textDim },
  toggleTextActive: { color: palette.primary },
  platformHeader: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: spacing.lg, marginTop: spacing.lg, marginBottom: spacing.sm },
  platformName: { fontSize: 14, fontWeight: '700', color: palette.text },
  rateSheet: { marginHorizontal: spacing.lg, paddingHorizontal: spacing.lg, paddingVertical: 2 },
  rateRowItem: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, paddingVertical: 14 },
  /* One row per priced format: the name on the left, the price on the right.
     The card used to stack a platform icon, a badge and a delivery time. */
  rateName: { color: onPaper.primary, fontSize: 15, fontWeight: '600', flex: 1 },
  rateCardPopular: { borderColor: alpha(palette.amber, 0.3) },
  popularBadge: { position: 'absolute', top: -8, right: 12, backgroundColor: palette.amber, paddingHorizontal: spacing.sm, paddingVertical: 2, borderRadius: radius.pill },
  popularText: { fontSize: 9, fontWeight: '700', color: '#000' },
  rateRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  rateType: { fontSize: 14, fontWeight: '700', color: palette.text },
  rateDelivery: { fontSize: 10, color: palette.textDim, marginTop: 3 },
  // Ink, not mint. A price is what a creator charges, not a win.
  ratePrice: { fontSize: 16, fontWeight: '800', color: onPaper.primary },
  sectionTitle: { fontSize: 12, fontWeight: '700', color: palette.textDim, textTransform: 'uppercase', letterSpacing: 0.8, paddingHorizontal: spacing.lg, marginTop: spacing.xl, marginBottom: spacing.md },
  addonNote: {
    flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start',
    marginHorizontal: spacing.lg, padding: spacing.md,
    backgroundColor: palette.surfaceRaised, borderRadius: radius.lg,
    borderWidth: 1, borderColor: palette.border,
  },
  addonNoteText: { flex: 1, color: palette.textDim, fontSize: 12, lineHeight: 18 },
  addonCard: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: palette.surfaceRaised, borderRadius: radius.md, padding: spacing.md, borderWidth: 1, borderColor: palette.border },
  addonName: { fontSize: 13, color: palette.text },
  addonPrice: { fontSize: 13, fontWeight: '700', color: palette.amber },
  packageCard: { backgroundColor: palette.surfaceRaised, borderRadius: radius.xl, padding: spacing.xl, borderWidth: 1, borderColor: palette.border },
  packageCardPopular: { borderColor: alpha(palette.primary, 0.3) },
  packageHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  packageName: { fontSize: 18, fontWeight: '800', color: palette.text },
  saveBadge: { backgroundColor: alpha(palette.mint, 0.12), paddingHorizontal: spacing.sm, paddingVertical: 3, borderRadius: radius.pill },
  saveText: { fontSize: 10, fontWeight: '700', color: palette.mint },
  packageDesc: { fontSize: 12, color: palette.textDim, marginTop: spacing.xs },
  packagePrice: { fontSize: 24, fontWeight: '900', color: palette.text, marginTop: spacing.md },
  packageItems: { marginTop: spacing.lg, gap: spacing.sm },
  packageItem: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  packageItemText: { fontSize: 12, color: palette.textMuted },
  bookBtn: { marginTop: spacing.lg, borderRadius: radius.lg, overflow: 'hidden' },
  bookBtnGrad: { paddingVertical: spacing.md, alignItems: 'center', borderRadius: radius.lg },
  bookBtnText: { fontSize: 14, fontWeight: '700', color: palette.onPrimary },
  noteCard: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, marginHorizontal: spacing.lg, marginTop: spacing.xl, padding: spacing.lg, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, borderWidth: 1, borderColor: palette.border },
  noteText: { flex: 1, fontSize: 11, color: palette.textDim, lineHeight: 16 },
});

export default function RateCardScreen() {
  return (
          <RateCardScreenContent />
  );
}
