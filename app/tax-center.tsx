import React from 'react';
import { View, Text, ScrollView, StyleSheet, Dimensions, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { PressableScale } from '@/components/motion';
import { fromMinor, money } from '@/lib/money';
import { palette, alpha, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import Toast from 'react-native-toast-message';
import { useFocusEffect } from 'expo-router';
import { ScreenTitle } from '@/components/ScreenTitle';
import { Loading } from '@/components/Loading';

function TaxCenterScreenContent() {
  const router = useRouter();
  const [loading, setLoading] = React.useState(true);
  const [data, setData] = React.useState<any>(null);

  useFocusEffect(
    React.useCallback(() => {
      const load = async () => {
        try {
          setLoading(true);
          const res = await api.getTaxSummary(2026);
          setData(res);
        } catch (e: any) {
          Toast.show({ type: 'error', text1: 'Failed to load tax data', text2: e.message });
        } finally {
          setLoading(false);
        }
      };
      load();
    }, [])
  );

  /**
   * The endpoint returns the totals directly; the screen was reading keys it
   * never sends.
   *
   * `getTaxSummary` returns { fy, totalIncome, taxCollected, totalPaid,
   * taxPaid, invoiceCount, billCount }. This read `data?.summary`,
   * `data?.quarters` and `data?.documents` — none of which exist — so a
   * creator who had invoiced ten lakh saw ₹0 across the board. Zeros read as
   * true in a way the old fabricated screens did not, which made this the
   * quieter defect of the two.
   *
   * TDS, a quarterly split and downloadable certificates are not computed
   * anywhere in the platform. They are not shown rather than shown empty:
   * "TDS Deducted ₹0" is a claim about someone's taxes.
   */
  const fy: string | null = data?.fy ?? null;
  const income = data ? fromMinor(Number(data.totalIncome ?? 0)) : null;
  const gstCharged = data ? fromMinor(Number(data.taxCollected ?? 0)) : null;
  const paidOut = data ? fromMinor(Number(data.totalPaid ?? 0)) : null;
  const invoiceCount: number = data?.invoiceCount ?? 0;


  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn} accessibilityLabel="Go back"><Ionicons name="arrow-back" size={22} color={palette.text} /></PressableScale>
        <ScreenTitle style={s.headerTitle}>Tax Center</ScreenTitle>
        <PressableScale onPress={() => router.push('/help-center')} style={s.backBtn} accessibilityLabel="Open the help centre"><Ionicons name="help-circle-outline" size={18} color={palette.text} /></PressableScale>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {!!fy && <View style={s.fyBadge}><Text style={s.fyText}>FY {fy}</Text></View>}

        {loading ? (
          <View style={s.stateBody}><Loading color={palette.brand} /></View>
        ) : income === null ? (
          <View style={s.stateBody}>
            <Ionicons name="cloud-offline-outline" size={36} color={palette.textGhost} />
            <Text style={s.stateTitle}>Couldn't load your figures</Text>
            <Text style={s.stateText}>Check your connection and open this screen again.</Text>
          </View>
        ) : (
          <>
            <View style={s.overviewGrid}>
              {[
                { label: 'Invoiced and paid', value: money(income), color: income ? palette.text : palette.textDim },
                { label: 'GST charged', value: money(gstCharged ?? 0), color: gstCharged ? palette.brand : palette.textDim },
                { label: 'Paid to others', value: money(paidOut ?? 0), color: palette.textDim },
                { label: 'Paid invoices', value: String(invoiceCount), color: palette.text },
              ].map((item, i) => (
                <View key={i} style={s.overviewCard}>
                  <Text style={s.overviewLabel}>{item.label}</Text>
                  <Text style={[s.overviewValue, { color: item.color }]}>{item.value}</Text>
                </View>
              ))}
            </View>

            {invoiceCount === 0 && (
              <View style={s.stateBody}>
                <Ionicons name="document-text-outline" size={34} color={palette.textGhost} />
                <Text style={s.stateTitle}>No paid invoices this year</Text>
                <Text style={s.stateText}>
                  Totals here come from invoices marked paid between 1 April and 31 March.
                </Text>
              </View>
            )}

            {/* Nothing computes TDS, a quarterly split or Form 16A, so the
                screen says so instead of showing four empty quarters. */}
            <View style={s.noteCard}>
              <Ionicons name="information-circle-outline" size={18} color={palette.textDim} />
              <Text style={s.noteText}>
                These are platform figures for the Indian financial year, not a filing.
                TDS, quarterly statements and certificates aren't tracked here yet —
                use your invoices with your accountant.
              </Text>
            </View>
          </>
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
  stateBody: { alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingHorizontal: spacing.xl, paddingVertical: spacing.xxl },
  stateTitle: { color: palette.text, fontSize: 16, fontWeight: '700' },
  stateText: { color: palette.textDim, fontSize: 13, textAlign: 'center', lineHeight: 19 },
  noteCard: {
    flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start',
    marginHorizontal: spacing.lg, marginTop: spacing.md, padding: spacing.md,
    backgroundColor: palette.surfaceRaised, borderRadius: radius.lg,
    borderWidth: 1, borderColor: palette.border,
  },
  noteText: { flex: 1, color: palette.textDim, fontSize: 12, lineHeight: 18 },
  fyBadge: { alignSelf: 'flex-start', marginLeft: spacing.lg, marginBottom: spacing.lg, backgroundColor: alpha(palette.primary, 0.1), paddingHorizontal: spacing.md, paddingVertical: spacing.xs, borderRadius: radius.pill },
  fyText: { fontSize: 11, fontWeight: '700', color: palette.primary },
  overviewGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, paddingHorizontal: spacing.lg, marginBottom: spacing.lg },
  overviewCard: { width: (Dimensions.get('window').width - spacing.lg * 2 - spacing.sm) / 2, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  overviewLabel: { fontSize: 10, color: palette.textDim, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.5 },
  overviewValue: { fontSize: 18, fontWeight: '800', marginTop: spacing.xs },
});

export default function TaxCenterScreen() {
  return (
          <TaxCenterScreenContent />
  );
}
