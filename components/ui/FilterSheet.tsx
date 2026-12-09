import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { COLORS } from '@/constants/colors';
import { CONTROL, FONT, RADII, SEMANTIC } from '@/constants/theme';

export type FilterOption = { value: string; label: string };

type Props = {
  /** Shown on the button and as the sheet title, e.g. "Program". */
  title: string;
  options: FilterOption[];
  value: string;
  onChange: (value: string) => void;
  /** The value that means "no filter" (shown as a plain button). */
  allValue?: string;
};

/** A "Filter" button that opens a bottom sheet with one list of choices. */
export default function FilterSheet({ title, options, value, onChange, allValue = 'all' }: Props) {
  const [open, setOpen] = useState(false);
  const insets = useSafeAreaInsets();
  const current = options.find((o) => o.value === value);
  const active = value !== allValue;

  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`${title} filter: ${current?.label ?? 'All'}`}
        style={[styles.button, active && styles.buttonActive]}
      >
        <Ionicons name="options-outline" size={18} color={active ? '#FFFFFF' : COLORS.primary} />
        <Text style={[styles.buttonText, active && styles.buttonTextActive]} numberOfLines={1}>
          {active ? current?.label ?? title : title}
        </Text>
        <Ionicons name="chevron-down" size={16} color={active ? '#FFFFFF' : COLORS.primary} />
      </Pressable>

      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setOpen(false)} accessibilityLabel="Close" />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]}>
          <View style={styles.handle} />
          <View style={styles.sheetHeader}>
            <Text style={styles.sheetTitle}>{title}</Text>
            {active && (
              <Pressable
                onPress={() => {
                  onChange(allValue);
                  setOpen(false);
                }}
                hitSlop={8}
              >
                <Text style={styles.clear}>Clear</Text>
              </Pressable>
            )}
          </View>
          <ScrollView style={styles.list}>
            {options.map((o) => {
              const selected = o.value === value;
              return (
                <Pressable
                  key={o.value}
                  style={[styles.row, selected && styles.rowSelected]}
                  onPress={() => {
                    onChange(o.value);
                    setOpen(false);
                  }}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                >
                  <Text style={[styles.rowText, selected && styles.rowTextSelected]}>{o.label}</Text>
                  <Ionicons
                    name={selected ? 'radio-button-on' : 'radio-button-off'}
                    size={22}
                    color={selected ? COLORS.primary : COLORS.border}
                  />
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  button: {
    height: CONTROL.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.card,
  },
  buttonActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  buttonText: { fontSize: FONT.small, fontWeight: '700', color: COLORS.primary, maxWidth: 140 },
  buttonTextActive: { color: '#FFFFFF' },
  backdrop: { flex: 1, backgroundColor: 'rgba(60,47,47,0.35)' },
  sheet: {
    backgroundColor: COLORS.card,
    borderTopLeftRadius: RADII.lg + 4,
    borderTopRightRadius: RADII.lg + 4,
    paddingHorizontal: 20,
    paddingTop: 10,
    maxHeight: '70%',
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: COLORS.border,
    marginBottom: 12,
  },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  sheetTitle: { fontSize: FONT.title, fontWeight: '800', color: COLORS.textPrimary },
  clear: { fontSize: FONT.small, fontWeight: '700', color: COLORS.primary },
  list: { flexGrow: 0 },
  row: {
    minHeight: CONTROL.md + 4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    borderRadius: RADII.sm,
  },
  rowSelected: { backgroundColor: SEMANTIC.primarySoft },
  rowText: { fontSize: FONT.body, color: COLORS.textPrimary },
  rowTextSelected: { fontWeight: '700', color: COLORS.primary },
});
