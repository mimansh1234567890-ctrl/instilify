import React from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Image } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { palette, alpha, radius, spacing } from '@/constants/theme';
import { LinearGradient } from 'expo-linear-gradient';
import { api } from '@/lib/api';
import Toast from 'react-native-toast-message';
import { useFocusEffect } from 'expo-router';
import { showToast } from '@/components/Toast';
import { FeatureGate } from '@/components/FeatureGate';

function CollabFinderScreenContent() {
  const router = useRouter();

  const [matches, setMatches] = React.useState<any[]>([]);
  const [loading, setLoading] = React.useState(true);

  useFocusEffect(
    React.useCallback(() => {
      const load = async () => {
        try {
          setLoading(true);
          const res = await api.getCollabSuggestions();
          setMatches(res.suggestions || []);
        } catch (e: any) {
          Toast.show({ type: 'error', text1: 'Failed to load suggestions', text2: e.message });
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
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}><Ionicons name="arrow-back" size={22} color={palette.text} /></TouchableOpacity>
        <Text style={s.headerTitle}>Collab Finder</Text>
        <TouchableOpacity onPress={() => showToast('info', 'Collab', 'Collaboration request sent.')} style={s.backBtn}><Ionicons name="options" size={20} color={palette.text} /></TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        
        <View style={s.hero}>
          <Text style={s.heroTitle}>Find Creators to Collab With</Text>
          <Text style={s.heroDesc}>Expand your audience by doing cross-promotions with creators in similar niches.</Text>
        </View>

        <Text style={s.sectionTitle}>Top AI Matches</Text>
        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.md }}>
          {matches.map((m, i) => (
            <View key={i} style={s.matchCard}>
              <View style={s.matchAvatar}><Text style={s.matchAvatarText}>{m.avatar || m.name?.charAt(0) || 'C'}</Text></View>
              <View style={{ flex: 1, marginLeft: spacing.md }}>
                <Text style={s.matchName}>{m.name}</Text>
                <Text style={s.matchNiche}>{m.niche} · {m.followers || m.audienceSize}</Text>
              </View>
              <View style={s.matchScore}>
                <Text style={s.matchScoreText}>{m.match || m.matchScore}% Match</Text>
              </View>
            </View>
          ))}
        </View>

        <View style={s.ideaCard}>
          <LinearGradient colors={[alpha(palette.primary, 0.1), alpha(palette.pink, 0.1)]} style={StyleSheet.absoluteFill} />
          <Ionicons name="flash" size={24} color={palette.primary} />
          <Text style={s.ideaTitle}>Collab Idea with Rahul</Text>
          <Text style={s.ideaText}>"Tech gadgets for fitness enthusiasts". You cover the workout, he covers the smartwatch. Great audience crossover.</Text>
          <TouchableOpacity onPress={() => showToast('info', 'Collab', 'Collaboration request sent.')} style={s.pitchBtn}>
            <Text style={s.pitchBtnText}>Send Pitch</Text>
          </TouchableOpacity>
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
  hero: { padding: spacing.lg, alignItems: 'center', marginBottom: spacing.md },
  heroTitle: { fontSize: 22, fontWeight: '800', color: palette.text, textAlign: 'center' },
  heroDesc: { fontSize: 13, color: palette.textDim, textAlign: 'center', marginTop: spacing.sm, paddingHorizontal: spacing.xl },
  sectionTitle: { fontSize: 14, fontWeight: '700', color: palette.text, paddingHorizontal: spacing.lg, marginBottom: spacing.md },
  matchCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: palette.surfaceRaised, padding: spacing.md, borderRadius: radius.lg, borderWidth: 1, borderColor: palette.border },
  matchAvatar: { width: 48, height: 48, borderRadius: 24, backgroundColor: alpha(palette.primary, 0.2), alignItems: 'center', justifyContent: 'center' },
  matchAvatarText: { fontSize: 20, fontWeight: '800', color: palette.primary },
  matchName: { fontSize: 16, fontWeight: '700', color: palette.text },
  matchNiche: { fontSize: 12, color: palette.textDim, marginTop: 4 },
  matchScore: { backgroundColor: alpha(palette.mint, 0.15), paddingHorizontal: 8, paddingVertical: 4, borderRadius: radius.sm },
  matchScoreText: { fontSize: 11, fontWeight: '800', color: palette.mint },
  ideaCard: { margin: spacing.lg, padding: spacing.lg, borderRadius: radius.lg, overflow: 'hidden', borderWidth: 1, borderColor: alpha(palette.primary, 0.2) },
  ideaTitle: { fontSize: 16, fontWeight: '700', color: palette.text, marginTop: spacing.sm },
  ideaText: { fontSize: 13, color: palette.textDim, marginTop: spacing.sm, lineHeight: 20 },
  pitchBtn: { backgroundColor: palette.primary, paddingVertical: 12, borderRadius: radius.md, alignItems: 'center', marginTop: spacing.md },
  pitchBtnText: { fontSize: 14, fontWeight: '700', color: '#fff' },
});

/**
 * Gated: this screen renders invented data and makes no API call at all.
 * See `lib/features.ts`.
 */

export default function CollabFinderScreen() {
  return (
    <FeatureGate feature="collabFinder">
      <CollabFinderScreenContent />
    </FeatureGate>
  );
}
