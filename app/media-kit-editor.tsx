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
import { ScreenTitle } from '@/components/ScreenTitle';

const { width } = Dimensions.get('window');

function MediaKitEditorScreenContent() {
  const router = useRouter();
  const [saving, setSaving] = useState(false);

  const toggleVisibility = (id: string) => {
    setBlocks(prev =>
      prev.map(b => b.id === id && !b.locked ? { ...b, visible: !b.visible } : b)
    );
  };

  const handlePublish = async () => {
    setSaving(true);
    try {
      await api.saveMediaKit(blocks);
      showToast('success', 'Saved', 'Media kit changes saved successfully.');
    } catch (e: any) {
      showToast('error', 'Save failed', e.message || 'Could not save media kit.');
    } finally {
      setSaving(false);
    }
  };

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
        <PressableScale onPress={() => router.back()} style={s.backBtn} accessibilityLabel="Go back"><Ionicons name="arrow-back" size={22} color={palette.text} /></PressableScale>
        <ScreenTitle style={s.headerTitle}>Edit Media Kit</ScreenTitle>
        <PressableScale onPress={() => router.push('/media-kit')} style={s.backBtn} accessibilityLabel="Preview your media kit"><Ionicons name="eye-outline" size={20} color={palette.text} /></PressableScale>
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



      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 100 }}>
        {activeTab === 'blocks' && (
          <View style={{ paddingHorizontal: spacing.lg }}>
            <Text style={s.sectionDesc}>Drag to reorder blocks. Hide blocks you don't want to show.</Text>
            
            <View style={{ gap: spacing.md, marginTop: spacing.md }}>
              {blocks.map((b, i) => (
                <View key={b.id} style={s.blockCard}>
                  <View style={s.dragHandle}><Ionicons name="reorder-two" size={20} color={palette.textDim} /></View>
                  <Text style={s.blockName}>{b.type}</Text>
                  <View style={s.blockActions}>
                    {/* Was a 20x23 box announcing the codepoint for an eye.
                        The name says which block and which way it will go; the
                        style gives it a 44x44 target without moving the 20px
                        glyph. */}
                    {!b.locked && (
                      <PressableScale
                        onPress={() => toggleVisibility(b.id)}
                        style={s.blockToggle}
                        accessibilityLabel={`${b.visible ? 'Hide' : 'Show'} the ${b.type} block`}>
                        <Ionicons name={b.visible ? "eye-outline" : "eye-off-outline"} size={20} color={b.visible ? palette.text : palette.textGhost} />
                      </PressableScale>
                    )}
                    {!!b.locked && <Ionicons name="lock-closed" size={16} color={palette.textGhost} />}
                  </View>
                </View>
              ))}
            </View>

            <PressableScale onPress={() => {
              const newId = String(Date.now());
              setBlocks(prev => [...prev, { id: newId, type: `Custom Block`, visible: true, locked: false }]);
            }} style={s.addBlockBtn}>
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
                <PressableScale onPress={() => showToast('info', 'Coming soon', 'Custom themes will be available in a future update.')} key={i} style={[s.colorSwatch, { backgroundColor: c }, i === 3 && s.colorSwatchActive]} />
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
        <PressableScale onPress={handlePublish} style={[s.publishBtn, saving && { opacity: 0.6 }]} disabled={saving}>
          <Text style={s.publishBtnText}>{saving ? 'Saving…' : 'Publish Changes'}</Text>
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
  blockToggle: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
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
