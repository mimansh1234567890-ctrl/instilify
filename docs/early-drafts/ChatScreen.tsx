import { View, Text, FlatList, TextInput, StyleSheet, TouchableOpacity, Platform, Image } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';

const conversations = [
  { id: '1', name: 'Sarah Chen', lastMessage: 'Sure, I can deliver by Friday! 🎬', time: '2m', unread: 2, online: true, initials: 'SC', color: '#7c3aed' },
  { id: '2', name: 'Nike Brand Team', lastMessage: 'Brief updated with new guidelines', time: '15m', unread: 0, online: true, initials: 'NK', color: '#ec4899' },
  { id: '3', name: 'Alex Rivera', lastMessage: 'Thanks for the feedback on the video!', time: '1h', unread: 0, online: false, initials: 'AR', color: '#3b82f6' },
  { id: '4', name: 'Priya Sharma', lastMessage: 'Let me check the contract details...', time: '3h', unread: 1, online: true, initials: 'PS', color: '#f97316' },
  { id: '5', name: 'Samsung Creative', lastMessage: 'Approved! Great work on the edit 🎉', time: '5h', unread: 0, online: false, initials: 'SM', color: '#22d3ee' },
  { id: '6', name: 'Marcus Johnson', lastMessage: 'When is the next shoot scheduled?', time: '1d', unread: 0, online: false, initials: 'MJ', color: '#34d399' },
];

export default function ChatScreen() {
  const [search, setSearch] = useState('');

  return (
    <View style={styles.container}>
      {/* Search */}
      <View style={styles.searchWrap}>
        <Ionicons name="search" size={18} color="#52525b" />
        <TextInput value={search} onChangeText={setSearch} placeholder="Search messages..." placeholderTextColor="#52525b"
          style={styles.searchInput} />
      </View>

      {/* Online Avatars */}
      <View style={styles.onlineRow}>
        <Text style={styles.onlineLabel}>Online now</Text>
        <View style={styles.onlineAvatars}>
          {conversations.filter(c => c.online).map((c) => (
            <TouchableOpacity key={c.id} style={styles.onlineAvatar}>
              <View style={[styles.avatarSmall, { backgroundColor: c.color }]}>
                <Text style={styles.avatarSmallText}>{c.initials}</Text>
              </View>
              <View style={styles.onlineDotSmall} />
            </TouchableOpacity>
          ))}
        </View>
      </View>

      <FlatList
        data={conversations}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ paddingBottom: 30 }}
        showsVerticalScrollIndicator={false}
        renderItem={({ item }) => (
          <TouchableOpacity style={styles.convo} activeOpacity={0.6}>
            <View style={styles.avatarWrap}>
              <View style={[styles.avatar, { backgroundColor: item.color }]}>
                <Text style={styles.avatarText}>{item.initials}</Text>
              </View>
              {item.online && <View style={styles.onlineDot} />}
            </View>
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={[styles.name, item.unread > 0 && { color: '#fafafa' }]}>{item.name}</Text>
                <Text style={[styles.time, item.unread > 0 && { color: '#a855f7' }]}>{item.time}</Text>
              </View>
              <Text style={[styles.message, item.unread > 0 && { color: '#d4d4d8' }]} numberOfLines={1}>{item.lastMessage}</Text>
            </View>
            {item.unread > 0 && (
              <View style={styles.badge}>
                <Text style={styles.badgeText}>{item.unread}</Text>
              </View>
            )}
          </TouchableOpacity>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#050507' },
  searchWrap: {
    flexDirection: 'row', alignItems: 'center', marginHorizontal: 20, marginTop: 10, gap: 8,
    backgroundColor: 'rgba(255,255,255,0.03)', borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.05)',
  },
  searchInput: { flex: 1, color: '#fafafa', fontSize: 15 },

  onlineRow: { paddingHorizontal: 20, paddingTop: 20, paddingBottom: 8 },
  onlineLabel: { color: '#52525b', fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 12 },
  onlineAvatars: { flexDirection: 'row', gap: 14 },
  onlineAvatar: { position: 'relative' },
  avatarSmall: { width: 44, height: 44, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  avatarSmallText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  onlineDotSmall: { position: 'absolute', bottom: -1, right: -1, width: 14, height: 14, borderRadius: 7, backgroundColor: '#34d399', borderWidth: 2.5, borderColor: '#050507' },

  convo: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 15, gap: 14 },
  avatarWrap: { position: 'relative' },
  avatar: { width: 52, height: 52, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  onlineDot: { position: 'absolute', bottom: 0, right: 0, width: 15, height: 15, borderRadius: 8, backgroundColor: '#34d399', borderWidth: 2.5, borderColor: '#050507' },
  name: { color: '#d4d4d8', fontSize: 16, fontWeight: '600', letterSpacing: -0.2 },
  time: { color: '#52525b', fontSize: 12, fontWeight: '500' },
  message: { color: '#52525b', fontSize: 14, marginTop: 3 },
  badge: { 
    backgroundColor: '#7c3aed', borderRadius: 11, minWidth: 22, height: 22,
    alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6,
    shadowColor: '#7c3aed', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.4, shadowRadius: 6,
  },
  badgeText: { color: '#fff', fontSize: 11, fontWeight: '800' },
});
