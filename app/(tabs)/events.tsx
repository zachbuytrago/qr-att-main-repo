import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, SectionList, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

import AppButton from '@/components/AppButton';
import Badge from '@/components/ui/Badge';
import Card from '@/components/ui/Card';
import EmptyState from '@/components/ui/EmptyState';
import FadeIn from '@/components/ui/FadeIn';
import Skeleton from '@/components/ui/Skeleton';
import { COLORS } from '@/constants/colors';
import { FONT, SPACING, type Tone } from '@/constants/theme';
import { useAuth } from '@/lib/auth';
import { useRealtimeRefresh } from '@/lib/realtime';
import {
  getEventsForStudent,
  getEventState,
  type CloudEvent,
  type EventState,
} from '@/lib/events';
import { formatDateTime12 } from '@/lib/format';
import { isEligible } from '@/lib/home';
import { getProfile } from '@/lib/profiles';
import { targetLabel } from '@/lib/programs';

type Filter = 'available' | 'past';

const STATE_LABEL: Record<EventState, string> = {
  ongoing: 'Open now',
  upcoming: 'Upcoming',
  ended: 'Ended',
  closed: 'Closed',
};

const STATE_TONE: Record<EventState, Tone> = {
  ongoing: 'open',
  upcoming: 'info',
  ended: 'closed',
  closed: 'absent',
};

type Row = { event: CloudEvent; state: EventState };

function when(iso: string | null) {
  return iso ? formatDateTime12(iso) : null;
}

