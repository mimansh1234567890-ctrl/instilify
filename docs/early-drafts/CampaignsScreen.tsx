import { View, Text, FlatList, StyleSheet, TouchableOpacity, TextInput, Platform } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';

const campaigns = [
  { id: '1', title: 'Summer Vibes Collection', brand: 'Nike', status: 'Active', budget: '$15K', creators: '12/20', progress: 75, gradient: ['#34d399', '#22d3ee'] as const },
  { id: '2', title: 'Tech Unboxing Series', brand: 'Samsung', status: 'Active', budget: '$28K', creators: '8/10', progress: 42, gradient: ['#3b82f6', '#8b5cf6'] as const },
  { id: '3', title: 'Fitness Challenge 2026', brand: 'Adidas', status: 'Published', budget: '$12.5K', creators: '0/20', progress: 0, gradient: ['#f97316', '#fbbf24'] as const },
  { id: '4', title: 'Beauty Essentials', brand: "L'Oréal", status: 'Draft', budget: '$35K', creators: '0/15', progress: 0, gradient: ['#ec4899', '#f472b6'] as const },
  { id: '5', title: 'Sustainable Fashion', brand: 'Patagonia', status: 'Completed', budget: '$18K', creators: '15/15', progress: 100, gradient: ['#7c3aed', '#a855f7'] as const },
];

const statusColors: Record<string, string> = { Active: '#34d399', Published: '#a855f7', Draft: '#71717a', Completed: '#22d3ee' };

export default function CampaignsScreen() {
  const [search, setSearch] = useState('');

  return (
    <View style={styles.container}>
      {/* Search */}
      <View style={styles.searchWrap}>
        <Ionicons name="search" size={18} color="#52525b" style={{ marginRight: 8 }} />
        <TextInput value={search} onChangeText={setSearch} placeholder="Search campaigns..." placeholderTextColor="#52525b"
          style={styles.searchInput} />
      </View>

      {/* Filters */}
      <View style={styles.filters}>
        {['All', 'Active', 'Published', 'Draft', 'Completed'].map((f, i) => (
          <TouchableOpacity key={f} style={[styles.filterChip, i === 0 && styles.filterChipActive]}>
            <Text style={[styles.filterText, i === 0 && styles.filterTextActive]}>{f}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <FlatList
        data={campaigns}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 30 }}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={
          <TouchableOpacity activeOpacity={0.8}>
            <LinearGradient colors={['#7c3aed', '#ec4899']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
              style={styles.createButton}>
              <Ionicons name="add-circle" size={22} color="#fff" />
              <Text style={styles.createText}>Create New Campaign</Text>
            </LinearGradient>
          </TouchableOpacity>
        }
        renderItem={({ item }) => (
          <TouchableOpacity style={styles.card} activeOpacity={0.7}>
            <View style={styles.cardTop}>
              <View style={[styles.statusDot, { backgroundColor: statusColors[item.status] || '#71717a' }]} />
              <Text style={styles.statusText}>{item.status}</Text>
              <View style={{ flex: 1 }} />
              <Text style={styles.budget}>{item.budget}</Text>
            </View>
            <Text style={styles.cardTitle}>{item.title}</Text>
            <Text style={styles.cardBrand}>{item.brand}</Text>

            {/* Progress */}
            <View style={styles.progressWrap}>
              <View style={styles.progressBar}>
                <LinearGradient colors={[...item.gradient]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
                  style={[styles.progressFill, { width: `${item.progress}%` }]} />
              </View>
              <Text style={styles.progressText}>{item.progress}%</Text>
            </View>

            <View style={styles.cardFooter}>
              <View style={styles.creatorsBadge}>
                <Ionicons name="people" size={14} color="#a1a1aa" />
                <Text style={styles.creatorsText}>{item.creators}</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color="#3f3f46" />
            </View>
          </TouchableOpacity>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#050507' },
  searchWrap: {
    flexDirection: 'row', alignItems: 'center', marginHorizontal: 20, marginTop: Platform.OS === 'ios' ? 10 : 10,
    backgroundColor: 'rgba(255,255,255,0.03)', borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.05)',
  },
  searchInput: { flex: 1, color: '#fafafa', fontSize: 15 },
  filters: { flexDirection: 'row', paddingHorizontal: 20, paddingVertical: 14, gap: 8 },
  filterChip: {
    paddingHorizontal: 14, paddingVertical: 7, borderRadius: 12,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.06)',
  },
  filterChipActive: { backgroundColor: 'rgba(124,58,237,0.15)', borderColor: 'rgba(124,58,237,0.3)' },
  filterText: { color: '#71717a', fontSize: 12, fontWeight: '600' },
  filterTextActive: { color: '#c084fc' },

  createButton: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    borderRadius: 18, padding: 16, marginBottom: 16,
    shadowColor: '#7c3aed', shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.3, shadowRadius: 12,
  },
  createText: { color: '#fff', fontSize: 16, fontWeight: '700' },

  card: {
    backgroundColor: 'rgba(10,10,18,0.6)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.05)',
    borderRadius: 22, padding: 20, marginBottom: 12,
  },
  cardTop: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  statusDot: { width: 8, height: 8, borderRadius: 4, marginRight: 8 },
  statusText: { color: '#a1a1aa', fontSize: 12, fontWeight: '600' },
  budget: { color: '#fafafa', fontSize: 18, fontWeight: '800', letterSpacing: -0.3 },
  cardTitle: { color: '#fafafa', fontSize: 17, fontWeight: '700', letterSpacing: -0.2, marginBottom: 4 },
  cardBrand: { color: '#71717a', fontSize: 13, fontWeight: '500' },

  progressWrap: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 14 },
  progressBar: { flex: 1, height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.05)', overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: 3 },
  progressText: { color: '#71717a', fontSize: 12, fontWeight: '700', width: 35, textAlign: 'right' },

  cardFooter: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    marginTop: 14, paddingTop: 14, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.04)',
  },
  creatorsBadge: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  creatorsText: { color: '#a1a1aa', fontSize: 13, fontWeight: '500' },
});
