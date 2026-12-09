import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';

import { COLORS } from '@/constants/colors';
import { FONT, RADII, SPACING, TONES, type Tone } from '@/constants/theme';
import FadeIn from '@/components/ui/FadeIn';
import Badge from '@/components/ui/Badge';
import { THRESHOLDS, type CheckSeverity, type SmartCheck } from '@/lib/smartChecks';

const TONE: Record<CheckSeverity, Tone> = { alert: 'absent', watch: 'late', good: 'present' };
const LABEL: Record<CheckSeverity, string> = { alert: 'Needs attention', watch: 'Keep an eye', good: 'All clear' };
const ICON: Record<CheckSeverity, keyof typeof Ionicons.glyphMap> = {
  alert: 'alert-circle',
  watch: 'eye',
  good: 'checkmark-circle',
};

/** Rule-based flags from the analytics numbers. Not an AI model. */
export default function SmartChecks({ checks }: { checks: SmartCheck[] }) {
  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Ionicons name="sparkles" size={16} color={COLORS.primary} />
        <Text style={styles.title}>Smart checks</Text>
      </View>
      <Text style={styles.sub}>
        Automatic rules on your attendance data. Flags below {THRESHOLDS.lowAttendance}% attendance,
        over {THRESHOLDS.highLate}% late, or falling trends.
      </Text>
      {checks.map((c, i) => (
        <FadeIn key={c.id} delay={i * 60}>
          <View style={[styles.row, { backgroundColor: TONES[TONE[c.severity]].bg }]}>
            <Ionicons name={ICON[c.severity]} size={22} color={TONES[TONE[c.severity]].fg} />
            <View style={styles.body}>
              <Text style={styles.rowTitle}>{c.title}</Text>
              <Text style={styles.rowDetail}>{c.detail}</Text>
              <Badge label={LABEL[c.severity]} tone={TONE[c.severity]} />
            </View>
          </View>
        </FadeIn>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 14,
    marginTop: 14,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: { fontSize: 15, fontWeight: '700', color: COLORS.textPrimary },
  sub: { fontSize: FONT.caption, color: COLORS.textSecondary, marginTop: 2, marginBottom: SPACING.xs },
  row: {
    flexDirection: 'row',
    gap: SPACING.md,
    padding: SPACING.md,
    borderRadius: RADII.md,
    marginTop: SPACING.sm,
  },
  body: { flex: 1, gap: 3 },
  rowTitle: { fontSize: FONT.body, fontWeight: '700', color: COLORS.textPrimary },
  rowDetail: { fontSize: FONT.small, color: COLORS.textSecondary, marginBottom: 4 },
});
