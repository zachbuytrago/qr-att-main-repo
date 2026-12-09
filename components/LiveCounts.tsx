import { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';

import { COLORS } from '@/constants/colors';
import type { LiveCounts as Counts } from '@/lib/liveCounts';

type Props = {
  counts: Counts | null;
  error?: string | null;
  /** Once the event is over, "missing" students are really absent. */
  ended: boolean;
  /** 'projector' = big numbers on a dark background (fullscreen QR). */
  variant?: 'light' | 'projector';
};

type TileColors = { expected: string; present: string; late: string; missing: string };

const LIGHT: TileColors = {
  expected: COLORS.textPrimary,
  present: '#2E7D32',
  late: '#E08A00',
  missing: COLORS.danger,
};

// Lighter shades so the numbers stay readable on a black projector screen.
const DARK: TileColors = {
  expected: '#FFFFFF',
  present: '#66BB6A',
  late: '#FFB74D',
  missing: '#EF5350',
};

function Tile({
  label,
  value,
  color,
  big,
  labelColor,
}: {
  label: string;
  value: number | string;
  color: string;
  big: boolean;
  labelColor: string;
}) {
  const scale = useRef(new Animated.Value(1)).current;
  const first = useRef(true);

  // Small "pop" whenever the number changes, so a new scan is noticeable.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    Animated.sequence([
      Animated.timing(scale, { toValue: 1.2, duration: 120, useNativeDriver: true }),
      Animated.timing(scale, { toValue: 1, duration: 160, useNativeDriver: true }),
    ]).start();
  }, [value, scale]);

  return (
    <View style={styles.tile}>
      <Animated.Text
        style={[big ? styles.valueBig : styles.value, { color, transform: [{ scale }] }]}
      >
        {value}
      </Animated.Text>
      <Text style={[big ? styles.labelBig : styles.label, { color: labelColor }]}>{label}</Text>
    </View>
  );
}

export default function LiveCounts({ counts, error, ended, variant = 'light' }: Props) {
  const big = variant === 'projector';
  const colors = big ? DARK : LIGHT;
  const labelColor = big ? '#CCCCCC' : COLORS.textSecondary;

  if (error) return <Text style={styles.error}>{error}</Text>;

  const dash = '–';
  return (
    <View
      style={[styles.row, big && styles.rowBig]}
      accessibilityLabel="Live attendance counts"
    >
      <Tile big={big} labelColor={labelColor} label="Expected" value={counts ? counts.expected : dash} color={colors.expected} />
      <Tile big={big} labelColor={labelColor} label="Present" value={counts ? counts.present : dash} color={colors.present} />
      <Tile big={big} labelColor={labelColor} label="Late" value={counts ? counts.late : dash} color={colors.late} />
      <Tile
        big={big}
        labelColor={labelColor}
        label={ended ? 'Absent' : 'Missing'}
        value={counts ? counts.missing : dash}
        color={colors.missing}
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
  rowBig: {
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderRadius: 16,
    paddingVertical: 14,
    marginTop: 0,
  },
  tile: { flex: 1, alignItems: 'center' },
  value: { fontSize: 22, fontWeight: '800' },
  valueBig: { fontSize: 44, fontWeight: '800' },
  label: { fontSize: 11, marginTop: 2 },
  labelBig: { fontSize: 14, marginTop: 2 },
  error: { fontSize: 12, color: COLORS.danger, marginTop: 8, textAlign: 'center' },
});
