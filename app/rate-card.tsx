import React, { useState } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet, Dimensions, TextInput,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { palette, gradients, alpha, radius, spacing } from '@/constants/theme';
import { notReady, shareText } from '@/lib/actions';
import { FeatureGate } from '@/components/FeatureGate';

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

const RATES: RateItem[] = [
  { id: '1', platform: 'Instagram', platformIcon: 'logo-instagram', platformColor: '#E4405F', type: 'Reel (30-60s)', rate: '₹25,000', deliveryTime: '3-5 days', popular: true },
  { id: '2', platform: 'Instagram', platformIcon: 'logo-instagram', platformColor: '#E4405F', type: 'Story (3 frames)', rate: '₹8,000', deliveryTime: '1-2 days', popular: false },
  { id: '3', platform: 'Instagram', platformIcon: 'logo-instagram', platformColor: '#E4405F', type: 'Carousel Post', rate: '₹15,000', deliveryTime: '2-3 days', popular: false },
  { id: '4', platform: 'Instagram', platformIcon: 'logo-instagram', platformColor: '#E4405F', type: 'Static Post', rate: '₹12,000', deliveryTime: '1-2 days', popular: false },
  { id: '5', platform: 'YouTube', platformIcon: 'logo-youtube', platformColor: '#FF0000', type: 'Dedicated Video (8-15min)', rate: '₹80,000', deliveryTime: '7-10 days', popular: true },
  { id: '6', platform: 'YouTube', platformIcon: 'logo-youtube', platformColor: '#FF0000', type: 'Integration (60-90s)', rate: '₹40,000', deliveryTime: '5-7 days', popular: false },
  { id: '7', platform: 'YouTube', platformIcon: 'logo-youtube', platformColor: '#FF0000', type: 'Short (30-60s)', rate: '₹20,000', deliveryTime: '3-5 days', popular: false },
  { id: '8', platform: 'TikTok', platformIcon: 'logo-tiktok', platformColor: '#fff', type: 'TikTok Video', rate: '₹15,000', deliveryTime: '2-3 days', popular: false },
  { id: '9', platform: 'TikTok', platformIcon: 'logo-tiktok', platformColor: '#fff', type: 'Duet / Stitch', rate: '₹10,000', deliveryTime: '1-2 days', popular: false },
];

const PACKAGES = [
  { name: 'Starter', desc: '1 Reel + 3 Stories', price: '₹30,000', save: '10%', items: ['1x Instagram Reel', '3x Instagram Stories', '1 revision round'] },
  { name: 'Growth', desc: 'Multi-platform package', price: '₹1,00,000', save: '20%', items: ['2x Instagram Reels', '1x YouTube Integration', '5x Stories', '1x TikTok', '2 revision rounds', 'Usage rights (6 months)'] },
  { name: 'Enterprise', desc: 'Full campaign package', price: 'Custom', save: '', items: ['Unlimited content', 'Dedicated account manager', 'Monthly reporting', 'Exclusive partnerships', 'Perpetual usage rights'] },
];

