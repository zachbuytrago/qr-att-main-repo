import { useFocusEffect } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  FlatList,
  Modal,
  Pressable,
  ScrollView,
  SectionList,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { COLORS } from '@/constants/colors';
import KeyboardAvoid from '@/components/KeyboardAvoid';
import Badge from '@/components/ui/Badge';
import type { Tone } from '@/constants/theme';
import EmptyState from '@/components/ui/EmptyState';
import FadeIn from '@/components/ui/FadeIn';
import StatCard from '@/components/ui/StatCard';
import {
  getEventStats,
  getMissingStudents,
  getTeacherEventAttendance,
  type EventStats,
  type MissingStudent,
  type TeacherEventAttendance,
} from '@/lib/attendance';
import { useAuth } from '@/lib/auth';
import {
  getAttendanceHistory,
  setUniformManual,
  type AttendanceRecord,
  type CheckinMethod,
  type UniformResult,
} from '@/lib/attendance';
import { getEventState, getEventsForStudent, type CloudEvent, type EventState } from '@/lib/events';
import { missedEvents } from '@/lib/home';
import { formatDateOnly, formatDateTime12, formatTime12 } from '@/lib/format';
import { getProfile, type Role } from '@/lib/profiles';
import { programLabel, targetLabel } from '@/lib/programs';
import { useRealtimeRefresh } from '@/lib/realtime';

