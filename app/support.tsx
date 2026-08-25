import React, { useState } from 'react';
import {
  View, Text, ScrollView, StyleSheet, TextInput,
  Linking, Dimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { PressableScale } from '@/components/motion';
import { palette, gradients, alpha, radius, spacing } from '@/constants/theme';
import { showToast } from '@/components/Toast';

const { width } = Dimensions.get('window');

type FAQ = { q: string; a: string };

const FAQS: FAQ[] = [
  { q: 'How do I create a campaign?', a: 'Go to Dashboard → tap "Campaign" quick action → fill in details → publish. Your campaign will be visible to matching creators within minutes.' },
  { q: 'How does escrow payment work?', a: 'When you hire a creator, funds are held in escrow. The creator receives payment only after you approve the deliverables. If there\'s a dispute, our team mediates.' },
  { q: 'How do I withdraw earnings?', a: 'Go to Wallet → Withdraw → enter amount → select bank account or UPI. Withdrawals are processed within 1-3 business days.' },
  { q: 'Can I cancel a campaign?', a: 'You can cancel a draft or open campaign anytime. Active campaigns require mutual agreement. Escrow funds are returned minus processing fees.' },
  { q: 'How does creator matching work?', a: 'Search and filters run on what the platform can see: niche, platforms, stated rates, and the record of deals completed here. AI suggestions are drafting help, not a ranking anyone should treat as a verdict.' },
  { q: 'How is my account protected?', a: 'Passwords are hashed with bcrypt and never stored in readable form. You can turn on two-factor authentication, and moving money asks you to re-authenticate even when you are already signed in. Card and bank details go to Cashfree, our payment provider, and are never held by Instilify. You can export or delete everything we hold from Settings.' },
];

export default function SupportScreen() {
  const router = useRouter();
  const [expandedFaq, setExpandedFaq] = useState<number | null>(null);
  const [message, setMessage] = useState('');

  /**
   * Support goes to email, because email is the only channel that exists.
   *
   * Three controls here — Live Chat, five Quick Help cards and this form —
   * all fired the same toast: "Support ticket submitted. We'll respond within
   * 24 hours." Nothing was sent anywhere. There is no support or ticket route
   * on the server, no model, and no client method. A creator with a payment
   * problem would have been waiting on a reply that was never going to come,
   * having been told a time to expect it.
   *
   * The Email button beside it already opened a real mailto:, so the form
   * composes into the same place rather than pretending to be a ticket queue.
   */
  const sendMessage = () => {
    const body = message.trim();
    if (!body) return;
    const url =
      'mailto:support@instilify.com'
      + '?subject=' + encodeURIComponent('Support request')
      + '&body=' + encodeURIComponent(body);
    Linking.openURL(url).catch(() =>
      showToast('error', 'Could not open mail', 'Write to support@instilify.com from your mail app.'),
    );
  };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </PressableScale>
        <Text style={s.headerTitle}>Help & Support</Text>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Contact Card */}
        <View style={s.contactCard}>
          <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.contactGrad}>
            <Ionicons name="headset" size={28} color={palette.onPrimary} />
            <Text style={s.contactTitle}>Need Help?</Text>
            <Text style={s.contactSub}>Email us and we'll get back to you.</Text>
            <View style={s.contactBtns}>
              <PressableScale style={s.contactBtn} onPress={() => Linking.openURL('mailto:support@instilify.com')}>
                <Ionicons name="mail" size={16} color={palette.primary} />
                <Text style={s.contactBtnText}>Email</Text>
              </PressableScale>

            </View>
          </LinearGradient>
        </View>

        {/* Quick Help */}
        <Text style={s.sectionTitle}>Quick Help</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
          {[
            { icon: 'card-outline', label: 'Payments', color: palette.mint, faq: 1 },
            { icon: 'wallet-outline', label: 'Withdrawals', color: palette.brand, faq: 2 },
            { icon: 'rocket-outline', label: 'Campaigns', color: palette.amber, faq: 0 },
            { icon: 'close-circle-outline', label: 'Cancelling', color: palette.textMuted, faq: 3 },
            { icon: 'shield-outline', label: 'Security', color: palette.blue, faq: 5 },
          ].map((item, i) => (
            /* These filed a ticket each. They open the answer they name. */
            <PressableScale onPress={() => setExpandedFaq(item.faq)} key={i} style={s.helpCard}>
              <Ionicons name={item.icon as any} size={22} color={item.color} />
              <Text style={s.helpLabel}>{item.label}</Text>
            </PressableScale>
          ))}
        </ScrollView>

        {/* FAQs */}
        <Text style={s.sectionTitle}>Frequently Asked Questions</Text>
        <View style={{ paddingHorizontal: spacing.lg }}>
          {FAQS.map((faq, i) => (
            <PressableScale
              key={i}
              style={s.faqCard}
              onPress={() => setExpandedFaq(expandedFaq === i ? null : i)}
            >
              <View style={s.faqHeader}>
                <Text style={s.faqQuestion}>{faq.q}</Text>
                <Ionicons
                  name={expandedFaq === i ? 'chevron-up' : 'chevron-down'}
                  size={18}
                  color={palette.textDim}
                />
              </View>
              {expandedFaq === i && (
                <Text style={s.faqAnswer}>{faq.a}</Text>
              )}
            </PressableScale>
          ))}
        </View>

        {/* Contact Form */}
        <Text style={s.sectionTitle}>Send us a message</Text>
        <View style={s.formCard}>
          <TextInput
            value={message}
            onChangeText={setMessage}
            placeholder="Describe your issue..."
            placeholderTextColor={palette.textGhost}
            style={s.textArea}
            multiline
            numberOfLines={4}
            textAlignVertical="top"
          />
          <PressableScale onPress={sendMessage} disabled={!message.trim()}>
            <LinearGradient
              colors={message.trim() ? gradients.brand : [palette.surfaceHigh, palette.surfaceHigh]}
              start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
              style={s.submitBtn}
            >
              <Ionicons name="send" size={16} color={message.trim() ? palette.onPrimary : palette.textGhost} />
              <Text style={[s.submitBtnText, !message.trim() && { color: palette.textGhost }]}>Send Message</Text>
            </LinearGradient>
          </PressableScale>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: spacing.lg, paddingVertical: spacing.md,
  },
  backBtn: { width: 36, height: 36, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text, letterSpacing: -0.3 },
  contactCard: { marginHorizontal: spacing.lg, borderRadius: radius.xl, overflow: 'hidden', marginBottom: spacing.xl },
  contactGrad: { padding: spacing.xl, alignItems: 'center' },
  contactTitle: { fontSize: 20, fontWeight: '800', color: palette.onPrimary, marginTop: spacing.md },
  contactSub: { fontSize: 13, color: 'rgba(255,255,255,0.7)', textAlign: 'center', marginTop: spacing.sm },
  contactBtns: { flexDirection: 'row', gap: spacing.md, marginTop: spacing.lg },
  contactBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: palette.onPrimary, borderRadius: radius.pill,
    paddingHorizontal: spacing.xl, paddingVertical: 10,
  },
  contactBtnText: { fontSize: 13, fontWeight: '700', color: palette.primary },
  sectionTitle: {
    fontSize: 12, fontWeight: '700', color: palette.textDim,
    textTransform: 'uppercase', letterSpacing: 0.8,
    paddingHorizontal: spacing.lg, marginTop: spacing.xl, marginBottom: spacing.md,
  },
  helpCard: {
    width: 100, backgroundColor: palette.surfaceRaised,
    borderRadius: radius.lg, padding: spacing.lg, alignItems: 'center', gap: spacing.sm,
    borderWidth: 1, borderColor: palette.border,
  },
  helpLabel: { fontSize: 11, fontWeight: '600', color: palette.textMuted, textAlign: 'center' },
  faqCard: {
    backgroundColor: palette.surfaceRaised, borderRadius: radius.lg,
    padding: spacing.lg, marginBottom: spacing.sm,
    borderWidth: 1, borderColor: palette.border,
  },
  faqHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  faqQuestion: { fontSize: 14, fontWeight: '600', color: palette.text, flex: 1, marginRight: spacing.md },
  faqAnswer: { fontSize: 13, color: palette.textMuted, lineHeight: 20, marginTop: spacing.md },
  formCard: { paddingHorizontal: spacing.lg },
  textArea: {
    backgroundColor: palette.surfaceRaised, borderRadius: radius.lg,
    padding: spacing.lg, fontSize: 14, color: palette.text,
    borderWidth: 1, borderColor: palette.border, minHeight: 100,
    marginBottom: spacing.md,
  },
  submitBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm,
    paddingVertical: 14, borderRadius: radius.lg,
  },
  submitBtnText: { fontSize: 15, fontWeight: '700', color: palette.onPrimary },
});
