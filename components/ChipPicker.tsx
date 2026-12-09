import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { COLORS } from '@/constants/colors';
import { CONTROL, FONT, RADII, SEMANTIC } from '@/constants/theme';

export type ChipOption = { value: string; label: string };

const COLUMNS = 3;

/** Splits options into rows of 3 so every tile has exactly the same width. */
function rows<T>(items: readonly T[]): (T | null)[][] {
  const out: (T | null)[][] = [];
  for (let i = 0; i < items.length; i += COLUMNS) {
    const row: (T | null)[] = items.slice(i, i + COLUMNS);
    while (row.length < COLUMNS) row.push(null); // keeps the last row aligned
    out.push(row);
  }
  return out;
}

function Tile({
  label,
  active,
  onPress,
  disabled,
  role,
  wide,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
  disabled?: boolean;
  role: 'radio' | 'checkbox';
  wide?: boolean;
}) {
  return (
    <Pressable
      style={({ pressed }) => [
        styles.tile,
        wide && styles.tileWide,
        active && styles.tileActive,
        pressed && styles.pressed,
        disabled && styles.disabled,
      ]}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole={role}
      accessibilityState={role === 'radio' ? { selected: active, disabled } : { checked: active, disabled }}
      accessibilityLabel={label}
    >
      {active && <Ionicons name="checkmark-circle" size={16} color="#FFFFFF" />}
      <Text
        style={[styles.tileText, active && styles.tileTextActive]}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.8}
      >
        {label}
      </Text>
    </Pressable>
  );
}

type Props = {
  options: readonly ChipOption[];
  value: string | null;
  onChange: (value: string) => void;
  disabled?: boolean;
};

/** Single choice: a grid of equal-width tiles, 3 per row. */
export default function ChipPicker({ options, value, onChange, disabled }: Props) {
  return (
    <View style={styles.grid}>
      {rows(options).map((row, r) => (
        <View key={r} style={styles.row}>
          {row.map((o, i) =>
            o ? (
              <Tile
                key={o.value}
                label={o.label}
                active={o.value === value}
                onPress={() => onChange(o.value)}
                disabled={disabled}
                role="radio"
              />
            ) : (
              <View key={`pad-${i}`} style={styles.pad} />
            )
          )}
        </View>
      ))}
    </View>
  );
}

type MultiProps = {
  options: readonly ChipOption[];
  /** Selected values. Empty means "all". */
  values: readonly string[];
  onChange: (values: string[]) => void;
  /** Label of the tile that clears the selection, e.g. "All programs". */
  allLabel: string;
  disabled?: boolean;
};

/** Multi choice: a full-width "All" tile, then a grid of equal-width tiles. Nothing picked = all. */
export function MultiChipPicker({ options, values, onChange, allLabel, disabled }: MultiProps) {
  const allActive = values.length === 0;

  const toggle = (value: string) => {
    const next = values.includes(value) ? values.filter((v) => v !== value) : [...values, value];
    // Picking every option is the same as "all".
    onChange(next.length === options.length ? [] : next);
  };

  return (
    <View style={styles.grid}>
      <View style={styles.row}>
        <Tile label={allLabel} active={allActive} onPress={() => onChange([])} disabled={disabled} role="checkbox" wide />
      </View>
      {rows(options).map((row, r) => (
        <View key={r} style={styles.row}>
          {row.map((o, i) =>
            o ? (
              <Tile
                key={o.value}
                label={o.label}
                active={values.includes(o.value)}
                onPress={() => toggle(o.value)}
                disabled={disabled}
                role="checkbox"
              />
            ) : (
              <View key={`pad-${i}`} style={styles.pad} />
            )
          )}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { gap: 8 },
  row: { flexDirection: 'row', gap: 8 },
  tile: {
    flex: 1,
    flexBasis: 0,
    height: CONTROL.md - 4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 8,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.card,
  },
  tileWide: { flex: 1 },
  tileActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  tileText: { fontSize: FONT.small + 1, fontWeight: '700', color: COLORS.textSecondary },
  tileTextActive: { color: '#FFFFFF' },
  pad: { flex: 1, flexBasis: 0 },
  pressed: { opacity: 0.85 },
  disabled: { opacity: 0.6 },
});
