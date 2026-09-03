import React, { useState } from 'react';
import { Platform, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { PressableScale } from '@/components/motion';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Loading } from '@/components/Loading';
import { showToast } from '@/components/Toast';
import { alpha, palette, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import { shortDate } from '@/lib/dates';
import { useRole } from '@/lib/useRole';
import { useServerData } from '@/lib/useServerData';
import {
  canRenew,
  exclusivityLine,
  licenceState,
  licenceSummary,
  SCOPE_MEANS,
  type Licence,
  type LicenceScope,
} from '@/lib/licence';

/**
 * What the brand may do with what the creator made.
 *
 * `Offer.usageRights` was a free-text sentence — a legal term stored in a
 * form that cannot be queried, cannot expire and cannot be renewed. The
 * server replaced it with a real model months ago and nothing in the app
 * could reach it: four endpoints, a scheduler that expires terms, and no
 * screen.
 *
 * The screen is built around one fact that surprises people: the clock
 * starts when the post goes live, not when the deal is signed. So
 * publications come first, and a licence with nothing published says so
 * rather than showing a countdown that has not begun.
 */

type Publication = { id: string; platform: string; url: string; publishedAt: string };
type Outcome = { id: string; capturedAt: string; window: string; views: number | null };
type ContentItem = {
  id: string;
  title: string | null;
  type: string | null;
  publications: Publication[];
  licences: Licence[];
  outcomes: Outcome[];
};

const SCOPES: LicenceScope[] = ['ORGANIC', 'BOOST', 'WHITELIST', 'BUYOUT'];

const STATE_COLOUR: Record<string, string> = {
  live: palette.mint,
  expired: palette.textDim,
  'not-started': palette.amber,
};

export default function ContentRightsScreen() {
  const { campaignId } = useLocalSearchParams<{ campaignId?: string }>();
  const { isBrand } = useRole();

  const [granting, setGranting] = useState<string | null>(null);
  const [scope, setScope] = useState<LicenceScope>('ORGANIC');
  const [days, setDays] = useState('30');
  const [territory, setTerritory] = useState('IN');
  const [renewable, setRenewable] = useState(false);
  const [busy, setBusy] = useState(false);

  const { data, source, loaded, reload } = useServerData(
    () => api.getCampaignContent(String(campaignId)) as Promise<ContentItem[]>,
    [] as ContentItem[],
    [campaignId],
  );

  /**
   * Blank, a term, or a mistake — and the three are not two.
   *
   * Blank deliberately means no end date. An unreadable entry must not be
   * folded into that: the first draft of this spread `{}` whenever the number
   * failed to parse, so typing "3o" instead of "30" granted the brand
   * perpetual rights to someone's face. A typo has to be refused, not
   * generously reinterpreted as the most expensive option on the screen.
   */
  const term: { kind: 'none' } | { kind: 'days'; days: number } | { kind: 'invalid' } =
    days.trim() === ''
      ? { kind: 'none' }
      : /^\d+$/.test(days.trim()) && Number(days) > 0 && Number(days) <= 3650
        ? { kind: 'days', days: Number(days) }
        : { kind: 'invalid' };

  const grant = async (contentId: string) => {
    if (term.kind === 'invalid') return;
    setBusy(true);
    try {
      await api.grantLicence(contentId, {
        scope,
        territory: territory.trim() || 'IN',
        ...(term.kind === 'days' ? { durationDays: term.days } : {}),
        renewable,
      });
      showToast('success', 'Rights recorded', SCOPE_MEANS[scope].label);
      setGranting(null);
      reload();
    } catch (e) {
      showToast('error', 'Not recorded', e instanceof Error ? e.message : 'The server refused.');
    } finally {
      setBusy(false);
    }
  };

  const renew = async (licenceId: string) => {
    setBusy(true);
    try {
      await api.renewLicence(licenceId, 30);
      showToast('success', 'Extended', 'A new term was added. The old one is kept as it was.');
      reload();
    } catch (e) {
      showToast('error', 'Not extended', e instanceof Error ? e.message : 'The server refused.');
    } finally {
      setBusy(false);
    }
  };

  if (!campaignId) {
    return (
      <SafeAreaView style={s.container}>
        <ScreenHeader title="Content rights" />
        <View style={s.body}>
          <View style={s.card}><Text style={s.cardBody}>Open this from a campaign.</Text></View>
        </View>
      </SafeAreaView>
    );
  }

  if (source === 'loading') {
    return (
      <SafeAreaView style={s.container}>
        <ScreenHeader title="Content rights" />
        <Loading label="Loading the content on this campaign" />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={s.container}>
      <ScreenHeader title="Content rights" />
      <ScrollView
        contentContainerStyle={s.body}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={false} onRefresh={reload} tintColor={palette.textDim} />}>

        {!loaded ? (
          <View style={s.card}>
            <Text style={s.cardTitle}>Nothing loaded</Text>
            <Text style={s.cardBody}>
              {source === 'expired'
                ? 'Sign in again to see the content on this campaign.'
                : 'Could not reach the server. An empty list here would not mean there is no content.'}
            </Text>
          </View>
        ) : data.length === 0 ? (
          <View style={s.card}>
            <Text style={s.cardTitle}>Nothing delivered yet</Text>
            <Text style={s.cardBody}>
              Rights are agreed against a piece of content. Once the creator delivers something,
              it appears here.
            </Text>
          </View>
        ) : (
          data.map((item) => {
            const published = item.publications.length > 0;
            return (
              <View key={item.id} style={s.item}>
                <Text style={s.itemTitle}>{item.title || 'Untitled'}</Text>

                {/* Publications first, because they start every clock below. */}
                {published ? (
                  item.publications.map((p) => (
                    <Text key={p.id} style={s.pub} numberOfLines={1}>
                      Live on {p.platform.toLowerCase()} since {shortDate(p.publishedAt)}
                    </Text>
                  ))
                ) : (
                  <Text style={s.pubNone}>
                    Not published yet. Any term agreed now begins the day it goes live, not today.
                  </Text>
                )}

                {item.licences.length === 0 ? (
                  <Text style={s.none}>No usage rights agreed. The brand may reshare nothing.</Text>
                ) : (
                  item.licences.map((l) => {
                    const st = licenceState(l);
                    const excl = exclusivityLine(l);
                    const renewal = canRenew(l);
                    return (
                      <View key={l.id} style={s.licence}>
                        <View style={s.licenceTop}>
                          <View style={[s.dot, { backgroundColor: STATE_COLOUR[st.state] }]} />
                          <Text style={s.scope}>{SCOPE_MEANS[l.scope].label}</Text>
                          {l.renewedFromId ? <Text style={s.renewalTag}>renewal</Text> : null}
                        </View>
                        <Text style={s.means}>{SCOPE_MEANS[l.scope].means}</Text>
                        <Text style={[s.summary, { color: STATE_COLOUR[st.state] }]}>
                          {licenceSummary(l)}
                        </Text>
                        {excl ? <Text style={s.excl}>{excl}</Text> : null}

                        {isBrand ? (
                          <PressableScale
                            style={[s.small, !renewal.can && s.smallOff]}
                            disabled={!renewal.can || busy}
                            accessibilityRole="button"
                            accessibilityLabel={
                              renewal.can ? 'Extend these rights by 30 days' : `Cannot extend — ${renewal.why}`
                            }
                            onPress={() => renew(l.id)}>
                            <Text style={[s.smallText, !renewal.can && s.smallTextOff]}>
                              {renewal.can ? 'Extend 30 days' : 'Not renewable'}
                            </Text>
                          </PressableScale>
                        ) : null}
                        {isBrand && !renewal.can ? <Text style={s.why}>{renewal.why}</Text> : null}
                      </View>
                    );
                  })
                )}

                {/* Only the brand grants this: they are the party acquiring the
                    rights, and a creator writing their own terms after the fact
                    would be rewriting the deal. The server refuses it too. */}
                {isBrand ? (
                  granting === item.id ? (
                    <View style={s.form}>
                      <Text style={s.label}>What may the brand do?</Text>
                      {SCOPES.map((sc) => (
                        <PressableScale
                          key={sc}
                          style={[s.option, scope === sc && s.optionOn]}
                          accessibilityRole="radio"
                          accessibilityState={{ selected: scope === sc }}
                          {...(Platform.OS === 'web'
                            ? { role: 'radio', 'aria-checked': scope === sc }
                            : null)}
                          accessibilityLabel={`${SCOPE_MEANS[sc].label}. ${SCOPE_MEANS[sc].means}`}
                          onPress={() => setScope(sc)}>
                          <Text style={[s.optionLabel, scope === sc && s.optionLabelOn]}>
                            {SCOPE_MEANS[sc].label}
                          </Text>
                          <Text style={s.optionMeans}>{SCOPE_MEANS[sc].means}</Text>
                        </PressableScale>
                      ))}

                      <Text style={s.label}>For how long</Text>
                      <View style={s.row}>
                        <TextInput
                          style={[s.input, s.short]}
                          value={days}
                          onChangeText={setDays}
                          keyboardType="number-pad"
                          placeholder="30"
                          placeholderTextColor={palette.textGhost}
                          accessibilityLabel="Licence term in days. Leave blank for no end date."
                        />
                        <Text style={[s.suffix, term.kind === 'invalid' && s.suffixBad]}>
                          {term.kind === 'none'
                            ? 'blank means no end date'
                            : term.kind === 'invalid'
                              ? 'Whole days only, 1 to 3650. Blank for no end date.'
                              : 'days from the post going live'}
                        </Text>
                      </View>

                      <Text style={s.label}>Where</Text>
                      <TextInput
                        style={s.input}
                        value={territory}
                        onChangeText={setTerritory}
                        placeholder="IN"
                        placeholderTextColor={palette.textGhost}
                        accessibilityLabel="Territory these rights apply in"
                      />

                      <PressableScale
                        style={s.checkRow}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: renewable }}
                        {...(Platform.OS === 'web'
                          ? { role: 'checkbox', 'aria-checked': renewable }
                          : null)}
                        accessibilityLabel="Allow the brand to extend this term later"
                        onPress={() => setRenewable((v) => !v)}>
                        <Ionicons
                          name={renewable ? 'checkbox' : 'square-outline'}
                          size={20}
                          color={renewable ? palette.primary : palette.textDim}
                        />
                        <Text style={s.checkText}>
                          The brand may extend this later. Without it, more time is a new agreement.
                        </Text>
                      </PressableScale>

                      <View style={s.actions}>
                        <PressableScale
                          style={s.secondary}
                          accessibilityRole="button"
                          accessibilityLabel="Cancel"
                          onPress={() => setGranting(null)}>
                          <Text style={s.secondaryText}>Cancel</Text>
                        </PressableScale>
                        <PressableScale
                          style={[s.primary, (busy || term.kind === 'invalid') && s.primaryOff]}
                          disabled={busy || term.kind === 'invalid'}
                          accessibilityRole="button"
                          accessibilityLabel={
                            term.kind === 'invalid'
                              ? 'Record rights — the term is not a number of days'
                              : term.kind === 'none'
                                ? `Record ${SCOPE_MEANS[scope].label} with no end date`
                                : `Record ${SCOPE_MEANS[scope].label} for ${term.days} days`
                          }
                          onPress={() => grant(item.id)}>
                          <Text style={s.primaryText}>{busy ? 'Recording…' : 'Record rights'}</Text>
                        </PressableScale>
                      </View>
                    </View>
                  ) : (
                    <PressableScale
                      style={s.add}
                      accessibilityRole="button"
                      accessibilityLabel={`Agree usage rights for ${item.title || 'this content'}`}
                      onPress={() => setGranting(item.id)}>
                      <Ionicons name="add" size={16} color={palette.primary} />
                      <Text style={s.addText}>Agree usage rights</Text>
                    </PressableScale>
                  )
                ) : null}
              </View>
            );
          })
        )}

        <Text style={s.footnote}>
          A term runs from the day the post goes live, not the day it is agreed. Extending one adds
          a new term beside it rather than editing the old — what was agreed at the time stays
          readable, which is the only reason any of this is worth recording.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  body: { padding: spacing.lg, paddingBottom: spacing.xxl * 2, gap: spacing.sm },
  item: { padding: spacing.lg, borderRadius: radius.lg, backgroundColor: palette.surface, gap: spacing.sm },
  itemTitle: { color: palette.text, fontSize: 15.5, fontWeight: '700' },
  pub: { color: palette.textMuted, fontSize: 12.5 },
  pubNone: { color: palette.amber, fontSize: 12.5, lineHeight: 18 },
  none: { color: palette.textMuted, fontSize: 13, lineHeight: 19 },
  licence: { padding: spacing.md, borderRadius: radius.md, backgroundColor: palette.surfaceHigh, gap: 4 },
  licenceTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  dot: { width: 8, height: 8, borderRadius: 4 },
  scope: { color: palette.text, fontSize: 14, fontWeight: '700', flex: 1 },
  renewalTag: { color: palette.textDim, fontSize: 11, fontWeight: '700', textTransform: 'uppercase' },
  means: { color: palette.textMuted, fontSize: 12.5, lineHeight: 18 },
  summary: { fontSize: 13, fontWeight: '600', marginTop: 2 },
  excl: { color: palette.amber, fontSize: 12.5, lineHeight: 18 },
  why: { color: palette.textMuted, fontSize: 11.5, lineHeight: 16 },
  small: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.md,
           borderRadius: radius.sm, backgroundColor: alpha(palette.primary, 0.12), marginTop: 6 },
  smallOff: { backgroundColor: 'transparent' },
  smallText: { color: palette.primary, fontSize: 13, fontWeight: '700' },
  smallTextOff: { color: palette.textDim },
  add: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 48,
         borderRadius: radius.md, backgroundColor: alpha(palette.primary, 0.1) },
  addText: { color: palette.primary, fontSize: 14, fontWeight: '700' },
  form: { gap: spacing.xs, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: palette.border },
  label: { color: palette.textDim, fontSize: 12, fontWeight: '700', letterSpacing: 0.5,
           textTransform: 'uppercase', marginTop: spacing.md },
  option: { padding: spacing.md, borderRadius: radius.md, backgroundColor: palette.surfaceHigh,
            borderWidth: 1, borderColor: 'transparent', marginTop: spacing.xs },
  optionOn: { borderColor: palette.primary, backgroundColor: alpha(palette.primary, 0.08) },
  optionLabel: { color: palette.text, fontSize: 14, fontWeight: '700' },
  optionLabelOn: { color: palette.primary },
  optionMeans: { color: palette.textMuted, fontSize: 12, lineHeight: 17, marginTop: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  input: { backgroundColor: palette.surfaceHigh, borderRadius: radius.md, paddingHorizontal: spacing.md,
           minHeight: 48, color: palette.text, fontSize: 15 },
  short: { width: 100, fontVariant: ['tabular-nums'] },
  suffix: { color: palette.textMuted, fontSize: 12.5, flex: 1 },
  suffixBad: { color: palette.danger },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 48, marginTop: spacing.sm },
  checkText: { color: palette.textMuted, fontSize: 12.5, lineHeight: 18, flex: 1 },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
  primary: { flex: 1, minHeight: 48, borderRadius: radius.md, alignItems: 'center',
             justifyContent: 'center', backgroundColor: palette.primary },
  primaryOff: { backgroundColor: palette.surfaceHigh },
  primaryText: { color: palette.onPrimary, fontWeight: '700', fontSize: 15 },
  secondary: { minHeight: 48, minWidth: 96, borderRadius: radius.md, alignItems: 'center',
               justifyContent: 'center', backgroundColor: palette.surfaceHigh, paddingHorizontal: spacing.lg },
  secondaryText: { color: palette.text, fontWeight: '600', fontSize: 15 },
  card: { padding: spacing.lg, borderRadius: radius.lg, backgroundColor: palette.surface },
  cardTitle: { color: palette.text, fontSize: 15, fontWeight: '700' },
  cardBody: { color: palette.textMuted, fontSize: 13.5, lineHeight: 20, marginTop: 4 },
  footnote: { color: palette.textMuted, fontSize: 12.5, lineHeight: 19, marginTop: spacing.xl },
});
