import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import AppButton from '@/components/AppButton';
import Badge from '@/components/ui/Badge';
import Card from '@/components/ui/Card';
import EmptyState from '@/components/ui/EmptyState';
import FadeIn from '@/components/ui/FadeIn';
import SectionHeader from '@/components/ui/SectionHeader';
import Skeleton from '@/components/ui/Skeleton';
import StatCard from '@/components/ui/StatCard';
import { COLORS } from '@/constants/colors';
import { FONT, SPACING } from '@/constants/theme';
import { formatDateTime12, formatTime12 } from '@/lib/format';
import { loadStudentHome } from '@/lib/home';
import { useLoad } from '@/lib/useLoad';

type Props = { userId: string; program: string | null; reloadKey: number; onSettled: () => void };

export default function StudentHome({ userId, program, reloadKey, onSettled }: Props) {
  const { data, loading, error, retry } = useLoad(
    () => loadStudentHome(userId, program),
    reloadKey,
    onSettled
  );

  if (loading && !data) {
    return (
      <View>
        <Skeleton height={120} style={styles.gap} />
        <Skeleton height={80} style={styles.gap} />
        <Skeleton height={100} />
      </View>
    );
  }

  if (error && !data) {
    return (
      <Card>
        <EmptyState icon="cloud-offline-outline" title="Could not load your dashboard" text={error} />
        <AppButton title="Try again" icon="refresh-outline" onPress={retry} />
      </Card>
    );
  }

  if (!data) return null;
  const event = data.nowEvent ?? data.nextEvent;

  return (
    <View>
      <FadeIn>
        {event ? (
          <Card>
            <Badge label={data.nowEvent ? 'Happening now' : 'Next event'} tone={data.nowEvent ? 'open' : 'info'} />
            <Text style={styles.eventTitle}>{event.title}</Text>
            <Text style={styles.meta}>
              {event.start_time ? formatDateTime12(event.start_time) : 'No start time'}
              {event.end_time ? ` – ${formatTime12(event.end_time)}` : ''}
            </Text>
            {event.venue ? <Text style={styles.meta}>{event.venue}</Text> : null}
            {data.nowEvent && (
              <View style={styles.cta}>
                <AppButton
                  theme="primary"
                  title="Scan to check in"
                  icon="qr-code-outline"
                  onPress={() => router.push('/scan')}
                />
              </View>
            )}
          </Card>
        ) : (
          <Card>
            <EmptyState
              icon="calendar-outline"
              title="No events for you right now"
              text="When your program has an event, it shows up here."
            />
          </Card>
        )}
      </FadeIn>

      <SectionHeader title="My attendance" />
      <FadeIn delay={80}>
        <View style={styles.statsRow}>
          <StatCard label="Present" value={data.present} icon="checkmark-circle-outline" color="#2E7D32" />
          <StatCard label="Late" value={data.late} icon="time-outline" color="#B26A00" />
          <StatCard label="Absent" value={data.absent} icon="close-circle-outline" color={COLORS.danger} />
        </View>
        {data.rate !== null && (
          <View style={styles.rateBox}>
            <View style={styles.rateTrack}>
              <View style={[styles.rateFill, { width: `${data.rate}%` }]} />
            </View>
            <Text style={styles.rateText}>{data.rate}% attendance rate</Text>
          </View>
        )}
      </FadeIn>

      <SectionHeader title="Recent check-ins" actionLabel="View all" onAction={() => router.push('/history')} />
      <FadeIn delay={160}>
        {data.recent.length === 0 ? (
          <Card>
            <EmptyState icon="time-outline" title="No check-ins yet" text="Scan a QR code at an event to get started." />
          </Card>
        ) : (
          <Card>
            {data.recent.slice(0, 2).map((r, i) => (
              <View key={r.id} style={[styles.recentRow, i > 0 && styles.recentBorder]}>
                <View style={styles.recentText}>
                  <Text style={styles.recentTitle} numberOfLines={1}>{r.eventTitle}</Text>
                  <Text style={styles.meta}>{formatDateTime12(r.scannedAt)}</Text>
                </View>
                <Badge label={r.status === 'late' ? 'Late' : 'Present'} tone={r.status === 'late' ? 'late' : 'present'} />
              </View>
            ))}
          </Card>
        )}
      </FadeIn>
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { marginBottom: SPACING.md },
  eventTitle: { fontSize: FONT.heading, fontWeight: '700', color: COLORS.textPrimary, marginTop: SPACING.sm },
  meta: { fontSize: FONT.small, color: COLORS.textSecondary, marginTop: 2 },
  cta: { marginTop: SPACING.lg, marginBottom: -SPACING.sm },
  statsRow: { flexDirection: 'row', gap: SPACING.sm },
  rateBox: { marginTop: SPACING.md },
  rateTrack: { height: 8, borderRadius: 4, backgroundColor: COLORS.border, overflow: 'hidden' },
  rateFill: { height: 8, backgroundColor: COLORS.primary },
  rateText: { fontSize: FONT.small, color: COLORS.textSecondary, marginTop: 6 },
  recentRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: SPACING.sm },
  recentBorder: { borderTopWidth: 1, borderTopColor: COLORS.border },
  recentText: { flex: 1, paddingRight: SPACING.md },
  recentTitle: { fontSize: FONT.body, fontWeight: '600', color: COLORS.textPrimary },
});
