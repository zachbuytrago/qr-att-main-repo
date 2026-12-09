import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import Ionicons from '@expo/vector-icons/Ionicons';

import SmartChecks from '@/components/SmartChecks';
import SegmentedControl from '@/components/ui/SegmentedControl';
import { SEMANTIC } from '@/constants/theme';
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
  const [view, setView] = useState<'overview' | 'programs' | 'events'>('overview');
  const [openProgram, setOpenProgram] = useState<string | null>(null);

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
  const overallUniform = uniformRate(data.totals);
  const picked: EventAnalytics | null =
    pickedTrend !== null ? data.trend[pickedTrend] ?? null : null;

  return (
    <View>
      <SegmentedControl
        options={[
          { value: 'overview', label: 'Overview' },
          { value: 'programs', label: 'Programs' },
          { value: 'events', label: 'Events' },
        ]}
        value={view}
        onChange={setView}
      />

      {view === 'overview' && (
        <>
          {/* 2 x 2 headline tiles */}
          <View style={styles.tileGrid}>
            <View style={styles.tileRow}>
              <Tile value={overall === null ? '–' : `${overall}%`} label="Attendance" tone={toneAttend(overall)} icon="people" />
              <Tile value={overallLate === null ? '–' : `${overallLate}%`} label="Late" tone={toneLate(overallLate)} icon="time" />
            </View>
            <View style={styles.tileRow}>
              <Tile
                value={overallUniform === null ? '–' : `${overallUniform}%`}
                label="In uniform"
                tone={toneUniform(overallUniform)}
                icon="shirt"
              />
              <Tile value={String(data.totals.attended)} label="Check-ins" icon="checkmark-done" />
            </View>
          </View>
          <Text style={styles.note}>
            {data.totals.students} students · {data.totals.events} events · {data.totals.attended} of{' '}
            {data.totals.expected} expected check-ins
            {data.totals.uniform_checked !== undefined
              ? ` · ${data.totals.uniform_checked} uniform results`
              : ''}
            .
          </Text>
          <SmartChecks checks={checks} limit={3} />
        </>
      )}

      {view === 'programs' && (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>By program</Text>
          <Text style={styles.cardSubtitle}>Tap a program for the counts. Green is good, amber is watch, red needs attention.</Text>
          <View style={[styles.tRow, styles.tHead]}>
            <Text style={[styles.tProgram, styles.tHeadText]}>Program</Text>
            <Text style={[styles.tCell, styles.tHeadText]}>Attend</Text>
            <Text style={[styles.tCell, styles.tHeadText]}>Late</Text>
            <Text style={[styles.tCell, styles.tHeadText]}>Uniform</Text>
          </View>
          {data.byProgram.map((p, i) => {
            const a = attendanceRate(p);
            const l = lateRate(p);
            const u = uniformRate(p);
            const open = openProgram === p.program;
            return (
              <Pressable
                key={p.program}
                onPress={() => setOpenProgram(open ? null : p.program)}
                accessibilityRole="button"
                accessibilityState={{ expanded: open }}
                accessibilityLabel={`${p.program}: attendance ${a ?? 'none'} percent, late ${l ?? 'none'} percent, uniform ${u ?? 'not checked'}`}
                style={[styles.tBlock, i > 0 && styles.divider]}
              >
                <View style={styles.tRow}>
                  <Text style={styles.tProgram}>{p.program}</Text>
                  <Cell value={a} tone={toneAttend(a)} />
                  <Cell value={l} tone={toneLate(l)} />
                  <Cell value={u} tone={toneUniform(u)} empty="—" />
                </View>
                {open && (
                  <Text style={styles.tDetail}>
                    {p.attended}/{p.expected} attended · {p.late} late
                    {p.uniform_checked ? ` · ${p.uniform_compliant ?? 0}/${p.uniform_checked} in uniform` : ' · no uniform results'}
                  </Text>
                )}
              </Pressable>
            );
          })}
        </View>
      )}

      {view === 'events' && (
        <>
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

          <Section title="Most attended events">
            {data.topEvents.slice(0, 5).map((e, i) => {
              const rate = attendanceRate(e);
              return (
                <View key={e.code} style={[styles.eventRow, i > 0 && styles.divider]}>
                  <Text style={styles.rank}>{i + 1}</Text>
                  <View style={styles.eventBody}>
                    <Text style={styles.eventTitle} numberOfLines={1}>
                      {e.title}
                    </Text>
                    <Text style={styles.muted}>
                      {shortDate(e.start_time)}  ·  {e.attended}/{e.expected}  ·  {e.late} late
                    </Text>
                  </View>
                  <Text style={[styles.eventRate, { color: TONE_FG[toneAttend(rate)] }]}>
                    {rate === null ? '–' : `${rate}%`}
                  </Text>
                </View>
              );
            })}
          </Section>
        </>
      )}
    </View>
  );
}

