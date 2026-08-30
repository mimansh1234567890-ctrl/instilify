import React, { useState, useRef, useEffect } from 'react';
import {
  View, Text, ScrollView, StyleSheet, TextInput,
  Dimensions, Animated, KeyboardAvoidingView, Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { PressableScale } from '@/components/motion';
import { ScreenHeader } from '@/components/ScreenHeader';
import { palette, gradients, alpha, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import { showToast } from '@/components/Toast';
import { fromMinor, money, toMinor } from '@/lib/money';

const { width } = Dimensions.get('window');

/**
 * There is no method picker any more, because there is nothing to pick.
 *
 * This listed three destinations — a UPI id, an HDFC account and a PayPal
 * address — all hardcoded, none belonging to the person looking at the screen,
 * and PayPal not something the platform can pay to at all. The payout goes to
 * the single beneficiary the creator registered, so the screen shows that and
 * says where it came from.
 */

const QUICK_AMOUNTS = ['₹1,000', '₹5,000', '₹10,000', '₹25,000', '₹50,000'];

export default function WithdrawScreen() {
  const router = useRouter();
  const [amount, setAmount] = useState('');
  const [destination, setDestination] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);
  const [success, setSuccess] = useState(false);
  const [reference, setReference] = useState<string | null>(null);

  // The balance was hardcoded to ₹1,24,500, so the screen validated the
  // amount against a number that had nothing to do with the creator's actual
  // money — it would happily submit a withdrawal the ledger then refused.
  const [balance, setBalance] = useState(0);
  const [connected, setConnected] = useState<boolean | null>(null);
  const formattedBalance = money(balance);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [wallet, payout] = await Promise.all([
          api.getBalance() as Promise<any>,
          api.payoutStatus() as Promise<any>,
        ]);
        if (cancelled) return;
        setBalance(fromMinor(Number(wallet?.available ?? 0)));
        setConnected(Boolean(payout?.connected));
        // The server's own record of where this creator gets paid.
        setDestination(payout?.accountId ?? null);
      } catch {
        if (!cancelled) setConnected(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const fadeAnim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(fadeAnim, { toValue: 1, duration: 500, useNativeDriver: true }).start();
  }, []);

  const numericAmount = parseInt(amount.replace(/[^0-9]/g, '') || '0');
  const isValid = numericAmount >= 100 && numericAmount <= balance && connected === true;

  const handleWithdraw = async () => {
    if (!isValid) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    setProcessing(true);
    try {
      // Real payout. Previously this was a 2s setTimeout that always
      // "succeeded", so a failing payout still showed the success screen.
      // The user typed rupees; the API and ledger work in paise.
      const res: any = await api.requestPayout(toMinor(numericAmount));
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      // The server's reference, not one invented on the device.
      setReference(res?.transferId ?? null);
      setSuccess(true);
    } catch (err) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      showToast(
        'error',
        'Withdrawal failed',
        err instanceof Error ? err.message : 'Could not reach the server. Try again.'
      );
    } finally {
      setProcessing(false);
    }
  };

  if (success) {
    return (
      <SafeAreaView style={[s.container, { justifyContent: 'center', alignItems: 'center' }]} edges={['top']}>
        <View style={s.successWrap}>
          <LinearGradient colors={gradients.brand} style={s.successIcon}>
            <Ionicons name="checkmark" size={40} color={palette.onPrimary} />
          </LinearGradient>
          {/* "Requested", not "Sent". The transfer has been queued with the
              provider; it is confirmed by their webhook, and until that arrives
              this screen must not claim the money has moved. */}
          <Text style={s.successTitle}>Withdrawal requested</Text>
          <Text style={s.successSub}>
            ₹{numericAmount.toLocaleString('en-IN')} has left your Instilify balance and is on its way
            to your bank. You will be told when it lands — usually within 1–3 business days.
          </Text>
          <View style={s.successDetails}>
            <View style={s.successRow}>
              <Text style={s.successLabel}>Amount</Text>
              <Text style={s.successValue}>₹{numericAmount.toLocaleString('en-IN')}</Text>
            </View>
            {!!destination && (
              <View style={s.successRow}>
                <Text style={s.successLabel}>To</Text>
                <Text style={s.successValue} numberOfLines={1}>{destination}</Text>
              </View>
            )}
            {!!reference && (
              <View style={s.successRow}>
                <Text style={s.successLabel}>Reference</Text>
                <Text style={s.successValue} numberOfLines={1}>{reference}</Text>
              </View>
            )}
          </View>
          <PressableScale onPress={() => router.back()} style={{ marginTop: spacing.xl }}>
            <LinearGradient colors={gradients.brand} style={s.doneBtn}>
              <Text style={s.doneBtnText}>Done</Text>
            </LinearGradient>
          </PressableScale>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <ScreenHeader title="Withdraw" />

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
          {/* Balance Card */}
          <View style={s.balanceCard}>
            <Text style={s.balanceLabel}>Available Balance</Text>
            <Text style={s.balanceValue}>{formattedBalance}</Text>
            <Text style={s.balanceSub}>Min withdrawal: ₹100</Text>
          </View>

          {/* Payouts need a connected account. There was no way to create one,
              so every withdrawal failed on "not connected" with nothing the
              creator could do about it.

              The banner that used to sit here said the same thing as the
              "Where this goes" card below — "Connect a bank account before
              withdrawing" and "Add a bank account or UPI id before
              withdrawing", one above the other on a screen this short. The
              card is the better place for it: it is where the account would
              appear, and it carries the Add button. */}

          {/* Amount Input */}
          <Text style={s.sectionTitle}>Enter Amount</Text>
          <View style={s.amountWrap}>
            <Text style={s.rupeeSign}>₹</Text>
            <TextInput
              value={amount}
              onChangeText={(t) => setAmount(t.replace(/[^0-9]/g, ''))}
              placeholder="0"
              placeholderTextColor={palette.textGhost}
              style={s.amountInput}
              keyboardType="numeric"
              maxLength={8}
            />
          </View>

          {/* The whole row goes when nothing in it could produce a valid
              amount. `isValid` needs at least ₹100, so under that even "Max"
              only fills in a number the button will refuse — and every fixed
              chip was offered regardless of the balance, so an account holding
              ₹0 was shown ₹1,000 through ₹50,000, five buttons whose only
              possible outcome is "Amount exceeds available balance", which the
              screen then says a few lines further down. */}
          {balance >= 100 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: spacing.lg }} contentContainerStyle={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
            {QUICK_AMOUNTS.filter((amt) => Number(amt.replace(/[^0-9]/g, '')) <= balance).map(amt => (
              <PressableScale
                key={amt}
                onPress={() => {
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  setAmount(amt.replace(/[^0-9]/g, ''));
                }}
                style={[s.quickChip, amount === amt.replace(/[^0-9]/g, '') && s.quickChipActive]}
              >
                <Text style={[s.quickChipText, amount === amt.replace(/[^0-9]/g, '') && s.quickChipTextActive]}>{amt}</Text>
              </PressableScale>
            ))}
            <PressableScale
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                setAmount(balance.toString());
              }}
              style={[s.quickChip, s.quickChipMax]}
            >
              <Text style={[s.quickChipText, { color: palette.mint }]}>Max</Text>
            </PressableScale>
          </ScrollView>
          )}

          {/* Payout Method */}
          <Text style={s.sectionTitle}>Where this goes</Text>
          <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
            <View style={[s.methodCard, s.methodCardActive]}>
              <View style={[s.methodIcon, { backgroundColor: alpha(palette.primary, 0.12) }]}>
                <Ionicons name="business-outline" size={20} color={palette.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.methodLabel}>
                  {connected ? 'Your registered payout account' : 'No payout account yet'}
                </Text>
                {/* Two lines. The "Add" button beside it leaves about 300px,
                    and one line clipped the sentence mid-word: "Add a bank
                    account or UPI id before withd…". A masked account number
                    fits on one line and is unaffected. */}
                <Text style={s.methodSub} numberOfLines={2}>
                  {connected
                    ? (destination ?? 'Registered with the payment provider')
                    : 'Add a bank account or UPI id before withdrawing'}
                </Text>
              </View>
              {!connected && (
                <PressableScale
                  onPress={() => router.push('/payout-account')}
                  accessibilityLabel="Add a payout account"
                  style={s.addAccountTarget}>
                  <Text style={s.addAccount}>Add</Text>
                </PressableScale>
              )}
            </View>
          </View>

          {/* Summary */}
          {numericAmount > 0 && (
            <View style={s.summary}>
              <Text style={s.sectionTitle}>Summary</Text>
              <View style={s.summaryCard}>
                <View style={s.summaryRow}>
                  <Text style={s.summaryLabel}>Withdrawal Amount</Text>
                  <Text style={s.summaryValue}>₹{numericAmount.toLocaleString('en-IN')}</Text>
                </View>
                <View style={s.summaryRow}>
                  <Text style={s.summaryLabel}>Processing Fee</Text>
                  <Text style={[s.summaryValue, { color: palette.mint }]}>FREE</Text>
                </View>
                <View style={s.divider} />
                <View style={s.summaryRow}>
                  <Text style={[s.summaryLabel, { fontWeight: '700', color: palette.text }]}>You Receive</Text>
                  <Text style={[s.summaryValue, { color: palette.mint, fontSize: 18 }]}>₹{numericAmount.toLocaleString('en-IN')}</Text>
                </View>
              </View>
            </View>
          )}

          {/* Warning */}
          {numericAmount > balance && (
            <View style={s.warningRow}>
              <Ionicons name="alert-circle" size={16} color={palette.danger} />
              <Text style={s.warningText}>Amount exceeds available balance</Text>
            </View>
          )}

          {/* Withdraw Button */}
          <View style={{ paddingHorizontal: spacing.lg, marginTop: spacing.xl }}>
            <PressableScale onPress={handleWithdraw} disabled={!isValid || processing}>
              <LinearGradient
                colors={isValid ? gradients.brand : [palette.surfaceHigh, palette.surfaceHigh]}
                start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
                style={s.withdrawBtn}
              >
                {processing ? (
                  <Text style={s.withdrawBtnText}>Processing...</Text>
                ) : (
                  <>
                    <Ionicons name="arrow-up-circle" size={20} color={isValid ? '#fff' : palette.textGhost} />
                    <Text style={[s.withdrawBtnText, !isValid && { color: palette.textGhost }]}>
                      Withdraw {numericAmount > 0 ? `₹${numericAmount.toLocaleString('en-IN')}` : ''}
                    </Text>
                  </>
                )}
              </LinearGradient>
            </PressableScale>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({

  addAccountTarget: { minWidth: 44, minHeight: 44, alignItems: 'flex-end', justifyContent: 'center' },
  container: { flex: 1, backgroundColor: palette.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  backBtn: { width: 44, height: 44, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text, letterSpacing: -0.3 },
  connectCard: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    marginHorizontal: spacing.lg, marginBottom: spacing.lg,
    padding: spacing.lg, borderRadius: radius.lg,
    backgroundColor: alpha(palette.amber, 0.1),
    borderWidth: 1, borderColor: alpha(palette.amber, 0.25),
  },
  connectTitle: { fontSize: 14, fontWeight: '700', color: palette.text },
  connectSub: { fontSize: 12, color: palette.textDim, marginTop: 2 },
  balanceCard: {
    marginHorizontal: spacing.lg, backgroundColor: palette.surfaceRaised, borderRadius: radius.xl,
    padding: spacing.xl, alignItems: 'center', marginBottom: spacing.lg,
    borderWidth: 1, borderColor: palette.border,
  },
  balanceLabel: { fontSize: 12, color: palette.textDim, fontWeight: '600' },
  balanceValue: { fontSize: 32, fontWeight: '900', color: palette.mint, marginTop: spacing.sm },
  balanceSub: { fontSize: 11, color: palette.textGhost, marginTop: spacing.sm },
  sectionTitle: {
    fontSize: 12, fontWeight: '700', color: palette.textDim,
    textTransform: 'uppercase', letterSpacing: 0.8,
    paddingHorizontal: spacing.lg, marginBottom: spacing.md,
  },
  amountWrap: {
    flexDirection: 'row', alignItems: 'center',
    marginHorizontal: spacing.lg, backgroundColor: palette.surfaceRaised,
    borderRadius: radius.xl, paddingHorizontal: spacing.xl,
    paddingVertical: spacing.lg, marginBottom: spacing.lg,
    borderWidth: 1, borderColor: palette.border,
  },
  rupeeSign: { fontSize: 28, fontWeight: '800', color: palette.textDim, marginRight: spacing.sm },
  amountInput: { flex: 1, fontSize: 28, fontWeight: '800', color: palette.text },
  quickChip: {
    paddingHorizontal: spacing.lg, paddingVertical: spacing.sm,
    borderRadius: radius.pill, backgroundColor: palette.surfaceRaised,
    borderWidth: 1, borderColor: palette.border,
  },
  quickChipActive: { backgroundColor: alpha(palette.primary, 0.15), borderColor: palette.primary },
  quickChipMax: { borderColor: alpha(palette.mint, 0.3) },
  quickChipText: { fontSize: 13, fontWeight: '600', color: palette.textDim },
  quickChipTextActive: { color: palette.primary },
  methodCard: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    backgroundColor: palette.surfaceRaised, borderRadius: radius.lg,
    padding: spacing.lg, borderWidth: 1, borderColor: palette.border,
  },
  methodCardActive: { borderColor: palette.primary },
  methodIcon: { width: 40, height: 40, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  methodLabel: { fontSize: 14, fontWeight: '700', color: palette.text },
  methodSub: { fontSize: 11, color: palette.textDim, marginTop: 2 },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: palette.textGhost, alignItems: 'center', justifyContent: 'center' },
  radioActive: { borderColor: palette.primary },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: palette.primary },
  summary: { marginTop: spacing.xl },
  summaryCard: {
    marginHorizontal: spacing.lg, backgroundColor: palette.surfaceRaised,
    borderRadius: radius.lg, padding: spacing.lg,
    borderWidth: 1, borderColor: palette.border,
  },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: spacing.sm },
  summaryLabel: { fontSize: 13, color: palette.textDim },
  summaryValue: { fontSize: 14, fontWeight: '700', color: palette.text },
  divider: { height: 1, backgroundColor: palette.border, marginVertical: spacing.sm },
  warningRow: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: spacing.lg, marginTop: spacing.md,
  },
  warningText: { fontSize: 12, color: palette.danger, fontWeight: '500' },
  withdrawBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm,
    paddingVertical: spacing.lg, borderRadius: radius.lg,
  },
  withdrawBtnText: { fontSize: 16, fontWeight: '700', color: palette.onPrimary },
  successWrap: { alignItems: 'center', paddingHorizontal: spacing.xl },
  successIcon: { width: 80, height: 80, borderRadius: 40, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.xl },
  successTitle: { fontSize: 24, fontWeight: '800', color: palette.text },
  successSub: { fontSize: 14, color: palette.textDim, textAlign: 'center', marginTop: spacing.md, lineHeight: 22 },
  successDetails: {
    width: '100%', backgroundColor: palette.surfaceRaised, borderRadius: radius.lg,
    padding: spacing.lg, marginTop: spacing.xl,
    borderWidth: 1, borderColor: palette.border,
  },
  successRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: spacing.sm },
  successLabel: { fontSize: 13, color: palette.textDim },
  successValue: { fontSize: 13, fontWeight: '700', color: palette.text },
  doneBtn: { paddingHorizontal: 40, paddingVertical: 14, borderRadius: radius.lg },
  addAccount: { color: palette.primary, fontSize: 13, fontWeight: '700' },
  doneBtnText: { fontSize: 16, fontWeight: '700', color: palette.onPrimary },
});
