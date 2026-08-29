import React, { useState } from 'react';
import { View, Text, ScrollView, StyleSheet, Dimensions, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { PressableScale } from '@/components/motion';
import { palette, alpha, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import Toast from 'react-native-toast-message';
import { useFocusEffect } from 'expo-router';
import { showToast } from '@/components/Toast';

const { width } = Dimensions.get('window');

function MediaKitEditorScreenContent() {
  const router = useRouter();
  /**
   * Nothing here saves, and it no longer says it does.
   *
   * Seven controls — preview, the drag handles, block edit, add block, every
   * colour swatch and Publish Changes — all fired the same toast: "Saved ·
   * Media kit changes saved." None of them wrote anything. There is no write
   * endpoint to write to: `GET /profile/media-kit` returns hardcoded zeros
   * without touching the database, and no other route in profile.controller.ts
   * mentions a media kit.
   *
   * A comment in media-kit.tsx said this editor was ungated because "its
   * backend (/profile/media-kit) is live", which is how it stayed shipped.
   *
   * The layout is kept because it is what the editor will be once there is
   * something behind it. What is gone is the claim.
   */
  const notLiveYet = () =>
    showToast('info', 'Not saved', 'Media kit editing isn\'t live yet — nothing here is stored.');

  const [activeTab, setActiveTab] = useState('blocks');

  const [blocks, setBlocks] = useState<any[]>([
    { id: '1', type: 'Profile', visible: true, locked: true },
    { id: '2', type: 'Audience Demographics', visible: true, locked: false },
    { id: '3', type: 'Recent Work', visible: true, locked: false },
    { id: '4', type: 'Rate Card', visible: false, locked: false },
    { id: '5', type: 'Testimonials', visible: true, locked: false },
  ]);
  const [loading, setLoading] = useState(true);

  useFocusEffect(
    React.useCallback(() => {
      const load = async () => {
        try {
          setLoading(true);
          const res = await api.getMediaKit();
          if (res.blocks) {
            setBlocks(res.blocks);
          }
        } catch (e: any) {
          Toast.show({ type: 'error', text1: 'Failed to load media kit', text2: e.message });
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
        <PressableScale onPress={() => router.back()} style={s.backBtn}><Ionicons name="arrow-back" size={22} color={palette.text} /></PressableScale>
        <Text style={s.headerTitle}>Edit Media Kit</Text>
        <PressableScale onPress={() => notLiveYet()} style={s.backBtn}><Ionicons name="eye-outline" size={20} color={palette.text} /></PressableScale>
      </View>

      <View style={s.tabs}>
        <PressableScale onPress={() => setActiveTab('blocks')} style={[s.tab, activeTab === 'blocks' && s.tabActive]}>
          <Text style={[s.tabText, activeTab === 'blocks' && s.tabTextActive]}>Blocks</Text>
        </PressableScale>
        <PressableScale onPress={() => setActiveTab('theme')} style={[s.tab, activeTab === 'theme' && s.tabActive]}>
          <Text style={[s.tabText, activeTab === 'theme' && s.tabTextActive]}>Theme</Text>
        </PressableScale>
        <PressableScale onPress={() => setActiveTab('settings')} style={[s.tab, activeTab === 'settings' && s.tabActive]}>
          <Text style={[s.tabText, activeTab === 'settings' && s.tabTextActive]}>Settings</Text>
        </PressableScale>
      </View>

      <View style={s.notLiveBanner}>
        <Ionicons name="construct-outline" size={16} color={palette.amber} />
        <Text style={s.notLiveText}>
          Preview only — changes aren't saved yet. Your verified record is on your profile.
        </Text>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 100 }}>
        {activeTab === 'blocks' && (
          <View style={{ paddingHorizontal: spacing.lg }}>
            <Text style={s.sectionDesc}>Drag to reorder blocks. Hide blocks you don't want to show.</Text>
            
            <View style={{ gap: spacing.md, marginTop: spacing.md }}>
              {blocks.map((b, i) => (
                <View key={b.id} style={s.blockCard}>
                  <PressableScale onPress={() => notLiveYet()} style={s.dragHandle}><Ionicons name="reorder-two" size={20} color={palette.textDim} /></PressableScale>
                  <Text style={s.blockName}>{b.type}</Text>
                  <View style={s.blockActions}>
                    {!b.locked && (
                      <PressableScale onPress={() => notLiveYet()}>
                        <Ionicons name={b.visible ? "eye-outline" : "eye-off-outline"} size={20} color={b.visible ? palette.text : palette.textGhost} />
                      </PressableScale>
                    )}
                    {!!b.locked && <Ionicons name="lock-closed" size={16} color={palette.textGhost} />}
                  </View>
                </View>
              ))}
            </View>

            <PressableScale onPress={() => notLiveYet()} style={s.addBlockBtn}>
              <Ionicons name="add" size={18} color={palette.primary} />
              <Text style={s.addBlockText}>Add Custom Block</Text>
            </PressableScale>
          </View>
        )}

        {activeTab === 'theme' && (
          <View style={{ paddingHorizontal: spacing.lg }}>
            <Text style={s.sectionTitle}>Color Palette</Text>
            <View style={s.colorGrid}>
              {[palette.brandInk, palette.surfaceHigh, palette.text, palette.brand, palette.brandStrong, palette.mint].map((c, i) => (
                <PressableScale onPress={() => notLiveYet()} key={i} style={[s.colorSwatch, { backgroundColor: c }, i === 3 && s.colorSwatchActive]} />
              ))}
            </View>

            <Text style={s.sectionTitle}>Typography</Text>
            <View style={s.fontSelector}>
              <Text style={s.fontName}>Inter (Default)</Text>
              <Ionicons name="chevron-down" size={16} color={palette.textDim} />
            </View>
          </View>
        )}
      </ScrollView>

      <View style={s.footer}>
        <PressableScale onPress={() => notLiveYet()} style={s.publishBtn}>
          <Text style={s.publishBtnText}>Publish Changes</Text>
        </PressableScale>
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  backBtn: { width: 44, height: 44, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text },
  tabs: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: palette.border, marginBottom: spacing.lg },
  tab: { flex: 1, paddingVertical: spacing.md, alignItems: 'center' },
  tabActive: { borderBottomWidth: 2, borderBottomColor: palette.primary },
  tabText: { fontSize: 14, fontWeight: '600', color: palette.textDim },
  tabTextActive: { color: palette.primary },
  sectionDesc: { fontSize: 13, color: palette.textDim, lineHeight: 18 },
  blockCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: palette.surfaceRaised, padding: spacing.md, borderRadius: radius.md, borderWidth: 1, borderColor: palette.border },
  dragHandle: { paddingRight: spacing.md },
  blockName: { flex: 1, fontSize: 15, fontWeight: '600', color: palette.text },
  blockActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  addBlockBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingVertical: spacing.lg, marginTop: spacing.lg, borderRadius: radius.md, borderWidth: 1, borderColor: alpha(palette.primary, 0.3), borderStyle: 'dashed' },
  addBlockText: { fontSize: 14, fontWeight: '600', color: palette.primary },
  sectionTitle: { fontSize: 14, fontWeight: '700', color: palette.text, marginBottom: spacing.md, marginTop: spacing.xl },
  colorGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  colorSwatch: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: palette.border },
  colorSwatchActive: { borderWidth: 2, borderColor: '#fff' },
  fontSelector: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: palette.surfaceRaised, padding: spacing.md, borderRadius: radius.md, borderWidth: 1, borderColor: palette.border },
  fontName: { fontSize: 15, color: palette.text },
  notLiveBanner: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    marginHorizontal: spacing.lg, marginBottom: spacing.sm, padding: spacing.md,
    backgroundColor: alpha(palette.amber, 0.10), borderRadius: radius.lg,
    borderWidth: 1, borderColor: alpha(palette.amber, 0.22),
  },
  notLiveText: { flex: 1, color: palette.textMuted, fontSize: 12, lineHeight: 17 },
  footer: { position: 'absolute', bottom: 0, left: 0, right: 0, padding: spacing.lg, backgroundColor: palette.bg, borderTopWidth: 1, borderTopColor: palette.border },
  publishBtn: { backgroundColor: palette.primary, paddingVertical: spacing.lg, borderRadius: radius.lg, alignItems: 'center' },
  publishBtnText: { fontSize: 16, fontWeight: '700', color: palette.onPrimary },
});

export default function MediaKitEditorScreen() {
  return (
          <MediaKitEditorScreenContent />
  );
}
