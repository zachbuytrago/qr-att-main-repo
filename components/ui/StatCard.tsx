import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';

import { COLORS } from '@/constants/colors';
import { FONT, RADII, SHADOW, SPACING } from '@/constants/theme';

type Props = {
  label: string;
  value: number | string | null;
  icon?: keyof typeof Ionicons.glyphMap;
  color?: string;
};

/** Number + label tile. The number pops briefly whenever it changes. */
export default function StatCard({ label, value, icon, color = COLORS.textPrimary }: Props) {
  const scale = useRef(new Animated.Value(1)).current;
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    Animated.sequence([
      Animated.timing(scale, { toValue: 1.15, duration: 120, useNativeDriver: true }),
      Animated.timing(scale, { toValue: 1, duration: 160, useNativeDriver: true }),
    ]).start();
  }, [value, scale]);

  return (
    <View style={styles.card} accessibilityLabel={`${label}: ${value ?? 'loading'}`}>
      {icon && <Ionicons name={icon} size={18} color={color} />}
      <Animated.Text style={[styles.value, { color, transform: [{ scale }] }]}>
        {value ?? '–'}
      </Animated.Text>
      <Text style={styles.label}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flex: 1,
    minWidth: 90,
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: SPACING.md,
    ...SHADOW.card,
  },
  value: { fontSize: FONT.heading, fontWeight: '800', marginTop: 2 },
  label: { fontSize: FONT.caption, color: COLORS.textSecondary, marginTop: 2 },
});
