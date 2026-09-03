import React, { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { PressableScale } from '@/components/motion';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Loading } from '@/components/Loading';
import { ReasonPrompt } from '@/components/ReasonPrompt';
import { showToast } from '@/components/Toast';
import { alpha, palette, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';

/**
 * Where a brand should send things.
 *
 * The screen says what happens to the address, because a creator handing
 * over their home address deserves to know: it is encrypted, only the brand
 * on a parcel they accepted can read it, and a parcel already sent keeps
 * its own copy so deleting an address here does not erase where something
 * went.
 */

type Address = {
  id: string;
  name: string;
  line1: string;
  line2: string;
  city: string;
  state: string;
  postalCode: string;
  phone: string;
  country: string;
  isDefault: boolean;
};

const BLANK = {
  name: '', line1: '', line2: '', city: '', state: '', postalCode: '', phone: '',
};

export default function ShippingAddressesScreen() {
  const [rows, setRows] = useState<Address[]>([]);
  const [state, setState] = useState<'loading' | 'ok' | 'failed' | 'unavailable'>('loading');
  const [form, setForm] = useState(BLANK);
  const [adding, setAdding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState<Address | null>(null);

  const load = useCallback(async () => {
    setState('loading');
    try {
      setRows((await api.getShippingAddresses()) as Address[]);
      setState('ok');
    } catch (e) {
      // The server refuses to store an address at all when it has no key for
      // it, rather than writing one in the clear. That is a different thing
      // from a request that failed, and the screen says which.
      setState(e instanceof Error && /not configured/i.test(e.message) ? 'unavailable' : 'failed');
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const complete =
    form.name.trim() && form.line1.trim() && form.city.trim() &&
    form.state.trim() && form.postalCode.trim() && form.phone.trim();

  const save = async () => {
    setSaving(true);
    try {
      await api.addShippingAddress(form);
      showToast('success', 'Saved', 'Brands can send to this once you accept a parcel.');
      setForm(BLANK);
      setAdding(false);
      load();
    } catch (e) {
      showToast('error', 'Not saved', e instanceof Error ? e.message : 'The server refused.');
    } finally { setSaving(false); }
  };

  const makeDefault = async (id: string) => {
    try {
      await api.setDefaultShippingAddress(id);
      load();
    } catch (e) {
      showToast('error', 'Not changed', e instanceof Error ? e.message : 'The server refused.');
    }
  };

  const remove = async () => {
    if (!removing) return;
    try {
      await api.removeShippingAddress(removing.id);
      showToast('success', 'Removed', 'Parcels already sent still show where they went.');
      load();
    } catch (e) {
      showToast('error', 'Not removed', e instanceof Error ? e.message : 'The server refused.');
    } finally { setRemoving(null); }
  };

  if (state === 'loading') {
    return (
      <SafeAreaView style={s.container}>
        <ScreenHeader title="Delivery addresses" />
        <Loading label="Loading your addresses" />
      </SafeAreaView>
    );
  }

  const field = (
    key: keyof typeof BLANK,
    label: string,
    props: { keyboardType?: 'default' | 'phone-pad' | 'number-pad'; optional?: boolean } = {},
  ) => (
    <View key={key}>
      <Text style={s.label}>{label}{props.optional ? ' (optional)' : ''}</Text>
      <TextInput
        style={s.input}
        value={form[key]}
        onChangeText={(v) => setForm((f) => ({ ...f, [key]: v }))}
        keyboardType={props.keyboardType ?? 'default'}
        accessibilityLabel={label}
      />
    </View>
  );

  return (
    <SafeAreaView style={s.container}>
      <ScreenHeader title="Delivery addresses" />
      <ScrollView
        contentContainerStyle={s.body}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={false} onRefresh={load} tintColor={palette.textDim} />}>

        {state === 'unavailable' ? (
          <View style={s.warn}>
            <Text style={s.warnTitle}>Not available on this server</Text>
            <Text style={s.warnBody}>
              Addresses are stored encrypted, and this server has no key configured for them. It
              refuses to keep one rather than storing it unprotected.
            </Text>
          </View>
        ) : state === 'failed' ? (
          <View style={s.card}>
            <Text style={s.cardBody}>Your addresses did not load.</Text>
          </View>
        ) : (
          <>
            {rows.map((a) => (
              <View key={a.id} style={s.row}>
                <View style={s.rowTop}>
                  <View style={{ flex: 1 }}>
                    <Text style={s.name}>{a.name}</Text>
                    <Text style={s.lines}>
                      {[a.line1, a.line2, a.city, a.state, a.postalCode].filter(Boolean).join(', ')}
                    </Text>
                    <Text style={s.phone}>{a.phone}</Text>
                  </View>
                  {a.isDefault ? (
                    <View style={s.defaultBadge}>
                      <Text style={s.defaultText}>Default</Text>
                    </View>
                  ) : null}
                </View>
                <View style={s.rowActions}>
                  {!a.isDefault ? (
                    <PressableScale
                      style={s.action}
                      accessibilityRole="button"
                      accessibilityLabel={`Use ${a.line1} as your default address`}
                      onPress={() => makeDefault(a.id)}>
                      <Text style={s.actionText}>Make default</Text>
                    </PressableScale>
                  ) : null}
                  <PressableScale
                    style={s.action}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${a.line1}, ${a.city}`}
                    onPress={() => setRemoving(a)}>
                    <Text style={[s.actionText, { color: palette.danger }]}>Remove</Text>
                  </PressableScale>
                </View>
              </View>
            ))}

            {!adding ? (
              <PressableScale
                style={s.add}
                accessibilityRole="button"
                accessibilityLabel="Add a delivery address"
                onPress={() => setAdding(true)}>
                <Ionicons name="add" size={18} color={palette.primary} />
                <Text style={s.addText}>Add an address</Text>
              </PressableScale>
            ) : (
              <View style={s.form}>
                {field('name', 'Who it is for')}
                {field('line1', 'Address')}
                {field('line2', 'Flat, floor, landmark', { optional: true })}
                {field('city', 'City')}
                {field('state', 'State')}
                {field('postalCode', 'PIN code', { keyboardType: 'number-pad' })}
                {field('phone', 'Phone for the courier', { keyboardType: 'phone-pad' })}

                <View style={s.formActions}>
                  <PressableScale
                    style={s.secondary}
                    accessibilityRole="button"
                    accessibilityLabel="Cancel adding an address"
                    onPress={() => { setAdding(false); setForm(BLANK); }}>
                    <Text style={s.secondaryText}>Cancel</Text>
                  </PressableScale>
                  <PressableScale
                    style={[s.primary, (!complete || saving) && s.primaryOff]}
                    disabled={!complete || saving}
                    accessibilityRole="button"
                    accessibilityLabel={
                      complete ? 'Save this address' : 'Save — every field except the second line is needed'
                    }
                    onPress={save}>
                    <Text style={s.primaryText}>{saving ? 'Saving…' : 'Save'}</Text>
                  </PressableScale>
                </View>
              </View>
            )}

            <Text style={s.footnote}>
              Your address is stored encrypted and is shown only to a brand you have accepted a
              parcel from. A parcel already sent keeps its own copy, so removing an address here
              never changes where something was delivered.
            </Text>
          </>
        )}
      </ScrollView>

      <ReasonPrompt
        visible={removing !== null}
        title="Remove this address?"
        description="Parcels already on their way keep their own copy of where they are going, so nothing in transit is affected."
        placeholder="Not needed — leave blank"
        confirmLabel="Remove"
        destructive
        minLength={0}
        onSubmit={remove}
        onCancel={() => setRemoving(null)}
      />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  body: { padding: spacing.lg, paddingBottom: spacing.xxl * 2, gap: spacing.sm },
  row: { padding: spacing.lg, borderRadius: radius.lg, backgroundColor: palette.surface, gap: spacing.sm },
  rowTop: { flexDirection: 'row', gap: spacing.sm },
  name: { color: palette.text, fontSize: 15.5, fontWeight: '700' },
  lines: { color: palette.textMuted, fontSize: 13.5, lineHeight: 20, marginTop: 3 },
  phone: { color: palette.textDim, fontSize: 12.5, marginTop: 2 },
  defaultBadge: { paddingHorizontal: spacing.sm, paddingVertical: 4, borderRadius: radius.pill,
                  backgroundColor: alpha(palette.mint, 0.15), alignSelf: 'flex-start' },
  defaultText: { color: palette.mint, fontSize: 11, fontWeight: '800' },
  rowActions: { flexDirection: 'row', gap: spacing.sm },
  action: { minHeight: 44, paddingHorizontal: spacing.md, borderRadius: radius.sm,
            justifyContent: 'center', backgroundColor: palette.surfaceHigh },
  actionText: { color: palette.text, fontSize: 13, fontWeight: '700' },
  add: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
         minHeight: 52, borderRadius: radius.md, backgroundColor: alpha(palette.primary, 0.12) },
  addText: { color: palette.primary, fontSize: 14.5, fontWeight: '700' },
  form: { gap: spacing.xs, padding: spacing.lg, borderRadius: radius.lg, backgroundColor: palette.surface },
  label: { color: palette.textDim, fontSize: 12, fontWeight: '700', marginTop: spacing.sm,
           marginBottom: 4 },
  input: { backgroundColor: palette.surfaceHigh, borderRadius: radius.md,
           paddingHorizontal: spacing.md, minHeight: 48, color: palette.text, fontSize: 15 },
  formActions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.lg },
  primary: { flex: 1, minHeight: 48, borderRadius: radius.md, alignItems: 'center',
             justifyContent: 'center', backgroundColor: palette.primary },
  primaryOff: { backgroundColor: palette.surfaceHigh },
  primaryText: { color: palette.onPrimary, fontWeight: '700', fontSize: 15 },
  secondary: { minWidth: 96, minHeight: 48, borderRadius: radius.md, alignItems: 'center',
               justifyContent: 'center', backgroundColor: palette.surfaceHigh },
  secondaryText: { color: palette.text, fontWeight: '600', fontSize: 15 },
  warn: { padding: spacing.lg, borderRadius: radius.lg, backgroundColor: alpha(palette.amber, 0.08),
          borderWidth: 1, borderColor: alpha(palette.amber, 0.3) },
  warnTitle: { color: palette.amber, fontSize: 15, fontWeight: '700' },
  warnBody: { color: palette.textMuted, fontSize: 13.5, lineHeight: 20, marginTop: 4 },
  card: { padding: spacing.lg, borderRadius: radius.lg, backgroundColor: palette.surface },
  cardBody: { color: palette.textMuted, fontSize: 13.5, lineHeight: 20 },
  footnote: { color: palette.textMuted, fontSize: 12.5, lineHeight: 19, marginTop: spacing.lg },
});