type Health = 'good' | 'watch' | 'bad' | 'none';
const TONE_FG: Record<Health, string> = {
  good: SEMANTIC.success,
  watch: SEMANTIC.warning,
  bad: SEMANTIC.danger,
  none: COLORS.textSecondary,
};
const TONE_BG: Record<Health, string> = {
  good: SEMANTIC.successBg,
  watch: SEMANTIC.warningBg,
  bad: SEMANTIC.dangerBg,
  none: COLORS.background,
};
const toneAttend = (v: number | null): Health => (v === null ? 'none' : v >= 80 ? 'good' : v >= 60 ? 'watch' : 'bad');
const toneLate = (v: number | null): Health => (v === null ? 'none' : v <= 15 ? 'good' : v <= 30 ? 'watch' : 'bad');
const toneUniform = (v: number | null): Health => (v === null ? 'none' : v >= 90 ? 'good' : v >= 80 ? 'watch' : 'bad');

/** One table cell: the percent on a tinted chip, plus a thin bar. */
function Cell({ value, tone, empty = '–' }: { value: number | null; tone: Health; empty?: string }) {
  return (
    <View style={styles.tCell}>
      <View style={[styles.cellChip, { backgroundColor: TONE_BG[tone] }]}>
        <Text style={[styles.cellText, { color: TONE_FG[tone] }]}>{value === null ? empty : `${value}%`}</Text>
      </View>
      <View style={styles.cellTrack}>
        {value !== null && value > 0 && (
          <View style={[styles.cellFill, { width: `${Math.min(value, 100)}%`, backgroundColor: TONE_FG[tone] }]} />
        )}
      </View>
    </View>
  );
}

function Tile({
  value,
  label,
  tone = 'none',
  icon,
}: {
  value: string;
  label: string;
  tone?: Health;
  icon: keyof typeof Ionicons.glyphMap;
}) {
  return (
    <View style={[styles.tile, { backgroundColor: tone === 'none' ? COLORS.card : TONE_BG[tone] }]}>
      <Ionicons name={icon} size={18} color={TONE_FG[tone] === COLORS.textSecondary ? COLORS.primary : TONE_FG[tone]} />
      <Text style={[styles.tileValue, tone !== 'none' && { color: TONE_FG[tone] }]}>{value}</Text>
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

  tileGrid: { gap: 8, marginTop: 14 },
  tileRow: { flexDirection: 'row', gap: 8 },
  tile: {
    flex: 1,
    flexBasis: 0,
    alignItems: 'center',
    gap: 2,
    backgroundColor: COLORS.card,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: 14,
  },
  tileValue: { fontSize: 26, fontWeight: '800', color: COLORS.textPrimary },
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

  // Program table
  tHead: { marginTop: 12, paddingBottom: 6 },
  tHeadText: { fontSize: 11, fontWeight: '700', color: COLORS.textSecondary, textAlign: 'center' },
  tBlock: { paddingVertical: 10 },
  tRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  tProgram: { width: 76, fontSize: 13, fontWeight: '700', color: COLORS.textPrimary, textAlign: 'left' },
  tCell: { flex: 1, flexBasis: 0, alignItems: 'center', gap: 4 },
  cellChip: { minWidth: 52, paddingVertical: 4, borderRadius: 8, alignItems: 'center' },
  cellText: { fontSize: 13, fontWeight: '800' },
  cellTrack: { width: '80%', height: 4, borderRadius: 2, backgroundColor: COLORS.background, overflow: 'hidden' },
  cellFill: { height: '100%', borderRadius: 2 },
  tDetail: { fontSize: 12, color: COLORS.textSecondary, marginTop: 8, marginLeft: 82 },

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