export default function HistoryScreen() {
  const { user } = useAuth();
  const insets = useSafeAreaInsets();

  const [role, setRole] = useState<Role | null>(null);
  const [studentRecords, setStudentRecords] = useState<AttendanceRecord[]>([]);
  // Events the student was expected at but never scanned (ended or closed).
  const [missed, setMissed] = useState<CloudEvent[]>([]);
  const [stuFilter, setStuFilter] = useState<'all' | 'present' | 'late' | 'missed'>('all');
  const [teacherEvents, setTeacherEvents] = useState<TeacherEventAttendance[]>([]);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | EventState>('all');
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [attQuery, setAttQuery] = useState('');
  const [attFilter, setAttFilter] = useState<'all' | 'present' | 'late' | 'absent'>('all');
  // Live panel for the open event: counts + who hasn't scanned yet.
  const [stats, setStats] = useState<EventStats | null>(null);
  const [missing, setMissing] = useState<MissingStudent[]>([]);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);

  const load = useCallback(async () => {
    if (!user) {
      setLoading(false);
      return;
    }

    try {
      const profile = await getProfile(user.id);
      const currentRole: Role = profile?.role ?? 'student';
      setRole(currentRole);

      if (currentRole === 'teacher' || currentRole === 'admin') {
        const events = await getTeacherEventAttendance(user.id, currentRole === 'admin');
        setTeacherEvents(events);
        setStudentRecords([]);
      } else {
        const [records, eventsRes] = await Promise.all([
          getAttendanceHistory(user.id),
          getEventsForStudent(user.id),
        ]);
        setStudentRecords(records);
        setMissed(
          eventsRes.error
            ? []
            : missedEvents(eventsRes.events, eventsRes.attendedIds, profile?.program ?? null)
        );
        setTeacherEvents([]);
      }
      setLoadError(null);
    } catch (e: any) {
      setLoadError(e?.message ?? 'Something went wrong.');
    }

    setLoading(false);
  }, [user]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  useRealtimeRefresh('history', ['attendance', 'events', 'uniform_checks'], load);

  const q = query.trim().toLowerCase();

  const filteredEvents = useMemo(
    () =>
      teacherEvents.filter((e) => {
        if (filter !== 'all' && getEventState(toCloud(e), now) !== filter) return false;
        return !q || `${e.title} ${e.eventCode}`.toLowerCase().includes(q);
      }),
    [teacherEvents, filter, q, now]
  );

  const selected = useMemo(
    () => teacherEvents.find((e) => e.eventId === selectedId) ?? null,
    [teacherEvents, selectedId]
  );

  // Refetch the live counts whenever the open event changes or someone scans
  // (realtime reloads `teacherEvents`, which changes attendeeCount).
  const selectedEventId = selected?.eventId ?? null;
  const selectedCount = selected?.attendeeCount ?? 0;
  const selectedTargets = selected?.targetPrograms.join(',') ?? '';
  useEffect(() => {
    if (!selected) {
      setStats(null);
      setMissing([]);
      setLiveError(null);
      return;
    }
    let active = true;
    Promise.all([
      getEventStats(selected.eventId),
      getMissingStudents(
        selected.targetPrograms,
        selected.attendees.map((a) => a.studentId)
      ),
    ])
      .then(([s, m]) => {
        if (!active) return;
        setStats(s);
        setMissing(m);
        setLiveError(s ? null : 'Could not load live counts.');
      })
      .catch((e: any) => {
        if (active) setLiveError(e?.message ?? 'Could not load live counts.');
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedEventId, selectedCount, selectedTargets]);

  type SheetRow = {
    key: string;
    name: string;
    meta: string;
    kind: 'present' | 'late' | 'absent';
    studentId: string;
    method?: CheckinMethod;
    uniform?: UniformResult | null;
  };

  const sheetRows = useMemo((): SheetRow[] => {
    if (!selected) return [];
    const aq = attQuery.trim().toLowerCase();
    const matches = (name: string) => !aq || name.toLowerCase().includes(aq);

    if (attFilter === 'absent') {
      return missing
        .filter((m) => matches(m.studentName))
        .map((m) => ({
          key: m.studentId,
          name: m.studentName,
          meta: programLabel(m.program) ?? 'No program',
          kind: 'absent' as const,
          studentId: m.studentId,
        }));
    }

    return [...selected.attendees]
      .filter((a) => attFilter === 'all' || a.status === attFilter)
      .filter((a) => matches(a.studentName ?? ''))
      .sort((a, b) => (a.studentName ?? '').localeCompare(b.studentName ?? ''))
      .map((a) => ({
        key: a.studentId + a.scannedAt,
        name: a.studentName ?? shortId(a.studentId),
        meta: `${formatTime12(a.scannedAt)} · ${formatDateOnly(a.scannedAt)}`,
        kind: a.status === 'late' ? ('late' as const) : ('present' as const),
        studentId: a.studentId,
        method: a.method,
        uniform: a.uniform,
      }));
  }, [selected, attQuery, attFilter, missing]);

  // Uniform summary for the open event: only checked-in students count.
  const uniformSummary = useMemo(() => {
    const list = selected?.attendees ?? [];
    return {
      ok: list.filter((a) => a.uniform === 'compliant').length,
      bad: list.filter((a) => a.uniform === 'noncompliant').length,
      none: list.filter((a) => a.uniform === null).length,
      card: list.filter((a) => a.method === 'rfid').length,
    };
  }, [selected]);

  /** Teacher marks a checked-in student's uniform by hand (e.g. QR check-ins). */
  const markUniform = (r: SheetRow) => {
    if (!selected || r.kind === 'absent') return;
    const save = async (result: UniformResult) => {
      const res = await setUniformManual(selected.eventId, r.studentId, result);
      if (!res.ok) {
        Alert.alert('Uniform', res.message);
        return;
      }
      load();
    };
    Alert.alert(r.name, 'Mark this student\'s uniform', [
      { text: 'In uniform', onPress: () => save('compliant') },
      { text: 'Not in uniform', style: 'destructive', onPress: () => save('noncompliant') },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  type StudentRow = {
    key: string;
    title: string;
    code: string;
    when: string | null;
    kind: 'present' | 'late' | 'missed';
    method?: CheckinMethod;
    uniform?: UniformResult | null;
  };

  // One list of check-ins + missed events, filtered, then grouped by month.
  const studentSections = useMemo(() => {
    const rows: StudentRow[] = [
      ...studentRecords.map((r) => ({
        key: `a-${r.id}`,
        title: r.eventTitle,
        code: r.eventId,
        when: r.scannedAt,
        kind: r.status === 'late' ? ('late' as const) : ('present' as const),
        method: r.method,
        uniform: r.uniform,
      })),
      ...missed.map((e) => ({
        key: `m-${e.id}`,
        title: e.title,
        code: e.event_code,
        when: e.start_time,
        kind: 'missed' as const,
      })),
    ]
      .filter((r) => stuFilter === 'all' || r.kind === stuFilter)
      .filter((r) => !q || `${r.title} ${r.code}`.toLowerCase().includes(q))
      .sort((a, b) => (b.when ? Date.parse(b.when) : 0) - (a.when ? Date.parse(a.when) : 0));

    const sections: { title: string; data: StudentRow[] }[] = [];
    rows.forEach((r) => {
      const title = r.when
        ? new Date(r.when).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
        : 'No date';
      const last = sections[sections.length - 1];
      if (last && last.title === title) last.data.push(r);
      else sections.push({ title, data: [r] });
    });
    return sections;
  }, [studentRecords, missed, stuFilter, q]);

  const openEvent = (id: string) => {
    setAttQuery('');
    setAttFilter('all');
    setStats(null);
    setMissing([]);
    setSelectedId(id);
  };

  const onSearch = (text: string) => {
    setQuery(text);
    setLimit(PAGE_SIZE);
  };

  const pickFilter = (value: 'all' | EventState) => {
    setFilter(value);
    setLimit(PAGE_SIZE);
  };

  if (loading) {
    return (
      <View style={styles.container}>
        <Text style={styles.title}>Attendance History</Text>
        <Text style={styles.subtitle}>Loading records...</Text>
      </View>
    );
  }

  if (loadError) {
    return (
      <View style={styles.container}>
        <Text style={styles.title}>Attendance History</Text>
        <Text style={[styles.subtitle, { color: COLORS.danger }]}>
          Could not load records: {loadError}
        </Text>
        <Pressable onPress={load}>
          <Text style={[styles.subtitle, { color: COLORS.primary, fontWeight: '600' }]}>
            Tap to retry
          </Text>
        </Pressable>
      </View>
    );
  }

  /* ---------------- Teacher view (own events) / Admin view (all events) ---------------- */
  if (role === 'teacher' || role === 'admin') {
    const shown = Math.min(limit, filteredEvents.length);
    const chips: { value: 'all' | EventState; label: string }[] = [
      { value: 'all', label: 'All' },
      { value: 'ongoing', label: STATE_LABEL.ongoing },
      { value: 'upcoming', label: STATE_LABEL.upcoming },
      { value: 'ended', label: STATE_LABEL.ended },
      { value: 'closed', label: STATE_LABEL.closed },
    ];
    const selectedState = selected ? getEventState(toCloud(selected), now) : null;
    const presentTotal = selected?.presentCount ?? 0;
    const lateTotal = selected?.lateCount ?? 0;
    // While the event can still be scanned, missing students aren't absent yet.
    const absentLabel =
      selectedState === 'ongoing' || selectedState === 'upcoming' ? 'Not yet' : 'Absent';

    return (
      <KeyboardAvoid>
      <View style={styles.container}>
        <Text style={styles.title}>Event Attendance</Text>

        {teacherEvents.length === 0 ? (
          <Text style={styles.subtitle}>
            {role === 'admin'
              ? 'No events have been created yet.'
              : "You haven't created any events yet. Use the Events tab to create one."}
          </Text>
        ) : (
          <ScrollView
            contentContainerStyle={styles.list}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {role === 'admin' && (
              <Text style={styles.evNote}>Showing every event on campus.</Text>
            )}

            <View style={styles.evSearchBox}>
              <Ionicons name="search-outline" size={18} color={COLORS.textSecondary} />
              <TextInput
                style={styles.evSearchInput}
                value={query}
                onChangeText={onSearch}
                placeholder="Search event title or code"
                placeholderTextColor={COLORS.textSecondary}
                autoCapitalize="none"
                autoCorrect={false}
              />
              {query.length > 0 && (
                <Pressable onPress={() => onSearch('')} hitSlop={8}>
                  <Ionicons name="close-circle" size={18} color={COLORS.textSecondary} />
                </Pressable>
              )}
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.evChipRow}
              keyboardShouldPersistTaps="handled"
            >
              {chips.map((c) => (
                <Pressable
                  key={c.value}
                  style={[styles.evChip, filter === c.value && styles.evChipActive]}
                  onPress={() => pickFilter(c.value)}
                >
                  <Text style={[styles.evChipText, filter === c.value && styles.evChipTextActive]}>
                    {c.label}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>

            <Text style={styles.evResultCount}>
              {filteredEvents.length === 0
                ? '0 results'
                : `Showing ${shown} of ${filteredEvents.length}`}
            </Text>

            {filteredEvents.length === 0 ? (
              <Text style={styles.evEmpty}>No events match your search or filter.</Text>
            ) : (
              <View style={styles.evListCard}>
                {filteredEvents.slice(0, limit).map((item, i) => {
                  const state = getEventState(toCloud(item), now);
                  return (
                    <Pressable
                      key={item.eventId}
                      style={[styles.evRow, i > 0 && styles.evRowDivider]}
                      onPress={() => openEvent(item.eventId)}
                    >
                      <View style={styles.evBody}>
                        <Text style={styles.evTitle} numberOfLines={1}>
                          {item.title}
                        </Text>
                        <Text style={styles.evMeta} numberOfLines={1}>
                          {item.startTime ? formatDateTime12(item.startTime) : item.eventCode}
                        </Text>
                        <Text style={styles.evMeta}>
                          {item.presentCount} present · {item.lateCount} late
                        </Text>
                      </View>
                      <View style={styles.evRight}>
                        <Badge label={STATE_LABEL[state]} tone={STATE_TONE[state]} />
                        <View style={styles.evCount}>
                          <Ionicons name="people-outline" size={14} color={COLORS.primary} />
                          <Text style={styles.evCountText}>{item.attendeeCount}</Text>
                        </View>
                      </View>
                      <Ionicons
                        name="chevron-forward"
                        size={18}
                        color={COLORS.textSecondary}
                        style={styles.evChevron}
                      />
                    </Pressable>
                  );
                })}
              </View>
            )}

            {shown < filteredEvents.length && (
              <Pressable style={styles.evMore} onPress={() => setLimit((l) => l + PAGE_SIZE)}>
                <Text style={styles.evMoreText}>
                  Show {Math.min(PAGE_SIZE, filteredEvents.length - shown)} more
                </Text>
              </Pressable>
            )}
          </ScrollView>
        )}

        {/* ------------- Attendee sheet (own scroll, own search) ------------- */}
        <Modal
          visible={!!selected}
          animationType="slide"
          onRequestClose={() => setSelectedId(null)}
        >
          {selected && selectedState && (
            <KeyboardAvoid>
            <View style={[styles.shContainer, { paddingTop: insets.top + 12 }]}>
              <View style={styles.shHeader}>
                <Pressable style={styles.shClose} onPress={() => setSelectedId(null)} hitSlop={8}>
                  <Ionicons name="arrow-back" size={22} color={COLORS.textPrimary} />
                </Pressable>
                <View style={styles.shHeaderText}>
                  <Text style={styles.shTitle} numberOfLines={2}>
                    {selected.title}
                  </Text>
                  <View style={styles.shMetaRow}>
                    <Badge label={STATE_LABEL[selectedState]} tone={STATE_TONE[selectedState]} />
                    <Text style={styles.evMeta}>Code {selected.eventCode}</Text>
                  </View>
                  {selected.startTime && (
                    <Text style={styles.evMeta}>{formatDateTime12(selected.startTime)}</Text>
                  )}
                  {selected.venue && <Text style={styles.evMeta}>{selected.venue}</Text>}
                  <Text style={styles.evMeta}>For: {targetLabel(selected.targetPrograms)}</Text>
                </View>
              </View>

              {/* ---------------- Live counts ---------------- */}
              <View style={styles.statRow}>
                {(
                  [
                    { label: 'Expected', value: stats?.expected, color: COLORS.textPrimary },
                    { label: 'Present', value: stats?.present ?? presentTotal, color: '#2E7D5B' },
                    { label: 'Late', value: stats?.late ?? lateTotal, color: '#C77700' },
                    { label: absentLabel, value: stats?.absent, color: COLORS.danger },
                  ] as const
                ).map((t) => (
                  <View key={t.label} style={styles.statTile}>
                    <Text style={[styles.statValue, { color: t.color }]}>
                      {t.value ?? '–'}
                    </Text>
                    <Text style={styles.statLabel}>{t.label}</Text>
                  </View>
                ))}
              </View>
              {liveError ? (
                <Text style={[styles.statNote, { color: COLORS.danger }]}>{liveError}</Text>
              ) : (
                selectedState === 'ongoing' && (
                  <View style={styles.liveRow}>
                    <LiveDot />
                    <Text style={styles.statNote}>Live: updates as students scan</Text>
                  </View>
                )
              )}

              {selected.attendeeCount > 0 && (
                <Text style={styles.statNote}>
                  Uniform: {uniformSummary.ok} in uniform · {uniformSummary.bad} not in uniform ·{' '}
                  {uniformSummary.none} not checked · {uniformSummary.card} by card. Tap a student to mark.
                </Text>
              )}

              <View style={styles.evChipRow}>
                {(
                  [
                    { value: 'all', label: `All (${selected.attendeeCount})` },
                    { value: 'present', label: `Present (${presentTotal})` },
                    { value: 'late', label: `Late (${lateTotal})` },
                    { value: 'absent', label: `${absentLabel} (${missing.length})` },
                  ] as const
                ).map((c) => (
                  <Pressable
                    key={c.value}
                    style={[styles.evChip, attFilter === c.value && styles.evChipActive]}
                    onPress={() => setAttFilter(c.value)}
                  >
                    <Text
                      style={[styles.evChipText, attFilter === c.value && styles.evChipTextActive]}
                    >
                      {c.label}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <View style={[styles.evSearchBox, { marginTop: 10 }]}>
                <Ionicons name="search-outline" size={18} color={COLORS.textSecondary} />
                <TextInput
                  style={styles.evSearchInput}
                  value={attQuery}
                  onChangeText={setAttQuery}
                  placeholder="Search student"
                  placeholderTextColor={COLORS.textSecondary}
                  autoCapitalize="none"
                  autoCorrect={false}
                />
                {attQuery.length > 0 && (
                  <Pressable onPress={() => setAttQuery('')} hitSlop={8}>
                    <Ionicons name="close-circle" size={18} color={COLORS.textSecondary} />
                  </Pressable>
                )}
              </View>

              <FlatList
                data={sheetRows}
                keyExtractor={(r) => r.key}
                style={styles.shList}
                contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
                keyboardShouldPersistTaps="handled"
                ListEmptyComponent={
                  <Text style={styles.evEmpty}>
                    {attFilter === 'absent'
                      ? missing.length === 0
                        ? 'Everyone expected has scanned.'
                        : 'No students match your search.'
                      : selected.attendees.length === 0
                      ? 'No one has scanned yet.'
                      : 'No students match your search or filter.'}
                  </Text>
                }
                renderItem={({ item: r, index }) => (
                  <Pressable
                    style={[styles.shRow, index > 0 && styles.evRowDivider]}
                    onPress={() => markUniform(r)}
                    disabled={r.kind === 'absent'}
                  >
                    <View style={styles.evBody}>
                      <Text style={styles.shName} numberOfLines={2}>
                        {r.name}
                      </Text>
                      <Text style={styles.evMeta}>
                        {r.meta}
                        {r.kind !== 'absent' ? ` · ${r.method === 'rfid' ? 'Card' : 'QR'}` : ''}
                      </Text>
                    </View>
                    <View style={styles.shBadges}>
                      {r.kind !== 'absent' && (
                        <Badge
                          label={
                            r.uniform === 'compliant'
                              ? 'In uniform'
                              : r.uniform === 'noncompliant'
                              ? 'Not in uniform'
                              : 'Not checked'
                          }
                          tone={
                            r.uniform === 'compliant'
                              ? 'present'
                              : r.uniform === 'noncompliant'
                              ? 'absent'
                              : 'closed'
                          }
                        />
                      )}
                      <Badge
                        label={r.kind === 'late' ? 'Late' : r.kind === 'absent' ? absentLabel : 'Present'}
                        tone={r.kind === 'late' ? 'late' : r.kind === 'absent' ? 'absent' : 'present'}
                      />
                    </View>
                  </Pressable>
                )}
              />
            </View>
            </KeyboardAvoid>
          )}
        </Modal>
      </View>
      </KeyboardAvoid>
    );
  }

  /* -------------------------- Student view -------------------------- */
  const lateCount = studentRecords.filter((r) => r.status === 'late').length;
  const presentCount = studentRecords.length - lateCount;
  const expectedTotal = studentRecords.length + missed.length;
  const rate = expectedTotal > 0 ? Math.round((studentRecords.length / expectedTotal) * 100) : null;
  const stuChips: { value: typeof stuFilter; label: string }[] = [
    { value: 'all', label: `All (${expectedTotal})` },
    { value: 'present', label: `Present (${presentCount})` },
    { value: 'late', label: `Late (${lateCount})` },
    { value: 'missed', label: `Missed (${missed.length})` },
  ];

  return (
    <KeyboardAvoid>
    <View style={styles.container}>
      <SectionList
        sections={studentSections}
        keyExtractor={(item) => item.key}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        stickySectionHeadersEnabled={false}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={
          <FadeIn>
            <Text style={styles.title}>Attendance History</Text>
            <View style={styles.stuStats}>
              <StatCard label="Present" value={presentCount} icon="checkmark-circle-outline" color="#2E7D5B" />
              <StatCard label="Late" value={lateCount} icon="time-outline" color="#C77700" />
              <StatCard label="Missed" value={missed.length} icon="close-circle-outline" color={COLORS.danger} />
            </View>
            {rate !== null && (
              <View style={styles.stuRate}>
                <View style={styles.stuRateTrack}>
                  <View style={[styles.stuRateFill, { width: `${rate}%` }]} />
                </View>
                <Text style={styles.evMeta}>{rate}% of your events attended</Text>
              </View>
            )}

            <View style={[styles.evSearchBox, { marginTop: 14 }]}>
              <Ionicons name="search-outline" size={18} color={COLORS.textSecondary} />
              <TextInput
                style={styles.evSearchInput}
                value={query}
                onChangeText={setQuery}
                placeholder="Search event title or code"
                placeholderTextColor={COLORS.textSecondary}
                autoCapitalize="none"
                autoCorrect={false}
              />
              {query.length > 0 && (
                <Pressable onPress={() => setQuery('')} hitSlop={8}>
                  <Ionicons name="close-circle" size={18} color={COLORS.textSecondary} />
                </Pressable>
              )}
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.evChipRow}
              keyboardShouldPersistTaps="handled"
            >
              {stuChips.map((c) => (
                <Pressable
                  key={c.value}
                  style={[styles.evChip, stuFilter === c.value && styles.evChipActive]}
                  onPress={() => setStuFilter(c.value)}
                >
                  <Text style={[styles.evChipText, stuFilter === c.value && styles.evChipTextActive]}>
                    {c.label}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          </FadeIn>
        }
        renderSectionHeader={({ section }) => (
          <Text style={styles.stuMonth}>{section.title}</Text>
        )}
        renderItem={({ item }) => (
          <View style={styles.stuRow}>
            <View style={styles.evBody}>
              <Text style={styles.evTitle} numberOfLines={2}>
                {item.title}
              </Text>
              <Text style={styles.evMeta}>
                {item.when
                  ? item.kind === 'missed'
                    ? `Started ${formatDateTime12(item.when)}`
                    : `${item.method === 'rfid' ? 'Card tap' : 'Scanned'} ${formatDateTime12(item.when)}`
                  : 'No date'}
              </Text>
              {item.kind !== 'missed' && (
                <Text style={styles.evMeta}>
                  Uniform:{' '}
                  {item.uniform === 'compliant'
                    ? 'in uniform'
                    : item.uniform === 'noncompliant'
                    ? 'not in uniform'
                    : 'not checked'}
                </Text>
              )}
              <Text style={styles.evMeta}>Code {item.code}</Text>
            </View>
            <Badge
              label={item.kind === 'late' ? 'Late' : item.kind === 'missed' ? 'Missed' : 'Present'}
              tone={item.kind === 'late' ? 'late' : item.kind === 'missed' ? 'absent' : 'present'}
            />
          </View>
        )}
        ListEmptyComponent={
          expectedTotal === 0 ? (
            <EmptyState
              icon="qr-code-outline"
              title="No records yet"
              text="Scan an event's QR code to record your attendance."
            />
          ) : (
            <EmptyState icon="search-outline" title="Nothing matches" text="Try another search or filter." />
          )
        }
      />
    </View>
    </KeyboardAvoid>
  );
}

const PAGE_SIZE = 15;

const STATE_TONE: Record<EventState, Tone> = {
  ongoing: 'open',
  upcoming: 'info',
  ended: 'closed',
  closed: 'absent',
};

const STATE_LABEL: Record<EventState, string> = {
  ongoing: 'Open now',
  upcoming: 'Upcoming',
  ended: 'Ended',
  closed: 'Closed',
};

function toCloud(e: TeacherEventAttendance) {
  return { status: e.status, start_time: e.startTime, end_time: e.endTime } as any;
}

/** Green dot that gently pulses while the event is live. */
function LiveDot() {
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 700, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  return (
    <Animated.View
      style={[
        styles.liveDot,
        {
          opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 0.35] }),
          transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.4] }) }],
        },
      ]}
    />
  );
}

function shortId(id: string) {
  return id ? `…${id.slice(-8)}` : 'unknown';
}

const styles = StyleSheet.create({
  // ---- student history ----
  stuStats: { flexDirection: 'row', gap: 8, marginTop: 4 },
  stuRate: { marginTop: 12, gap: 6 },
  stuRateTrack: { height: 8, borderRadius: 4, backgroundColor: COLORS.border, overflow: 'hidden' },
  stuRateFill: { height: 8, backgroundColor: COLORS.primary },
  stuMonth: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginTop: 18,
    marginBottom: 8,
  },
  stuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 12,
    marginBottom: 8,
  },
  // ---- staff event list ----
  evNote: { fontSize: 13, color: COLORS.textSecondary, marginBottom: 10 },
  evSearchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.card,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 12,
  },
  evSearchInput: { flex: 1, paddingVertical: 10, fontSize: 15, color: COLORS.textPrimary },
  evChipRow: { flexDirection: 'row', gap: 8, paddingTop: 10 },
  evChip: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.card,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  evChipActive: { backgroundColor: COLORS.textPrimary, borderColor: COLORS.textPrimary },
  evChipText: { fontSize: 13, fontWeight: '600', color: COLORS.textSecondary },
  evChipTextActive: { color: COLORS.textOnPrimary },
  evResultCount: { fontSize: 12, color: COLORS.textSecondary, marginTop: 12, marginBottom: 8 },
  evEmpty: {
    fontSize: 14,
    color: COLORS.textSecondary,
    textAlign: 'center',
    marginTop: 24,
  },
  evListCard: {
    backgroundColor: COLORS.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden',
  },
  evRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, paddingHorizontal: 14 },
  evRowDivider: { borderTopWidth: 1, borderTopColor: COLORS.border },
  evBody: { flex: 1, minWidth: 0, paddingRight: 8 },
  evTitle: { fontSize: 15, fontWeight: '600', color: COLORS.textPrimary },
  evMeta: { fontSize: 12, color: COLORS.textSecondary, marginTop: 2 },
  evRight: { alignItems: 'flex-end', gap: 6 },
  evPill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3, alignSelf: 'flex-start' },
  evPillText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700' },
  evCount: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  evCountText: { fontSize: 13, fontWeight: '700', color: COLORS.primary },
  evChevron: { marginLeft: 6 },
  evMore: {
    marginTop: 12,
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.card,
    paddingVertical: 12,
  },
  evMoreText: { fontSize: 14, fontWeight: '600', color: COLORS.primary },

  // ---- attendee sheet ----
  shContainer: { flex: 1, backgroundColor: COLORS.background, paddingHorizontal: 20 },
  shHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  shClose: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shHeaderText: { flex: 1 },
  shTitle: { fontSize: 20, fontWeight: '700', color: COLORS.textPrimary },
  shMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 },
  shList: {
    marginTop: 12,
    backgroundColor: COLORS.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  shRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, paddingHorizontal: 14 },
  shName: { fontSize: 15, fontWeight: '600', color: COLORS.textPrimary },
  shBadges: { alignItems: 'flex-end', gap: 4 },

  statusPill: {
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
    marginHorizontal: 6,
    alignSelf: 'flex-start',
  },
  pillPresent: { backgroundColor: '#2E7D5B' },
  pillLate: { backgroundColor: '#C77700' },
  pillAbsent: { backgroundColor: COLORS.danger },

  // ---- live counts ----
  statRow: { flexDirection: 'row', gap: 8, marginTop: 16 },
  statTile: {
    flex: 1,
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: 10,
  },
  statValue: { fontSize: 22, fontWeight: '800' },
  statLabel: { fontSize: 11, fontWeight: '600', color: COLORS.textSecondary, marginTop: 2 },
  statNote: { fontSize: 12, color: COLORS.textSecondary },
  liveRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#2E7D5B' },
  statusPillText: { color: '#FFFFFF', fontSize: 10, fontWeight: '700' },
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
    paddingHorizontal: 24,
    paddingTop: 24,
  },
  title: {
    fontSize: 20,
    fontWeight: '600',
    color: COLORS.textPrimary,
    marginBottom: 16,
  },
  subtitle: {
    fontSize: 14,
    color: COLORS.textSecondary,
    textAlign: 'center',
    lineHeight: 20,
    marginTop: 32,
  },
  list: {
    paddingBottom: 24,
  },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 14,
    padding: 16,
    marginBottom: 12,
    shadowColor: COLORS.shadow,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  cardHeaderText: { flex: 1, paddingRight: 12 },
  titleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4,
  },
  badgeRow: {
    flexDirection: 'row',
    marginTop: 6,
    marginBottom: 2,
  },
  headerRight: {
    alignItems: 'center',
  },
  chevron: {
    marginTop: 6,
  },
  eventTitle: {
    flexShrink: 1,
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.textPrimary,
  },
  statusBadge: {
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  statusOpen: {
    backgroundColor: '#2E7D5B',
  },
  statusClosed: {
    backgroundColor: COLORS.textSecondary,
  },
  statusBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '700',
  },
  eventMeta: {
    fontSize: 13,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  countBadge: {
    minWidth: 36,
    height: 36,
    borderRadius: 18,
    paddingHorizontal: 8,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  emptyAttendees: {
    fontSize: 13,
    color: COLORS.textSecondary,
    marginTop: 12,
  },
  attendeeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: COLORS.background,
    marginTop: 10,
    paddingTop: 10,
  },
  attendeeName: {
    fontSize: 14,
    fontWeight: '500',
    color: COLORS.textPrimary,
  },
  attendeeTime: { fontSize: 12, color: COLORS.textSecondary },
  table: {
    marginTop: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    overflow: 'hidden',
  },
  tableHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.background,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  th: { fontSize: 11, fontWeight: '700', color: COLORS.textSecondary, textTransform: 'uppercase' },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  tableRowAlt: { backgroundColor: '#00000008' },
  colName: { flex: 1, paddingRight: 8 },
  colTime: { width: 96, paddingRight: 8 },
  colStatus: { width: 72, alignItems: 'flex-start' },
  tdName: { fontSize: 14, fontWeight: '500', color: COLORS.textPrimary },
  tdTime: { fontSize: 13, fontWeight: '600', color: COLORS.textPrimary },
  tdDate: { fontSize: 11, color: COLORS.textSecondary, marginTop: 1 },
});