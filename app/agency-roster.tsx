import React, { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Image } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { palette, alpha, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import { useFocusEffect } from 'expo-router';
import Toast from 'react-native-toast-message';

function AgencyRosterContent() {
  const router = useRouter();
  const [roster, setRoster] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useFocusEffect(
    React.useCallback(() => {
      const load = async () => {
        try {
          setLoading(true);
          const res = await api.getAgencyRoster();
          setRoster(res);
        } catch (e: any) {
          Toast.show({ type: 'error', text1: 'Failed to load roster', text2: e.message });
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
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={24} color={palette.text} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>Talent Roster</Text>
        <TouchableOpacity style={s.addBtn}>
          <Ionicons name="add" size={24} color={palette.primary} />
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={s.content}>
        {roster.map((creator: any) => (
          <TouchableOpacity key={creator.id} style={s.card} onPress={() => router.push(`/creator-detail?id=${creator.id}`)}>
            <View style={s.cardLeft}>
              <Image source={{ uri: `https://ui-avatars.com/api/?name=${encodeURIComponent(creator.name)}&background=random` }} style={s.avatar} />
              <View>
                <Text style={s.creatorName}>{creator.name}</Text>
                <Text style={s.creatorNiche}>{creator.niche} • {creator.tier}</Text>
              </View>
            </View>
            <View style={s.cardRight}>
              <View style={s.statBox}>
                <Text style={s.statVal}>{creator.bookingRate}</Text>
                <Text style={s.statLabel}>Booked</Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color={palette.border} />
            </View>
          </TouchableOpacity>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md, borderBottomWidth: 1, borderBottomColor: palette.border },
  headerTitle: { fontSize: 18, fontWeight: '600', color: palette.text },
  backBtn: { padding: spacing.sm, marginLeft: -spacing.sm },
  addBtn: { padding: spacing.sm, marginRight: -spacing.sm },
  content: { padding: spacing.lg, gap: spacing.md },
  
  card: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: palette.surface, padding: spacing.md, borderRadius: radius.md, borderWidth: 1, borderColor: palette.border },
  cardLeft: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  avatar: { width: 48, height: 48, borderRadius: 24, backgroundColor: palette.bg },
  creatorName: { fontSize: 15, fontWeight: '600', color: palette.text, marginBottom: 4 },
  creatorNiche: { fontSize: 13, color: palette.textDim },
  
  cardRight: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  statBox: { alignItems: 'flex-end' },
  statVal: { fontSize: 14, fontWeight: '700', color: palette.mint },
  statLabel: { fontSize: 11, color: palette.textDim, marginTop: 2 },
});

export default function AgencyRosterScreen() {
  return <AgencyRosterContent />;
}
