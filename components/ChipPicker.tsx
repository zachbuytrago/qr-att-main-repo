import { Pressable, StyleSheet, Text, View } from 'react-native';

import { COLORS } from '@/constants/colors';

export type ChipOption = { value: string; label: string };

type Props = {
  options: readonly ChipOption[];
  value: string | null;
  onChange: (value: string) => void;
  disabled?: boolean;
};

/** Single-choice row of chips that wraps onto new lines. */
export default function ChipPicker({ options, value, onChange, disabled }: Props) {
  return (
    <View style={styles.row}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <Pressable
            key={o.value}
            style={[styles.chip, active && styles.chipActive, disabled && styles.disabled]}
            onPress={() => onChange(o.value)}
            disabled={disabled}
            accessibilityRole="radio"
            accessibilityState={{ selected: active, disabled }}
          >
            <Text style={[styles.chipText, active && styles.chipTextActive]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

type MultiProps = {
  options: readonly ChipOption[];
  /** Selected values. Empty means "all". */
  values: readonly string[];
  onChange: (values: string[]) => void;
  /** Label of the chip that clears the selection, e.g. "All programs". */
  allLabel: string;
  disabled?: boolean;
};

/** Multi-choice chips with an "All" chip; picking nothing means all. */
export function MultiChipPicker({ options, values, onChange, allLabel, disabled }: MultiProps) {
  const allActive = values.length === 0;

  const toggle = (value: string) => {
    const next = values.includes(value)
      ? values.filter((v) => v !== value)
      : [...values, value];
    // Picking every option is the same as "all".
    onChange(next.length === options.length ? [] : next);
  };

  const chip = (key: string, label: string, active: boolean, onPress: () => void) => (
    <Pressable
      key={key}
      style={[styles.chip, active && styles.chipActive, disabled && styles.disabled]}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: active, disabled }}
    >
      <Text style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
    </Pressable>
  );

  return (
    <View style={styles.row}>
      {chip('__all__', allLabel, allActive, () => onChange([]))}
      {options.map((o) => chip(o.value, o.label, values.includes(o.value), () => toggle(o.value)))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    backgroundColor: COLORS.card,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: 8,
    paddingHorizontal: 14,
  },
  chipActive: {
    backgroundColor: COLORS.primary + '14',
    borderColor: COLORS.primary,
  },
  chipText: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  chipTextActive: {
    fontWeight: '700',
    color: COLORS.primary,
  },
  disabled: {
    opacity: 0.6,
  },
});
