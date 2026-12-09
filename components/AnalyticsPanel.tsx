import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import SmartChecks from '@/components/SmartChecks';
import { COLORS } from '@/constants/colors';
import {
  attendanceRate,
  getAdminAnalytics,
  lateRate,
  uniformRate,
  type AdminAnalytics,
  type EventAnalytics,
} from '@/lib/analytics';
import { runSmartChecks } from '@/lib/smartChecks';

const LATE_COLOR = '#C77700'; // same "Late" color as the attendance pills
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function shortDate(iso: string) {
  const d = new Date(iso);
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`;
}

type Props = {
  /** Change this (e.g. total scan count) to reload the numbers. */
  refreshKey?: number;
};

/** Admin analytics: attendance % and late % by program, top events, recent trend. */
export default function AnalyticsPanel({ refreshKey }: Props) {
  const [data, setData] = useState<AdminAnalytics | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [pickedTrend, setPickedTrend] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await getAdminAnalytics());
      setError(null);
    } catch (e: any) {
      setError(e?.message ?? 'Could not load analytics.');
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={COLORS.primary} />
        <Text style={styles.muted}>Loading analytics...</Text>
      </View>
    );
  }

  if (error || !data) {
    return (
      <Pressable style={styles.center} onPress={load}>
        <Text style={[styles.muted, { color: COLORS.danger }]}>
          {error ?? 'Could not load analytics.'} Tap to retry.
        </Text>
      </Pressable>
    );
  }

  if (data.totals.events === 0) {
    return (
      <View style={styles.center}>
        <Text style={styles.muted}>
          No events have started yet. Analytics appear after the first event.
        </Text>
      </View>
    );
  }

  const checks = runSmartChecks(data);
  const overall = attendanceRate(data.totals);
  const overallLate = lateRate(data.totals);
  const picked: EventAnalytics | null =
    pickedTrend !== null ? data.trend[pickedTrend] ?? null : null;

  return (
    <View>
      {/* ---------------- Headline numbers ---------------- */}
      <View style={styles.tileRow}>
        <Tile value={overall === null ? '–' : `${overall}%`} label="Attendance" />
        <Tile value={overallLate === null ? '–' : `${overallLate}%`} label="Late" />
        <Tile value={String(data.totals.students)} label="Students" />
        <Tile value={String(data.totals.events)} label="Events" />
      </View>
      <Text style={styles.note}>
        {data.totals.attended} of {data.totals.expected} expected check-ins across past and
        ongoing events.
      </Text>

      <SmartChecks checks={checks} />

      {/* ---------------- Attendance by program ---------------- */}
      <Section title="Attendance by program">
        {data.byProgram.map((p) => {
          const rate = attendanceRate(p);
          return (
            <BarRow
              key={p.program}
              label={p.program}
              percent={rate}
              color={COLORS.primary}
              detail={rate === null ? 'no events' : `${rate}%  ·  ${p.attended}/${p.expected}`}
            />
          );
        })}
      </Section>

      {/* ---------------- Uniform compliance by program ---------------- */}
      {data.totals.uniform_checked !== undefined && (
        <Section
          title="Uniform compliance by program"
          subtitle="In-uniform share of check-ins that have a uniform result (kiosk or teacher). QR check-ins stay Not checked."
        >
          {data.byProgram.map((p) => {
            const rate = uniformRate(p);
            return (
              <BarRow
                key={p.program}
                label={p.program}
                percent={rate}
                color="#2E7D5B"
                detail={
                  rate === null
                    ? 'not checked'
                    : `${rate}%  ·  ${p.uniform_compliant ?? 0}/${p.uniform_checked} checked`
                }
              />
            );
          })}
          <Text style={styles.note}>
            Campus: {uniformRate(data.totals) ?? '–'}% in uniform · {data.totals.uniform_checked ?? 0} of{' '}
            {data.totals.attended} check-ins have a uniform result.
          </Text>
        </Section>
      )}

      {/* ---------------- Late by program ---------------- */}
      <Section title="Late arrivals by program" subtitle="Share of each program's check-ins that were late">
        {data.byProgram.map((p) => {
          const rate = lateRate(p);
          return (
            <BarRow
              key={p.program}
              label={p.program}
              percent={rate}
              color={LATE_COLOR}
              detail={rate === null ? 'no check-ins' : `${rate}%  ·  ${p.late} late`}
            />
          );
        })}
      </Section>

      {/* ---------------- Most attended events ---------------- */}
      <Section title="Most attended events">
        {data.topEvents.map((e, i) => {
          const rate = attendanceRate(e);
          return (
            <View key={e.code} style={[styles.eventRow, i > 0 && styles.divider]}>
              <Text style={styles.rank}>{i + 1}</Text>
              <View style={styles.eventBody}>
                <Text style={styles.eventTitle} numberOfLines={1}>
                  {e.title}
                </Text>
                <Text style={styles.muted}>
                  {shortDate(e.start_time)}  ·  {e.attended}/{e.expected} attended  ·  {e.late} late
                </Text>
              </View>
              <Text style={styles.eventRate}>{rate === null ? '–' : `${rate}%`}</Text>
            </View>
          );
        })}
      </Section>

      {/* ---------------- Trend (recent events) ---------------- */}
      <Section title="Attendance trend" subtitle="Last 8 events, oldest to newest. Tap a bar for details.">
        <View style={styles.trendChart}>
          {data.trend.map((e, i) => {
            const rate = attendanceRate(e) ?? 0;
            const active = pickedTrend === i;
            return (
              <Pressable
                key={e.code}
                style={styles.trendCol}
                onPress={() => setPickedTrend(active ? null : i)}
                hitSlop={4}
                accessibilityLabel={`${e.title}, ${rate}% attendance`}
              >
                <Text style={styles.trendValue}>{rate}%</Text>
                <View style={styles.trendTrack}>
                  <View
                    style={[
                      styles.trendFill,
                      { height: `${Math.max(rate, 2)}%` },
                      active && styles.trendFillActive,
                    ]}
                  />
                </View>
                <Text style={styles.trendLabel} numberOfLines={1}>
                  {shortDate(e.start_time)}
                </Text>
              </Pressable>
            );
          })}
        </View>
        {picked && (
          <View style={styles.trendDetail}>
            <Text style={styles.eventTitle}>{picked.title}</Text>
            <Text style={styles.muted}>
              {shortDate(picked.start_time)}  ·  {picked.attended}/{picked.expected} attended  ·{' '}
              {picked.late} late
            </Text>
          </View>
        )}
      </Section>

      <Text style={styles.note}>
        Expected counts use each student&apos;s current program. Events count once they have
        started.
      </Text>
    </View>
  );
}

function Tile({ value, label }: { value: string; label: string }) {
  return (
    <View style={styles.tile}>
      <Text style={styles.tileValue}>{value}</Text>
      <Text style={styles.tileLabel}>{label}</Text>
    </View>
  );
}

function Section({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>{title}</Text>
      {subtitle && <Text style={styles.cardSubtitle}>{subtitle}</Text>}
      {children}
    </View>
  );
}

function BarRow({
  label,
  percent,
  color,
  detail,
}: {
  label: string;
  percent: number | null;
  color: string;
  detail: string;
}) {
  return (
    <View style={styles.barRow}>
      <Text style={styles.barLabel}>{label}</Text>
      <View style={styles.barBody}>
        <View style={styles.barTrack}>
          {percent !== null && percent > 0 && (
            <View style={[styles.barFill, { width: `${percent}%`, backgroundColor: color }]} />
          )}
        </View>
        <Text style={styles.barDetail}>{detail}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', paddingVertical: 32, gap: 8 },
  muted: { fontSize: 12, color: COLORS.textSecondary },
  note: { fontSize: 12, color: COLORS.textSecondary, marginTop: 8, marginBottom: 4 },

  tileRow: { flexDirection: 'row', gap: 8 },
  tile: {
    flex: 1,
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: 12,
  },
  tileValue: { fontSize: 20, fontWeight: '800', color: COLORS.textPrimary },
  tileLabel: { fontSize: 11, fontWeight: '600', color: COLORS.textSecondary, marginTop: 2 },

  card: {
    backgroundColor: COLORS.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 14,
    marginTop: 14,
  },
  cardTitle: { fontSize: 15, fontWeight: '700', color: COLORS.textPrimary },
  cardSubtitle: { fontSize: 12, color: COLORS.textSecondary, marginTop: 2 },

  // Horizontal bars
  barRow: { flexDirection: 'row', alignItems: 'center', marginTop: 12 },
  barLabel: { width: 72, fontSize: 13, fontWeight: '600', color: COLORS.textPrimary },
  barBody: { flex: 1 },
  barTrack: {
    height: 10,
    borderRadius: 4,
    backgroundColor: COLORS.background,
    overflow: 'hidden',
  },
  barFill: { height: '100%', borderRadius: 4 },
  barDetail: { fontSize: 11, color: COLORS.textSecondary, marginTop: 3 },

  // Top events
  eventRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, gap: 10 },
  divider: { borderTopWidth: 1, borderTopColor: COLORS.border },
  rank: { width: 18, fontSize: 14, fontWeight: '800', color: COLORS.textSecondary },
  eventBody: { flex: 1, minWidth: 0 },
  eventTitle: { fontSize: 14, fontWeight: '600', color: COLORS.textPrimary },
  eventRate: { fontSize: 16, fontWeight: '800', color: COLORS.textPrimary },

  // Trend (vertical bars)
  trendChart: { flexDirection: 'row', alignItems: 'flex-end', gap: 6, marginTop: 14 },
  trendCol: { flex: 1, alignItems: 'center' },
  trendValue: { fontSize: 10, fontWeight: '700', color: COLORS.textSecondary, marginBottom: 4 },
  trendTrack: {
    width: '70%',
    height: 110,
    justifyContent: 'flex-end',
    backgroundColor: COLORS.background,
    borderRadius: 4,
    overflow: 'hidden',
  },
  trendFill: {
    width: '100%',
    backgroundColor: COLORS.primary,
    opacity: 0.75,
    borderTopLeftRadius: 4,
    borderTopRightRadius: 4,
  },
  trendFillActive: { opacity: 1 },
  trendLabel: { fontSize: 10, color: COLORS.textSecondary, marginTop: 4 },
  trendDetail: {
    marginTop: 12,
    padding: 10,
    borderRadius: 10,
    backgroundColor: COLORS.background,
  },
});
