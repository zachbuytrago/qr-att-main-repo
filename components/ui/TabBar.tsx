import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState } from 'react';
import { Keyboard, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { COLORS } from '@/constants/colors';
import { SHADOW } from '@/constants/theme';
import { canAccessTab, type TabName } from '@/lib/role';
import type { Role } from '@/lib/profiles';

type IconPair = [keyof typeof Ionicons.glyphMap, keyof typeof Ionicons.glyphMap];

const TABS: Record<TabName, { label: string; icon: IconPair }> = {
  index: { label: 'Home', icon: ['home', 'home-outline'] },
  events: { label: 'Events', icon: ['calendar', 'calendar-outline'] },
  scan: { label: 'Scan', icon: ['qr-code', 'qr-code-outline'] },
  history: { label: 'History', icon: ['time', 'time-outline'] },
  teacher: { label: 'Events', icon: ['clipboard', 'clipboard-outline'] },
  admin: { label: 'Admin', icon: ['shield', 'shield-outline'] },
  profile: { label: 'Profile', icon: ['person', 'person-outline'] },
};

/**
 * Floating pill tab bar. Every slot is the same width and icons never move;
 * the active tab gets a rounded brown highlight behind its icon. Students get a raised round Scan button
 * in the middle. Hidden while the keyboard is open so forms keep their space.
 */
/** Only the parts of the navigator's tab bar props this component uses. */
type Props = {
  state: { index: number; routes: { key: string; name: string }[] };
  navigation: {
    emit: (e: { type: any; target?: string; canPreventDefault?: boolean }) => { defaultPrevented?: boolean };
    navigate: (name: string) => void;
  };
  role: Role;
};

export default function TabBar({ state, navigation, role }: Props) {
  const insets = useSafeAreaInsets();
  const [keyboard, setKeyboard] = useState(false);

  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () =>
      setKeyboard(true)
    );
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () =>
      setKeyboard(false)
    );
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  if (keyboard) return null;

  const routes = state.routes.filter((r) => canAccessTab(role, r.name as TabName));
  const focusedKey = state.routes[state.index]?.key;

  const go = (routeKey: string, routeName: string, focused: boolean) => {
    const event: any = navigation.emit({ type: 'tabPress', target: routeKey, canPreventDefault: true });
    if (!focused && !event.defaultPrevented) {
      navigation.navigate(routeName);
    }
  };

  return (
    <View style={[styles.outer, { paddingBottom: Math.max(insets.bottom, 10) }]}>
      <View style={styles.bar}>
        {routes.map((route) => {
          const name = route.name as TabName;
          const tab = TABS[name];
          if (!tab) return null;
          const focused = route.key === focusedKey;

          if (name === 'scan') {
            return (
              <View key={route.key} style={styles.scanSlot}>
                <Pressable
                  onPress={() => go(route.key, route.name, focused)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: focused }}
                  accessibilityLabel="Scan QR code"
                  style={({ pressed }) => [styles.scanButton, pressed && styles.pressed]}
                >
                  <Ionicons name="qr-code" size={28} color="#FFFFFF" />
                </Pressable>
                <Text
                  style={[styles.label, styles.scanLabel, focused && styles.labelFocused]}
                  numberOfLines={1}
                  maxFontSizeMultiplier={1.1}
                >
                  Scan
                </Text>
              </View>
            );
          }

          return (
            <Pressable
              key={route.key}
              onPress={() => go(route.key, route.name, focused)}
              onLongPress={() => navigation.emit({ type: 'tabLongPress', target: route.key })}
              accessibilityRole="tab"
              accessibilityState={{ selected: focused }}
              accessibilityLabel={tab.label}
              style={styles.item}
            >
              <View style={[styles.pill, focused && styles.pillFocused]}>
                <Ionicons
                  name={focused ? tab.icon[0] : tab.icon[1]}
                  size={22}
                  color={focused ? '#FFFFFF' : COLORS.textSecondary}
                />
              </View>
              <Text
                style={[styles.label, focused && styles.labelFocused]}
                numberOfLines={1}
                maxFontSizeMultiplier={1.1}
              >
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: {
    backgroundColor: COLORS.background,
    paddingHorizontal: 16,
    paddingTop: 6,
  },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 72,
    paddingHorizontal: 6,
    borderRadius: 36,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    ...SHADOW.card,
    shadowOpacity: 0.14,
    shadowRadius: 14,
    elevation: 8,
  },
  item: { flex: 1, alignItems: 'center', justifyContent: 'center', height: '100%', gap: 2 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    width: 56,
    height: 34,
    borderRadius: 17,
    overflow: 'hidden',
  },
  pillFocused: { backgroundColor: COLORS.primary },
  label: { fontSize: 11, fontWeight: '600', color: COLORS.textSecondary },
  labelFocused: { color: COLORS.primary, fontWeight: '800' },
  scanLabel: { position: 'absolute', bottom: 8 },
  scanSlot: { flex: 1, height: '100%', alignItems: 'center' },
  scanButton: {
    width: 62,
    height: 62,
    borderRadius: 31,
    marginTop: -36,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.primary,
    borderWidth: 5,
    borderColor: COLORS.background,
    ...SHADOW.card,
    shadowOpacity: 0.25,
    shadowRadius: 10,
    elevation: 10,
  },
  pressed: { transform: [{ scale: 0.94 }] },
});
