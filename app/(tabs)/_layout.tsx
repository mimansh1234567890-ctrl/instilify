import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { palette } from '@/constants/theme';
import { useChat } from '@/lib/chat';

export default function TabLayout() {
  const insets = useSafeAreaInsets();
  // Live count — clears as soon as a thread is opened.
  const { totalUnread: unread } = useChat();

  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: palette.primary,
        tabBarInactiveTintColor: palette.textGhost,
        sceneStyle: { backgroundColor: palette.bg },
        tabBarStyle: {
          backgroundColor: palette.bg,
          borderTopWidth: 1,
          borderTopColor: palette.border,
          // Derived from the real inset instead of a hardcoded iOS/Android split,
          // so gesture-bar and notched Android devices both get correct spacing.
          height: 64 + insets.bottom,
          paddingTop: 8,
          paddingBottom: insets.bottom > 0 ? insets.bottom : 8,
          elevation: 0,
        },
        /**
         * `lineHeight` because the labels were being squashed, not clipped.
         *
         * Measured in a browser at 390x844, every tab label had a computed
         * height of 3px under a 10px font: the icon took what it wanted and
         * the label got the remainder. It read as a tab bar cut off by the
         * bottom of the screen, which is a different bug with a different fix.
         */
        tabBarLabelStyle: {
          fontSize: 10,
          lineHeight: 13,
          fontWeight: '600',
          letterSpacing: 0.3,
          marginTop: 2,
          // The label is the flex child that gets shrunk when the row is
          // tight: measured, its box was 9px tall around a 13px line, with
          // overflow hidden doing the cutting.
          flexShrink: 0,
        },
        tabBarIconStyle: { height: 26, flexShrink: 0 },
        headerStyle: {
          backgroundColor: palette.bg,
          elevation: 0,
          shadowOpacity: 0,
          borderBottomWidth: 1,
          borderBottomColor: palette.border,
        },
        headerTitleStyle: {
          color: palette.text,
          fontSize: 18,
          fontWeight: '700',
          letterSpacing: -0.3,
        },
        headerTintColor: palette.text,
        headerShadowVisible: false,
      }}>
      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
          headerShown: false,
          tabBarIcon: ({ color, focused }) => (
            <Ionicons name={focused ? 'home' : 'home-outline'} size={23} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="campaigns"
        options={{
          title: 'Campaigns',
          tabBarIcon: ({ color, focused }) => (
            <Ionicons name={focused ? 'rocket' : 'rocket-outline'} size={23} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="chat"
        options={{
          title: 'Chat',
          headerTitle: 'Messages',
          // Previously a hand-rolled empty dot that never showed a count.
          tabBarBadge: unread > 0 ? unread : undefined,
          tabBarBadgeStyle: {
            backgroundColor: palette.primary,
            color: '#fff',
            fontSize: 10,
            fontWeight: '700',
            minWidth: 16,
            lineHeight: 15,
          },
          tabBarIcon: ({ color, focused }) => (
            <Ionicons name={focused ? 'chatbubbles' : 'chatbubbles-outline'} size={23} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="wallet"
        options={{
          title: 'Wallet',
          tabBarIcon: ({ color, focused }) => (
            <Ionicons name={focused ? 'wallet' : 'wallet-outline'} size={23} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: 'Profile',
          tabBarIcon: ({ color, focused }) => (
            <Ionicons name={focused ? 'person-circle' : 'person-circle-outline'} size={25} color={color} />
          ),
        }}
      />
    </Tabs>
  );
}