function RateCardScreenContent() {
  const router = useRouter();
  const [view, setView] = useState<'individual' | 'packages'>('individual');

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>Rate Card</Text>
        <TouchableOpacity onPress={() => shareText('Check this out on Instilify')} style={s.backBtn}>
          <Ionicons name="share-outline" size={18} color={palette.text} />
        </TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Toggle */}
        <View style={s.toggleRow}>
          <TouchableOpacity onPress={() => setView('individual')} style={[s.toggleBtn, view === 'individual' && s.toggleBtnActive]}>
            <Text style={[s.toggleText, view === 'individual' && s.toggleTextActive]}>Individual</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setView('packages')} style={[s.toggleBtn, view === 'packages' && s.toggleBtnActive]}>
            <Text style={[s.toggleText, view === 'packages' && s.toggleTextActive]}>Packages</Text>
          </TouchableOpacity>
        </View>

        {view === 'individual' ? (
          <>
            {/* Group by Platform */}
            {['Instagram', 'YouTube', 'TikTok'].map(platform => {
              const items = RATES.filter(r => r.platform === platform);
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
                        {item.popular && (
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

            {/* Add-ons */}
            <Text style={s.sectionTitle}>Add-Ons</Text>
            <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
              {[
                { name: 'Usage Rights (6 months)', price: '₹10,000' },
                { name: 'Whitelisting / Spark Ads', price: '₹5,000' },
                { name: 'Rush Delivery (24h)', price: '+50%' },
                { name: 'Additional Revision', price: '₹3,000' },
                { name: 'Raw Files', price: '₹5,000' },
              ].map((addon, i) => (
                <View key={i} style={s.addonCard}>
                  <Text style={s.addonName}>{addon.name}</Text>
                  <Text style={s.addonPrice}>{addon.price}</Text>
                </View>
              ))}
            </View>
          </>
        ) : (
          <View style={{ paddingHorizontal: spacing.lg, gap: spacing.md }}>
            {PACKAGES.map((pkg, i) => (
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
                  {pkg.items.map((item, j) => (
                    <View key={j} style={s.packageItem}>
                      <Ionicons name="checkmark-circle" size={14} color={palette.mint} />
                      <Text style={s.packageItemText}>{item}</Text>
                    </View>
                  ))}
                </View>
                <TouchableOpacity onPress={() => notReady('Book this package')} style={s.bookBtn}>
                  <LinearGradient colors={i === 1 ? gradients.brand : [palette.surfaceHigh, palette.surfaceHigh]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.bookBtnGrad}>
                    <Text style={[s.bookBtnText, i !== 1 && { color: palette.textDim }]}>{pkg.price === 'Custom' ? 'Contact' : 'Book Now'}</Text>
                  </LinearGradient>
                </TouchableOpacity>
              </View>
            ))}
          </View>
        )}

        {/* Note */}
        <View style={s.noteCard}>
          <Ionicons name="information-circle-outline" size={16} color={palette.textDim} />
          <Text style={s.noteText}>All rates are negotiable for long-term partnerships. Prices exclude 18% GST. Contact for bulk campaign discounts.</Text>
        </View>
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
  popularBadge: { position: 'absolute', top: -8, right: 12, backgroundColor: palette.amber, paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.pill },
  popularText: { fontSize: 9, fontWeight: '700', color: '#000' },
  rateRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  rateType: { fontSize: 14, fontWeight: '700', color: palette.text },
  rateDelivery: { fontSize: 10, color: palette.textDim, marginTop: 3 },
  ratePrice: { fontSize: 16, fontWeight: '800', color: palette.mint },
  sectionTitle: { fontSize: 12, fontWeight: '700', color: palette.textDim, textTransform: 'uppercase', letterSpacing: 0.8, paddingHorizontal: spacing.lg, marginTop: spacing.xl, marginBottom: spacing.md },
  addonCard: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: palette.surfaceRaised, borderRadius: radius.md, padding: spacing.md, borderWidth: 1, borderColor: palette.border },
  addonName: { fontSize: 13, color: palette.text },
  addonPrice: { fontSize: 13, fontWeight: '700', color: palette.amber },
  packageCard: { backgroundColor: palette.surfaceRaised, borderRadius: radius.xl, padding: spacing.xl, borderWidth: 1, borderColor: palette.border },
  packageCardPopular: { borderColor: alpha(palette.primary, 0.3) },
  packageHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  packageName: { fontSize: 18, fontWeight: '800', color: palette.text },
  saveBadge: { backgroundColor: alpha(palette.mint, 0.12), paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill },
  saveText: { fontSize: 10, fontWeight: '700', color: palette.mint },
  packageDesc: { fontSize: 12, color: palette.textDim, marginTop: 4 },
  packagePrice: { fontSize: 24, fontWeight: '900', color: palette.text, marginTop: spacing.md },
  packageItems: { marginTop: spacing.lg, gap: spacing.sm },
  packageItem: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  packageItemText: { fontSize: 12, color: palette.textMuted },
  bookBtn: { marginTop: spacing.lg, borderRadius: radius.lg, overflow: 'hidden' },
  bookBtnGrad: { paddingVertical: 12, alignItems: 'center', borderRadius: radius.lg },
  bookBtnText: { fontSize: 14, fontWeight: '700', color: '#fff' },
  noteCard: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, marginHorizontal: spacing.lg, marginTop: spacing.xl, padding: spacing.lg, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, borderWidth: 1, borderColor: palette.border },
  noteText: { flex: 1, fontSize: 11, color: palette.textDim, lineHeight: 16 },
});

/**
 * Gated: this screen renders invented data and makes no API call at all.
 * See `lib/features.ts`.
 */
export default function RateCardScreen() {
  return (
    <FeatureGate feature="rateCard">
      <RateCardScreenContent />
    </FeatureGate>
  );
}
