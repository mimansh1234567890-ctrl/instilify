import { View, Text, ScrollView, StyleSheet, TouchableOpacity, Dimensions, StatusBar, Platform } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useState } from 'react';

const { width } = Dimensions.get('window');

const metrics = [
  { label: 'Revenue', value: '$124.5K', change: '+12.5%', icon: 'cash-outline' as const, gradient: ['#7c3aed', '#ec4899'] as const },
  { label: 'Campaigns', value: '23', change: '+3 new', icon: 'megaphone-outline' as const, gradient: ['#3b82f6', '#8b5cf6'] as const },
  { label: 'Creators', value: '1,284', change: '+89', icon: 'people-outline' as const, gradient: ['#ec4899', '#f97316'] as const },
  { label: 'ROI', value: '340%', change: '+52%', icon: 'trending-up-outline' as const, gradient: ['#34d399', '#22d3ee'] as const },
];

const recentActivity = [
  { type: 'payment', icon: 'arrow-down-circle' as const, text: 'Escrow released — Nike', amount: '+$2,500', color: '#34d399', time: '2m ago' },
  { type: 'campaign', icon: 'person-add' as const, text: 'Sarah Chen applied to Summer Vibes', amount: '', color: '#a855f7', time: '15m ago' },
  { type: 'contract', icon: 'document-text' as const, text: 'Alex Rivera signed contract', amount: '', color: '#3b82f6', time: '1h ago' },
  { type: 'payment', icon: 'receipt' as const, text: 'Invoice paid — Samsung', amount: '+$1,800', color: '#34d399', time: '3h ago' },
  { type: 'ai', icon: 'sparkles' as const, text: 'AI found 5 new creator matches', amount: '', color: '#fbbf24', time: '5h ago' },
];

const quickActions = [
  { emoji: '📢', label: 'New\nCampaign', gradient: ['#7c3aed', '#a855f7'] as const },
  { emoji: '🔍', label: 'Find\nCreators', gradient: ['#ec4899', '#f472b6'] as const },
  { emoji: '🤖', label: 'AI\nStudio', gradient: ['#f97316', '#fbbf24'] as const },
  { emoji: '📊', label: 'View\nAnalytics', gradient: ['#3b82f6', '#22d3ee'] as const },
];

