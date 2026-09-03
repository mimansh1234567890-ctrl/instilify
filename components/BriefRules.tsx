import React, { useState } from 'react';
import { Platform, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { PressableScale } from '@/components/motion';
import { alpha, palette, radius, spacing } from '@/constants/theme';

/**
 * The do's and don'ts on a brief.
 *
 * `Campaign.dos` and `Campaign.donts` have been columns the whole time, the
 * DTO accepts them and the service writes them — and nothing collected them
 * and nothing showed them. So a brand could not say "mention the code in the
 * first ten seconds" or "don't call it sponsored in the caption", and every
 * one of those arrived as a revision instead.
 *
 * Two lists rather than one paragraph, because they are read at different
 * moments: a creator checks the don'ts before publishing and the do's while
 * scripting, and a paragraph makes them re-read the whole thing for both.
 */

export function BriefRules({
  dos,
  donts,
  onChange,
}: {
  dos: string[];
  donts: string[];
  /** Omitted for a creator: they read these, they do not write them. */
  onChange?: (next: { dos: string[]; donts: string[] }) => void;
}) {
  const [draftDo, setDraftDo] = useState('');
  const [draftDont, setDraftDont] = useState('');
  const editable = onChange !== undefined;

  const add = (kind: 'dos' | 'donts', value: string) => {
    const t = value.trim();
    if (!t || !onChange) return;
    // A rule repeated is a rule the creator reads twice and follows once.
    const current = kind === 'dos' ? dos : donts;
    if (current.some((r) => r.toLowerCase() === t.toLowerCase())) return;
    onChange(kind === 'dos' ? { dos: [...dos, t], donts } : { dos, donts: [...donts, t] });
    if (kind === 'dos') setDraftDo('');
    else setDraftDont('');
  };

  const remove = (kind: 'dos' | 'donts', index: number) => {
    if (!onChange) return;
    const next = (kind === 'dos' ? dos : donts).filter((_, i) => i !== index);
    onChange(kind === 'dos' ? { dos: next, donts } : { dos, donts: next });
  };

  const list = (
    kind: 'dos' | 'donts',
    items: string[],
    draft: string,
    setDraft: (v: string) => void,
  ) => {
    const isDo = kind === 'dos';
    const colour = isDo ? palette.mint : palette.danger;
    const label = isDo ? 'Do' : 'Don’t';

    return (
      <View style={s.block}>
        <Text style={s.heading}>{isDo ? 'Do' : 'Don’t'}</Text>

        {items.length === 0 && !editable ? (
          <Text style={s.none}>
            {isDo ? 'Nothing specific asked for.' : 'Nothing ruled out.'}
          </Text>
        ) : null}

        {items.map((rule, i) => (
          <View key={`${kind}-${i}`} style={s.rule}>
            <Ionicons
              name={isDo ? 'checkmark-circle' : 'close-circle'}
              size={17}
              color={colour}
            />
            <Text style={s.ruleText}>{rule}</Text>
            {editable ? (
              <PressableScale
                style={s.remove}
                accessibilityRole="button"
                accessibilityLabel={`Remove "${rule}"`}
                onPress={() => remove(kind, i)}>
                <Ionicons name="close" size={16} color={palette.textDim} />
              </PressableScale>
            ) : null}
          </View>
        ))}

        {editable ? (
          <View style={s.addRow}>
            <TextInput
              style={s.input}
              value={draft}
              onChangeText={setDraft}
              placeholder={
                isDo ? 'Mention the code in the first 10 seconds' : 'Say “sponsored” in the caption'
              }
              placeholderTextColor={palette.textGhost}
              onSubmitEditing={() => add(kind, draft)}
              returnKeyType="done"
              accessibilityLabel={`Add a ${label.toLowerCase()} rule`}
            />
            <PressableScale
              style={[s.add, !draft.trim() && s.addOff]}
              disabled={!draft.trim()}
              accessibilityRole="button"
              accessibilityLabel={
                draft.trim() ? `Add "${draft.trim()}"` : `Add a ${label.toLowerCase()} — write it first`
              }
              onPress={() => add(kind, draft)}>
              <Ionicons name="add" size={20} color={draft.trim() ? palette.primary : palette.textDim} />
            </PressableScale>
          </View>
        ) : null}
      </View>
    );
  };

  // A creator with nothing to read should be told that, once, rather than
  // shown two empty headings.
  if (!editable && dos.length === 0 && donts.length === 0) {
    return (
      <Text style={s.none} {...(Platform.OS === 'web' ? { role: 'note' } : null)}>
        The brand set no do’s or don’ts on this brief.
      </Text>
    );
  }

  return (
    <View style={s.wrap}>
      {list('dos', dos, draftDo, setDraftDo)}
      {list('donts', donts, draftDont, setDraftDont)}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { gap: spacing.lg },
  block: { gap: spacing.xs },
  heading: { color: palette.textDim, fontSize: 12, fontWeight: '700', letterSpacing: 0.5,
             textTransform: 'uppercase' },
  none: { color: palette.textMuted, fontSize: 13, lineHeight: 19 },
  rule: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44,
          paddingHorizontal: spacing.md, borderRadius: radius.md, backgroundColor: palette.surface },
  ruleText: { color: palette.text, fontSize: 14, lineHeight: 20, flex: 1 },
  remove: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.xs },
  input: { flex: 1, backgroundColor: palette.surfaceHigh, borderRadius: radius.md,
           paddingHorizontal: spacing.md, minHeight: 48, color: palette.text, fontSize: 14.5 },
  add: { width: 48, height: 48, borderRadius: radius.md, alignItems: 'center',
         justifyContent: 'center', backgroundColor: alpha(palette.primary, 0.12) },
  addOff: { backgroundColor: palette.surfaceHigh },
});
