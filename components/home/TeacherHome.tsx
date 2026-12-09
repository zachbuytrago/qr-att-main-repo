import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import AppButton from '@/components/AppButton';
import Button from '@/components/ui/Button';
import LiveCounts from '@/components/LiveCounts';
import Badge from '@/components/ui/Badge';
import Card from '@/components/ui/Card';
import EmptyState from '@/components/ui/EmptyState';
import FadeIn from '@/components/ui/FadeIn';
import SectionHeader from '@/components/ui/SectionHeader';
import Skeleton from '@/components/ui/Skeleton';
import StatCard from '@/components/ui/StatCard';
import { COLORS } from '@/constants/colors';
import { FONT, SPACING } from '@/constants/theme';
import type { CloudEvent } from '@/lib/events';
import { formatTime12 } from '@/lib/format';
import { loadTeacherHome } from '@/lib/home';
import { useLiveCounts } from '@/lib/liveCounts';
import { targetLabel } from '@/lib/programs';
import { useLoad } from '@/lib/useLoad';

type Props = {
  userId: string;
  approved: boolean;
  reloadKey: number;
  onSettled: () => void;
};

function LiveEventCard({ event }: { event: CloudEvent }) {
  const live = useLiveCounts(event);
  return (
    <Card style={styles.liveCard} onPress={() => router.push('/teacher')} accessibilityLabel={`Open ${event.title}`}>
      <Badge label="Live now" tone="open" />
      <Text style={styles.eventTitle}>{event.title}</Text>
      <Text style={styles.meta}>
        {targetLabel(event.target_programs)}
        {event.end_time ? ` · until ${formatTime12(event.end_time)}` : ''}
      </Text>
      <LiveCounts counts={live.counts} error={live.error} ended={false} />
    </Card>
  );
}

export default function TeacherHome({ userId, approved, reloadKey, onSettled }: Props) {
  const { data, loading, error, retry } = useLoad(
    () => (approved ? loadTeacherHome(userId) : Promise.resolve(null)),
    reloadKey,
    onSettled
  );

  if (!approved) {
    return (
      <FadeIn>
        <Card>
          <Badge label="Pending approval" tone="pending" />
          <Text style={styles.eventTitle}>Waiting for an administrator</Text>
          <Text style={styles.meta}>
            Your teacher account must be approved before you can create events and show QR codes.
            Pull down to check again.
          </Text>
        </Card>
      </FadeIn>
    );
  }

  if (loading && !data) {
    return (
      <View>
        <Skeleton height={140} style={styles.gap} />
        <Skeleton height={70} />
      </View>
    );
  }

  if (error && !data) {
    return (
      <Card>
        <EmptyState icon="cloud-offline-outline" title="Could not load your events" text={error} />
        <AppButton title="Try again" icon="refresh-outline" onPress={retry} />
      </Card>
    );
  }

  if (!data) return null;

  return (
    <View>
      <FadeIn>
        <View style={styles.statsRow}>
          <StatCard label="Live now" value={data.live.length} icon="radio-outline" color="#2E7D32" />
          <StatCard label="Upcoming" value={data.upcomingCount} icon="calendar-outline" color={COLORS.primary} />
          <StatCard label="All events" value={data.totalCount} icon="clipboard-outline" />
        </View>
      </FadeIn>

      <SectionHeader title="Live events" />
      {data.live.length === 0 ? (
        <FadeIn delay={80}>
          <Card>
            <EmptyState
              icon="radio-outline"
              title="Nothing is live right now"
              text="Create an event, or open one to show its rotating QR code."
            />
          </Card>
        </FadeIn>
      ) : (
        data.live.map((e, i) => (
          <FadeIn key={e.id} delay={80 + i * 80}>
            <LiveEventCard event={e} />
          </FadeIn>
        ))
      )}

      <View style={styles.actions}>
        <Button grow variant="primary" icon="add-circle-outline" title="Events" onPress={() => router.push('/teacher')} />
        <Button grow icon="time-outline" title="Records" onPress={() => router.push('/history')} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { marginBottom: SPACING.md },
  liveCard: { marginBottom: SPACING.md },
  statsRow: { flexDirection: 'row', gap: SPACING.sm },
  eventTitle: { fontSize: FONT.title, fontWeight: '700', color: COLORS.textPrimary, marginTop: SPACING.sm },
  meta: { fontSize: FONT.small, color: COLORS.textSecondary, marginTop: 2 },
  actions: { flexDirection: 'row', gap: SPACING.sm, marginTop: SPACING.lg },
});
