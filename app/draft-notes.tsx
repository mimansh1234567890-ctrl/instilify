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
import { useServerData } from '@/lib/useServerData';

/**
 * Notes against a moment in a draft.
 *
 * `reviewComments` is one string for a whole version, which works for "not
 * quite" and fails for the review a brand actually gives: "the logo is cut
 * off at 0:14, and the price is wrong at 0:31". Those are two problems in two
 * places, and one paragraph makes the creator find them again by scrubbing.
 *
 * The list is ordered by the server for whoever has to act on it — unresolved
 * first, then forward through the piece — so a creator moves through their own
 * file once instead of replaying the reviewer's train of thought.
 */

type Comment = {
  id: string;
  atSeconds: number | null;
  body: string;
  createdAt: string;
  resolvedAt: string | null;
  author: { id: string; name: string; handle: string } | null;
  resolvedBy: { id: string; name: string } | null;
};

/** Matches the server's own formatting, so the same note reads the same on both. */
function stamp(seconds: number | null): string {
  if (seconds === null) return 'Whole piece';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

export default function DraftNotesScreen() {
  const { deliverableId } = useLocalSearchParams<{ deliverableId?: string }>();
  const [at, setAt] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);

  const { data, source, loaded, reload } = useServerData(
    () => api.getDeliverableComments(String(deliverableId)) as Promise<Comment[]>,
    [] as Comment[],
    [deliverableId],
  );

  const send = async () => {
    if (!body.trim()) return;
    setBusy(true);
    try {
      await api.addDeliverableComment(String(deliverableId), body.trim(), at.trim() || undefined);
      setAt('');
      setBody('');
      reload();
    } catch (e) {
      // The server's message names the problem — "Minutes and seconds go up to
      // 59" — and is more useful than anything this screen could invent.
      showToast('error', 'Not added', e instanceof Error ? e.message : 'The server refused.');
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (c: Comment) => {
    try {
      await api.resolveDeliverableComment(c.id, c.resolvedAt === null);
      reload();
    } catch (e) {
      showToast('error', 'Not changed', e instanceof Error ? e.message : 'The server refused.');
    }
  };

  if (!deliverableId) {
    return (
      <SafeAreaView style={s.container}>
        <ScreenHeader title="Notes" />
        <View style={s.body}>
          <View style={s.card}><Text style={s.cardBody}>Open this from a draft.</Text></View>
        </View>
      </SafeAreaView>
    );
  }

  if (source === 'loading') {
    return (
      <SafeAreaView style={s.container}>
        <ScreenHeader title="Notes" />
        <Loading label="Loading the notes on this draft" />
      </SafeAreaView>
    );
  }

  const open = data.filter((c) => c.resolvedAt === null).length;

  return (
    <SafeAreaView style={s.container}>
      <ScreenHeader title="Notes" />
      <ScrollView
        contentContainerStyle={s.body}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={false} onRefresh={reload} tintColor={palette.textDim} />}>

        {!loaded ? (
          <View style={s.card}>
            <Text style={s.cardTitle}>Nothing loaded</Text>
            <Text style={s.cardBody}>
              {source === 'expired'
                ? 'Sign in again to see the notes on this draft.'
                : 'Could not reach the server. An empty list here would not mean there are none.'}
            </Text>
          </View>
        ) : (
          <>
            <Text style={s.count} accessibilityLiveRegion="polite"
              {...(Platform.OS === 'web' ? { role: 'status' } : null)}>
              {data.length === 0
                ? 'No notes on this draft yet.'
                : open === 0
                  ? `All ${data.length} done.`
                  : `${open} still to do, of ${data.length}.`}
            </Text>

            {data.map((c) => {
              const done = c.resolvedAt !== null;
              return (
                <View key={c.id} style={[s.note, done && s.noteDone]}>
                  <PressableScale
                    style={s.check}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: done }}
                    {...(Platform.OS === 'web' ? { role: 'checkbox', 'aria-checked': done } : null)}
                    accessibilityLabel={
                      done
                        ? `Mark "${c.body.slice(0, 40)}" as still to do`
                        : `Mark "${c.body.slice(0, 40)}" as done`
                    }
                    onPress={() => toggle(c)}>
                    <Ionicons
                      name={done ? 'checkbox' : 'square-outline'}
                      size={22}
                      color={done ? palette.mint : palette.textDim}
                    />
                  </PressableScale>

                  <View style={{ flex: 1 }}>
                    <View style={s.noteTop}>
                      <Text style={[s.stamp, c.atSeconds === null && s.stampWhole]}>
                        {stamp(c.atSeconds)}
                      </Text>
                      <Text style={s.author}>{c.author?.name ?? 'Someone'}</Text>
                    </View>
                    <Text style={[s.noteBody, done && s.noteBodyDone]}>{c.body}</Text>
                    {done && c.resolvedBy ? (
                      <Text style={s.doneBy}>Marked done by {c.resolvedBy.name}</Text>
                    ) : null}
                  </View>
                </View>
              );
            })}
          </>
        )}

        <Text style={s.section}>Add a note</Text>
        <View style={s.row}>
          <TextInput
            style={[s.input, s.stampInput]}
            value={at}
            onChangeText={setAt}
            placeholder="0:14"
            placeholderTextColor={palette.textGhost}
            accessibilityLabel="Timestamp, like 0:14. Leave blank if the note is about the whole piece."
          />
          <Text style={s.suffix}>
            {at.trim() ? 'into the piece' : 'blank means the whole piece'}
          </Text>
        </View>
        <TextInput
          style={[s.input, s.multiline]}
          value={body}
          onChangeText={setBody}
          multiline
          placeholder="What needs to change?"
          placeholderTextColor={palette.textGhost}
          accessibilityLabel="The note"
        />
        <PressableScale
          style={[s.primary, (!body.trim() || busy) && s.primaryOff]}
          disabled={!body.trim() || busy}
          accessibilityRole="button"
          accessibilityLabel={body.trim() ? 'Add this note' : 'Add note — write something first'}
          onPress={send}>
          <Text style={s.primaryText}>{busy ? 'Adding…' : 'Add note'}</Text>
        </PressableScale>

        <Text style={s.footnote}>
          Notes stay with the version they were left on, so feedback about v1 does not follow the
          creator onto v2 still marked outstanding. A note marked done is kept rather than deleted —
          it is what explains why the next version differs from the last.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  body: { padding: spacing.lg, paddingBottom: spacing.xxl * 2, gap: spacing.sm },
  count: { color: palette.textMuted, fontSize: 13, marginBottom: spacing.xs },
  note: { flexDirection: 'row', gap: spacing.sm, padding: spacing.md, borderRadius: radius.md,
          backgroundColor: palette.surface },
  noteDone: { backgroundColor: palette.surfaceHigh },
  check: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  noteTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: 2 },
  stamp: { color: palette.primary, fontSize: 13, fontWeight: '800', fontVariant: ['tabular-nums'] },
  stampWhole: { color: palette.textDim, fontWeight: '700' },
  author: { color: palette.textMuted, fontSize: 12 },
  noteBody: { color: palette.text, fontSize: 14, lineHeight: 20 },
  noteBodyDone: { color: palette.textMuted, textDecorationLine: 'line-through' },
  doneBy: { color: palette.textDim, fontSize: 11.5, marginTop: 3 },
  section: { color: palette.textDim, fontSize: 12, fontWeight: '700', letterSpacing: 0.6,
             textTransform: 'uppercase', marginTop: spacing.xl, marginBottom: spacing.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  input: { backgroundColor: palette.surfaceHigh, borderRadius: radius.md, paddingHorizontal: spacing.md,
           minHeight: 48, color: palette.text, fontSize: 15 },
  stampInput: { width: 100, fontVariant: ['tabular-nums'] },
  suffix: { color: palette.textMuted, fontSize: 12.5, flex: 1 },
  multiline: { minHeight: 88, paddingTop: spacing.md, textAlignVertical: 'top', marginTop: spacing.xs },
  primary: { minHeight: 48, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center',
             backgroundColor: palette.primary, marginTop: spacing.sm },
  primaryOff: { backgroundColor: palette.surfaceHigh },
  primaryText: { color: palette.onPrimary, fontWeight: '700', fontSize: 15 },
  card: { padding: spacing.lg, borderRadius: radius.lg, backgroundColor: palette.surface },
  cardTitle: { color: palette.text, fontSize: 15, fontWeight: '700' },
  cardBody: { color: palette.textMuted, fontSize: 13.5, lineHeight: 20, marginTop: 4 },
  footnote: { color: palette.textMuted, fontSize: 12.5, lineHeight: 19, marginTop: spacing.xl },
});