export default function HomeScreen() {
  const router = useRouter();
  
  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 30 }}>
        {/* Header */}
        <View style={styles.header}>
          <View>
            <Text style={styles.greeting}>Good morning 👋</Text>
            <Text style={styles.name}>Mimansh</Text>
          </View>
          <TouchableOpacity style={styles.notifButton}>
            <Ionicons name="notifications-outline" size={22} color="#d4d4d8" />
            <View style={styles.notifBadge}><Text style={styles.notifBadgeText}>3</Text></View>
          </TouchableOpacity>
        </View>

        {/* Metrics */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 28 }}
          contentContainerStyle={{ paddingHorizontal: 20, gap: 12 }}>
          {metrics.map((m) => (
            <LinearGradient key={m.label} colors={[...m.gradient]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
              style={styles.metricCard}>
              <View style={styles.metricIconWrap}>
                <Ionicons name={m.icon} size={18} color="rgba(255,255,255,0.9)" />
              </View>
              <Text style={styles.metricValue}>{m.value}</Text>
              <Text style={styles.metricLabel}>{m.label}</Text>
              <View style={styles.metricChangeBadge}>
                <Text style={styles.metricChange}>{m.change}</Text>
              </View>
            </LinearGradient>
          ))}
        </ScrollView>

        {/* Quick Actions */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Quick Actions</Text>
          <View style={styles.actionsGrid}>
            {quickActions.map((a) => (
              <TouchableOpacity key={a.label} style={styles.actionButton} activeOpacity={0.7}>
                <LinearGradient colors={[...a.gradient]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
                  style={styles.actionGradient}>
                  <Text style={styles.actionEmoji}>{a.emoji}</Text>
                </LinearGradient>
                <Text style={styles.actionLabel}>{a.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* Recent Activity */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Recent Activity</Text>
            <TouchableOpacity><Text style={styles.seeAll}>See All</Text></TouchableOpacity>
          </View>
          <View style={styles.activityCard}>
            {recentActivity.map((item, i) => (
              <View key={i} style={[styles.activityItem, i === recentActivity.length - 1 && { borderBottomWidth: 0 }]}>
                <View style={[styles.activityIcon, { backgroundColor: item.color + '15' }]}>
                  <Ionicons name={item.icon} size={18} color={item.color} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.activityText}>{item.text}</Text>
                  <Text style={styles.activityTime}>{item.time}</Text>
                </View>
                {item.amount ? <Text style={[styles.activityAmount, { color: item.color }]}>{item.amount}</Text> : null}
              </View>
            ))}
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#050507' },
  header: { 
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingHorizontal: 20, paddingTop: Platform.OS === 'ios' ? 60 : 50, paddingBottom: 24,
  },
  greeting: { color: '#71717a', fontSize: 14, fontWeight: '500' },
  name: { color: '#fafafa', fontSize: 30, fontWeight: '800', marginTop: 4, letterSpacing: -0.5 },
  notifButton: { 
    width: 44, height: 44, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.05)',
    alignItems: 'center', justifyContent: 'center', position: 'relative',
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.06)',
  },
  notifBadge: { 
    position: 'absolute', top: -4, right: -4, minWidth: 18, height: 18, borderRadius: 9,
    backgroundColor: '#ec4899', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4,
  },
  notifBadgeText: { color: '#fff', fontSize: 10, fontWeight: '800' },

  metricCard: {
    borderRadius: 22, padding: 18, width: (width - 64) / 2, minWidth: 155,
    shadowColor: '#7c3aed', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.25, shadowRadius: 16,
    elevation: 8,
  },
  metricIconWrap: {
    width: 36, height: 36, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.15)',
    alignItems: 'center', justifyContent: 'center', marginBottom: 12,
  },
  metricValue: { color: '#fff', fontSize: 28, fontWeight: '800', letterSpacing: -0.5 },
  metricLabel: { color: 'rgba(255,255,255,0.7)', fontSize: 12, fontWeight: '500', marginTop: 2 },
  metricChangeBadge: {
    marginTop: 10, backgroundColor: 'rgba(255,255,255,0.15)', borderRadius: 8,
    alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 3,
  },
  metricChange: { color: '#fff', fontSize: 11, fontWeight: '700' },

  section: { paddingHorizontal: 20, marginBottom: 28 },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  sectionTitle: { color: '#fafafa', fontSize: 20, fontWeight: '700', letterSpacing: -0.3, marginBottom: 16 },
  seeAll: { color: '#a855f7', fontSize: 13, fontWeight: '600' },

  actionsGrid: { flexDirection: 'row', gap: 12 },
  actionButton: { flex: 1, alignItems: 'center', gap: 8 },
  actionGradient: { 
    width: '100%', aspectRatio: 1, borderRadius: 20, alignItems: 'center', justifyContent: 'center',
    shadowColor: '#7c3aed', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.2, shadowRadius: 12,
  },
  actionEmoji: { fontSize: 30 },
  actionLabel: { color: '#a1a1aa', fontSize: 11, fontWeight: '600', textAlign: 'center', lineHeight: 15 },

  activityCard: {
    backgroundColor: 'rgba(10, 10, 18, 0.6)', borderRadius: 22, padding: 4,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.05)',
  },
  activityItem: {
    flexDirection: 'row', alignItems: 'center', paddingVertical: 14, paddingHorizontal: 14,
    gap: 12, borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.03)',
  },
  activityIcon: { width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  activityText: { color: '#d4d4d8', fontSize: 14, fontWeight: '500' },
  activityTime: { color: '#52525b', fontSize: 11, marginTop: 3, fontWeight: '500' },
  activityAmount: { fontSize: 15, fontWeight: '700' },
});
