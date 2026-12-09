import Ionicons from '@expo/vector-icons/Ionicons';
import { StyleSheet, Text, View } from 'react-native';

import { FONT, RADII, SEMANTIC } from '@/constants/theme';

export type PillKind =
  | 'present'
  | 'late'
  | 'absent'
  | 'missed'
  | 'uniform-ok'
  | 'uniform-bad'
  | 'uniform-none';

const LOOK: Record<
  PillKind,
  { label: string; icon: keyof typeof Ionicons.glyphMap; fg: string; bg: string; outline?: boolean }
> = {
  present: { label: 'Present', icon: 'checkmark-circle', fg: SEMANTIC.success, bg: SEMANTIC.successBg },
  late: { label: 'Late', icon: 'time', fg: SEMANTIC.warning, bg: SEMANTIC.warningBg },
  absent: { label: 'Absent', icon: 'close-circle', fg: SEMANTIC.danger, bg: SEMANTIC.dangerBg },
  missed: { label: 'Missed', icon: 'close-circle', fg: SEMANTIC.danger, bg: SEMANTIC.dangerBg },
  'uniform-ok': { label: 'In uniform', icon: 'shirt', fg: '#FFFFFF', bg: SEMANTIC.success },
  'uniform-bad': { label: 'Not in uniform', icon: 'shirt', fg: '#FFFFFF', bg: SEMANTIC.danger },
  'uniform-none': { label: 'Not checked', icon: 'shirt-outline', fg: SEMANTIC.neutral, bg: 'transparent', outline: true },
};

/** Uniform result as a pill kind (null = not checked). */
export function uniformKind(u: 'compliant' | 'noncompliant' | null | undefined): PillKind {
  return u === 'compliant' ? 'uniform-ok' : u === 'noncompliant' ? 'uniform-bad' : 'uniform-none';
}

/** Big, icon-led status pill. Uniform pills are solid so they stand out from attendance pills. */
export default function StatusPill({ kind, label }: { kind: PillKind; label?: string }) {
  const l = LOOK[kind];
  return (
    <View
      style={[
        styles.pill,
        { backgroundColor: l.bg, borderColor: l.outline ? SEMANTIC.neutral : l.bg },
        l.outline && styles.outline,
      ]}
      accessibilityLabel={label ?? l.label}
    >
      <Ionicons name={l.icon} size={15} color={l.fg} />
      <Text style={[styles.text, { color: l.fg }]} numberOfLines={1}>
        {label ?? l.label}
      </Text>
    </View>
  );
}

/** Left-edge color for a record card, so status is visible at a glance. */
export function stripeColor(kind: PillKind): string {
  switch (kind) {
    case 'present':
    case 'uniform-ok':
      return SEMANTIC.success;
    case 'late':
      return SEMANTIC.warning;
    case 'absent':
    case 'missed':
    case 'uniform-bad':
      return SEMANTIC.danger;
    default:
      return SEMANTIC.neutralBg;
  }
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    paddingHorizontal: 10,
    height: 28,
    borderRadius: RADII.pill,
    borderWidth: 1.5,
  },
  outline: { borderStyle: 'dashed' },
  text: { fontSize: FONT.small, fontWeight: '700' },
});
