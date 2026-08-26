import React, { useState } from 'react';
import {
  View, Text, ScrollView, StyleSheet, Dimensions, TextInput,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { PressableScale } from '@/components/motion';
import { palette, gradients, alpha, radius, spacing } from '@/constants/theme';
import { shareText } from '@/lib/actions';
import { api } from '@/lib/api';
import Toast from 'react-native-toast-message';
import { useFocusEffect } from 'expo-router';
import { showToast } from '@/components/Toast';

const { width } = Dimensions.get('window');

type RateItem = {
  id: string;
  platform: string;
  platformIcon: string;
  platformColor: string;
  type: string;
  rate: string;
  deliveryTime: string;
  popular: boolean;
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
        <PressableScale onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </PressableScale>
        <Text style={s.headerTitle}>Rate Card</Text>
        {/* Only when there is a rate card to share. It shared the string
            "Check this out on Instilify" — no rates, no link, no name — from a
            screen that is empty for everyone, so whoever received it got a
            sentence about nothing. */}
        {rates.length > 0 ? (
          <PressableScale onPress={() => shareText('Check this out on Instilify')} style={s.backBtn}>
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
            {/* Group by Platform */}
            {['Instagram', 'YouTube', 'TikTok'].map(platform => {
              const items = rates.filter(r => r.platform === platform);
              if (items.length === 0) return null;
              const first = items[0];
              return (
                <View key={platform}>
                  <View style={s.platformHeader}>
                    <Ionicons name={first.platformIcon as any} size={16} color={first.platformColor} />
                    <Text style={s.platformName}>{platform}</Text>
                  </View>
                  <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
                    {items.map(item => (
                      <View key={item.id} style={[s.rateCard, item.popular && s.rateCardPopular]}>
                        {!!item.popular && (
                          <View style={s.popularBadge}>
                            <Text style={s.popularText}>Most Booked</Text>
                          </View>
                        )}
                        <View style={s.rateRow}>
                          <View style={{ flex: 1 }}>
                            <Text style={s.rateType}>{item.type}</Text>
                            <Text style={s.rateDelivery}>Delivery: {item.deliveryTime}</Text>
                          </View>
                          <Text style={s.ratePrice}>{item.rate}</Text>
                        </View>
                      </View>
                    ))}
                  </View>
                </View>
              );
            })}

            {/* Add-ons listed five fixed prices — usage rights at ₹10,000,
                raw files at ₹5,000 — as though they were this creator's own
                terms. Every creator saw the same five. `/profile/rate-card`
                returns [] without touching the database, so there was nothing
                behind them and no way to change them. */}
            <View style={s.addonNote}>
              <Ionicons name="information-circle-outline" size={16} color={palette.textDim} />
              {/* "Aren't editable yet" implied they exist and are read-only.
                  They do not exist: `/profile/rate-card` returns a hardcoded
                  `{ rateCard: [] }` with no query behind it and there is no
                  RateCard table in the schema, so this list is empty for
                  everyone and always will be until one is built. Saying the
                  weaker thing left a creator looking at a blank screen unable
                  to tell it apart from a failed request. */}
              <Text style={s.addonNoteText}>
                Rate cards aren't built yet — there is nowhere to store one, so this list
                is empty for everyone. Agree your price and any extras — usage rights,
                rush delivery, raw files — in the campaign chat, and they go into the offer.
              </Text>
            </View>
          </>
        ) : (
          <View style={{ paddingHorizontal: spacing.lg, gap: spacing.md }}>
            {packages.map((pkg, i) => (
              <View key={i} style={[s.packageCard, i === 1 && s.packageCardPopular]}>
                <View style={s.packageHeader}>
                  <Text style={s.packageName}>{pkg.name}</Text>
                  {pkg.save ? (
                    <View style={s.saveBadge}>
                      <Text style={s.saveText}>Save {pkg.save}</Text>
                    </View>
                  ) : null}
                </View>
                <Text style={s.packageDesc}>{pkg.desc}</Text>
                <Text style={s.packagePrice}>{pkg.price}</Text>
                <View style={s.packageItems}>
                  {pkg.items.map((item: any, j: number) => (
                    <View key={j} style={s.packageItem}>
                      <Ionicons name="checkmark-circle" size={14} color={palette.mint} />
                      <Text style={s.packageItemText}>{item}</Text>
                    </View>
                  ))}
                </View>
                {/* A "Book Now" that toasted "Rate card updated" — two
                    different actions, neither of them performed. This screen
                    reads GET /profile/rate-card, which returns [] without
                    touching the database, and it is the viewer's OWN card, so
                    there was nothing to book even if booking existed. */}
              </View>
            ))}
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
  backBtn: { width: 36, height: 36, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text },
  toggleRow: { flexDirection: 'row', marginHorizontal: spacing.lg, marginBottom: spacing.lg, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: 3, borderWidth: 1, borderColor: palette.border },
  toggleBtn: { flex: 1, paddingVertical: 10, borderRadius: radius.md, alignItems: 'center' },
  toggleBtnActive: { backgroundColor: alpha(palette.primary, 0.15) },
  toggleText: { fontSize: 13, fontWeight: '600', color: palette.textDim },
  toggleTextActive: { color: palette.primary },
  platformHeader: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: spacing.lg, marginTop: spacing.lg, marginBottom: spacing.sm },
  platformName: { fontSize: 14, fontWeight: '700', color: palette.text },
  rateCard: { backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  rateCardPopular: { borderColor: alpha(palette.amber, 0.3) },
  popularBadge: { position: 'absolute', top: -8, right: 12, backgroundColor: palette.amber, paddingHorizontal: spacing.sm, paddingVertical: 2, borderRadius: radius.pill },
  popularText: { fontSize: 9, fontWeight: '700', color: '#000' },
  rateRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  rateType: { fontSize: 14, fontWeight: '700', color: palette.text },
  rateDelivery: { fontSize: 10, color: palette.textDim, marginTop: 3 },
  ratePrice: { fontSize: 16, fontWeight: '800', color: palette.mint },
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