export default function EventsScreen() {
  const { user } = useAuth();

  const [events, setEvents] = useState<CloudEvent[]>([]);
  const [attended, setAttended] = useState<Set<string>>(new Set());
  const [program, setProgram] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('available');

  const [tick, setTick] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setTick(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    const [result, profile] = await Promise.all([getEventsForStudent(user.id), getProfile(user.id)]);
    setEvents(result.events);
    setAttended(new Set(result.attendedIds));
    setProgram(profile?.program ?? null);
    setError(result.error);
    setLoading(false);
  }, [user]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  useRealtimeRefresh('student-events', ['events', 'attendance'], load);

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const startMs = (e: CloudEvent) => (e.start_time ? new Date(e.start_time).getTime() : 0);

  // "Happening now" and "Coming up" for Available; one list for Past.
  const sections = useMemo(() => {
    const rows: Row[] = events.map((event) => ({ event, state: getEventState(event, tick) }));

    if (filter === 'available') {
      const now = rows.filter((r) => r.state === 'ongoing').sort((a, b) => startMs(a.event) - startMs(b.event));
      const next = rows.filter((r) => r.state === 'upcoming').sort((a, b) => startMs(a.event) - startMs(b.event));
      return [
        ...(now.length ? [{ title: 'Happening now', data: now }] : []),
        ...(next.length ? [{ title: 'Coming up', data: next }] : []),
      ];
    }

    const past = rows
      .filter((r) => r.state === 'ended' || r.state === 'closed')
      .sort((a, b) => startMs(b.event) - startMs(a.event));
    return past.length ? [{ title: 'Past & closed', data: past }] : [];
  }, [events, filter, tick]);

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Events</Text>

      <View style={styles.filterRow}>
        {(['available', 'past'] as Filter[]).map((f) => (
          <Pressable
            key={f}
            style={[styles.chip, filter === f && styles.chipActive]}
            onPress={() => setFilter(f)}
            accessibilityRole="button"
            accessibilityState={{ selected: filter === f }}
          >
            <Text style={[styles.chipText, filter === f && styles.chipTextActive]}>
              {f === 'available' ? 'Available' : 'Past & Closed'}
            </Text>
          </Pressable>
        ))}
      </View>

      {loading ? (
        <View style={styles.skeletons}>
          <Skeleton height={120} />
          <Skeleton height={120} />
          <Skeleton height={120} />
        </View>
      ) : error ? (
        <View style={styles.centerBox}>
          <Ionicons name="alert-circle-outline" size={40} color={COLORS.danger} />
          <Text style={styles.errorText}>Could not load events: {error}</Text>
          <AppButton title="Try Again" icon="refresh" onPress={load} />
        </View>
      ) : (
        <SectionList
          sections={sections}
          keyExtractor={(item) => item.event.id}
          contentContainerStyle={styles.list}
          stickySectionHeadersEnabled={false}
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
          ListEmptyComponent={
            <EmptyState
              icon="calendar-outline"
              title={filter === 'available' ? 'No open or upcoming events' : 'No past events yet'}
              text={
                filter === 'available'
                  ? 'New events from your teachers show up here. Pull down to refresh.'
                  : 'Events that have ended or been closed show up here.'
              }
            />
          }
          renderSectionHeader={({ section }) => (
            <Text style={styles.sectionTitle}>{section.title}</Text>
          )}
          renderItem={({ item, index }) => {
            const { event, state } = item;
            const didAttend = attended.has(event.id);
            const eligible = isEligible(event, program);
            const start = when(event.start_time);
            const end = when(event.end_time);

            return (
              <FadeIn delay={Math.min(index, 7) * 60} style={styles.cardWrap}>
                <Card>
                  <View style={styles.cardHeader}>
                    <Text style={styles.cardTitle} numberOfLines={2}>
                      {event.title}
                    </Text>
                    <Badge label={STATE_LABEL[state]} tone={STATE_TONE[state]} />
                  </View>

                  {start && (
                    <Text style={styles.meta}>
                      <Ionicons name="time-outline" size={13} /> {start}
                      {end ? `  →  ${end}` : ''}
                    </Text>
                  )}
                  {event.venue && (
                    <Text style={styles.meta}>
                      <Ionicons name="location-outline" size={13} /> {event.venue}
                    </Text>
                  )}
                  <Text style={styles.meta}>
                    <Ionicons name="school-outline" size={13} /> For: {targetLabel(event.target_programs)}
                  </Text>
                  {event.description ? <Text style={styles.description}>{event.description}</Text> : null}

                  <View style={styles.tagRow}>
                    <Badge
                      label={eligible ? 'For your program' : 'Not for your program'}
                      tone={eligible ? 'info' : 'absent'}
                    />
                  </View>

                  {didAttend ? (
                    <View style={styles.attendedRow}>
                      <Ionicons name="checkmark-circle" size={18} color="#2E7D32" />
                      <Text style={styles.attendedText}>You attended this event</Text>
                    </View>
                  ) : state === 'ongoing' && eligible ? (
                    <View style={styles.action}>
                      <AppButton
                        theme="primary"
                        title="Scan to Attend"
                        icon="qr-code-outline"
                        onPress={() => router.push('/scan')}
                      />
                    </View>
                  ) : null}
                </Card>
              </FadeIn>
            );
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background, paddingTop: 16 },
  title: {
    fontSize: 24,
    fontWeight: '700',
    color: COLORS.textPrimary,
    paddingHorizontal: 20,
    marginBottom: 12,
  },
  filterRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 20, marginBottom: 4 },
  chip: {
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.card,
  },
  chipActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  chipText: { fontSize: 14, fontWeight: '600', color: COLORS.textPrimary },
  chipTextActive: { color: COLORS.textOnPrimary },
  skeletons: { padding: 20, gap: SPACING.md },
  list: { padding: 20, paddingTop: 4, flexGrow: 1 },
  sectionTitle: {
    fontSize: FONT.title,
    fontWeight: '700',
    color: COLORS.textPrimary,
    marginTop: SPACING.lg,
    marginBottom: SPACING.sm,
  },
  cardWrap: { marginBottom: SPACING.md },
  centerBox: { alignItems: 'center', justifyContent: 'center', padding: 24, gap: 8 },
  errorText: { fontSize: 14, color: COLORS.danger, textAlign: 'center', marginBottom: 8 },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 8,
    marginBottom: 6,
  },
  cardTitle: { flex: 1, fontSize: 17, fontWeight: '700', color: COLORS.textPrimary },
  meta: { fontSize: 13, color: COLORS.textSecondary, marginTop: 3 },
  description: { fontSize: 14, color: COLORS.textPrimary, marginTop: 8, lineHeight: 20 },
  tagRow: { flexDirection: 'row', marginTop: SPACING.md },
  attendedRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 12 },
  attendedText: { fontSize: 14, fontWeight: '600', color: '#2E7D32' },
  action: { marginTop: 12, marginBottom: -SPACING.sm },
});
