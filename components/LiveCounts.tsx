import { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';

import { COLORS } from '@/constants/colors';
import type { LiveCounts as Counts } from '@/lib/liveCounts';

type Props = {
  counts: Counts | null;
  error?: string | null;
  /** Once the event is over, "missing" students are really absent. */
  ended: boolean;
};

function Tile({ label, value, color }: { label: string; value: number | string; color: string }) {
  const scale = useRef(new Animated.Value(1)).current;
  const first = useRef(true);

  // Small "pop" whenever the number changes, so a new scan is noticeable.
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
    <View style={styles.tile}>
      <Animated.Text style={[styles.value, { color, transform: [{ scale }] }]}>
        {value}
      </Animated.Text>
      <Text style={styles.label}>{label}</Text>
    </View>
  );
}

export default function LiveCounts({ counts, error, ended }: Props) {
  if (error) return <Text style={styles.error}>{error}</Text>;

  const dash = '–';
  return (
    <View style={styles.row} accessibilityLabel="Live attendance counts">
      <Tile label="Expected" value={counts ? counts.expected : dash} color={COLORS.textPrimary} />
      <Tile label="Present" value={counts ? counts.present : dash} color="#2E7D32" />
      <Tile label="Late" value={counts ? counts.late : dash} color="#E08A00" />
      <Tile
        label={ended ? 'Absent' : 'Missing'}
        value={counts ? counts.missing : dash}
        color={COLORS.danger}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    width: '100%',
    marginTop: 10,
    marginBottom: 4,
    backgroundColor: COLORS.background,
    borderRadius: 12,
    paddingVertical: 8,
  },
  tile: { flex: 1, alignItems: 'center' },
  value: { fontSize: 22, fontWeight: '800' },
  label: { fontSize: 11, color: COLORS.textSecondary, marginTop: 2 },
  error: { fontSize: 12, color: COLORS.danger, marginTop: 8, textAlign: 'center' },
});
