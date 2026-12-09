import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

import AnalyticsPanel from '@/components/AnalyticsPanel';
import Badge from '@/components/ui/Badge';
import type { Tone } from '@/constants/theme';
import { COLORS } from '@/constants/colors';
import KeyboardAvoid from '@/components/KeyboardAvoid';
import {
  deleteAttendanceRecord,
  deleteEvent,
  getAllAttendance,
  getAllEvents,
  getAllUsers,
  getStats,
  setAttendanceStatus,
  setUserApproval,
  setUserRole,
  type AdminAttendance,
  type AdminEvent,
  type AdminStats,
  type AdminUser,
} from '@/lib/admin';
import {
  cancelCardEnrollment,
  getCardLinkedAt,
  getCardStudentIds,
  removeCard,
  startCardEnrollment,
} from '@/lib/cards';
import { getEventState, type EventState } from '@/lib/events';
import { useRealtimeRefresh } from '@/lib/realtime';
import { useRole } from '@/lib/role';
import type { ApprovalStatus, Role } from '@/lib/profiles';
import { formatDateTime12 } from '@/lib/format';
import { PROGRAMS, programLabel } from '@/lib/programs';

const ROLES: Role[] = ['student', 'teacher', 'admin'];

type Tab = 'users' | 'events' | 'records' | 'analytics';

const PAGE_SIZE = 15;

/** Users are grouped so admins open one group instead of scrolling everyone. */
type UserGroup = { key: string; label: string; items: AdminUser[] };

const GROUP_LABELS: Record<string, string> = {
  pending: 'Pending approval',
  staff: 'Teachers & admins',
  none: 'Students without a program',
};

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

export default function AdminScreen() {
  const { role, loading: roleLoading } = useRole();

  const [stats, setStats] = useState<AdminStats | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [events, setEvents] = useState<AdminEvent[]>([]);
  const [records, setRecords] = useState<AdminAttendance[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [savingUserId, setSavingUserId] = useState<string | null>(null);

  const [tab, setTab] = useState<Tab>('users');
  const [query, setQuery] = useState('');
  const [userFilter, setUserFilter] = useState<'all' | Role | 'pending'>('all');
  const [programFilter, setProgramFilter] = useState<string>('all');
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const [groupLimits, setGroupLimits] = useState<Record<string, number>>({});
  const [eventFilter, setEventFilter] = useState<'all' | EventState>('all');
  const [recordFilter, setRecordFilter] = useState<'all' | 'present' | 'late'>('all');
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [expandedUserId, setExpandedUserId] = useState<string | null>(null);

  // RFID cards: who has one, and the registration window that is open right now.
  const [cardIds, setCardIds] = useState<Set<string>>(new Set());
  const [enroll, setEnroll] = useState<{
    studentId: string;
    expiresAt: number;
    startedAt: number;
  } | null>(null);
  const [cardBusyId, setCardBusyId] = useState<string | null>(null);
  const [enrollLeft, setEnrollLeft] = useState(0);

  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);

  const load = useCallback(async () => {
    try {
      const [s, u, e, a, cards] = await Promise.all([
        getStats(),
        getAllUsers(),
        getAllEvents(),
        getAllAttendance(500),
        getCardStudentIds(),
      ]);
      setCardIds(cards);
      setStats(s);
      setUsers(u);
      setEvents(e);
      setRecords(a);
      setLoadError(null);
    } catch (err: any) {
      setLoadError(err?.message ?? 'Something went wrong.');
    }
    setLoading(false);
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (role === 'admin') {
        load();
      }
    }, [role, load])
  );

  useRealtimeRefresh(
    'admin',
    ['attendance', 'events', 'profiles', 'student_cards'],
    load,
    role === 'admin'
  );

  // While a registration window is open: count down, and check every 2 s whether the card was tapped.
  useEffect(() => {
    if (!enroll) return;
    const tick = () => setEnrollLeft(Math.max(0, Math.ceil((enroll.expiresAt - Date.now()) / 1000)));
    tick();
    const clock = setInterval(tick, 500);
    const poll = setInterval(async () => {
      // Done when a card was linked after the window opened (also works for "Replace card").
      const linkedAt = await getCardLinkedAt(enroll.studentId);
      if (linkedAt && new Date(linkedAt).getTime() >= enroll.startedAt - 2000) {
        setCardIds(await getCardStudentIds());
        setEnroll(null);
        Alert.alert('Card registered', 'The student can now tap their ID card at the kiosk.');
      } else if (Date.now() > enroll.expiresAt + 1500) {
        setEnroll(null);
        Alert.alert('Registration timed out', 'No card was tapped. Tap "Register card" to try again.');
      }
    }, 2000);
    return () => {
      clearInterval(clock);
      clearInterval(poll);
    };
  }, [enroll]);

  const userById = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const eventById = useMemo(() => new Map(events.map((e) => [e.id, e])), [events]);

  const q = query.trim().toLowerCase();

  const filteredUsers = useMemo(
    () =>
      users.filter(
        (u) =>
          (userFilter === 'all' ||
            (userFilter === 'pending' ? u.approval_status === 'pending' : u.role === userFilter)) &&
          (programFilter === 'all' ||
            (programFilter === 'none'
              ? u.role === 'student' && !u.program
              : u.program === programFilter)) &&
          (!q || `${u.full_name ?? ''} ${u.email}`.toLowerCase().includes(q))
      ),
    [users, userFilter, programFilter, q]
  );

  const pendingCount = useMemo(
    () => users.filter((u) => u.approval_status === 'pending').length,
    [users]
  );

  // Pending first, then staff, then one group per program, then no program.
  const userGroups = useMemo<UserGroup[]>(() => {
    const byKey = new Map<string, AdminUser[]>();
    filteredUsers.forEach((u) => {
      const key =
        u.approval_status === 'pending'
          ? 'pending'
          : u.role !== 'student'
          ? 'staff'
          : u.program ?? 'none';
      if (!byKey.has(key)) byKey.set(key, []);
      byKey.get(key)!.push(u);
    });
    const order = ['pending', 'staff', ...PROGRAMS.map((pr) => pr.code as string), 'none'];
    const keys = [...order.filter((k) => byKey.has(k)), ...[...byKey.keys()].filter((k) => !order.includes(k))];
    return keys.map((key) => ({
      key,
      label:
        GROUP_LABELS[key] ??
        `${key} · ${PROGRAMS.find((pr) => pr.code === key)?.name ?? 'Students'}`,
      items: byKey.get(key)!,
    }));
  }, [filteredUsers]);

  const filteredEvents = useMemo(
    () =>
      events.filter((e) => {
        if (eventFilter !== 'all') {
          const state = getEventState(
            { status: e.status, start_time: e.startTime, end_time: e.endTime },
            now
          );
          if (state !== eventFilter) return false;
        }
        return !q || `${e.title} ${e.eventCode}`.toLowerCase().includes(q);
      }),
    [events, eventFilter, q, now]
  );

  const filteredRecords = useMemo(
    () =>
      records.filter((r) => {
        if (recordFilter !== 'all' && r.status !== recordFilter) return false;
        if (!q) return true;
        const student = userById.get(r.studentId);
        const event = eventById.get(r.eventId);
        const text = `${student?.full_name ?? ''} ${student?.email ?? ''} ${event?.title ?? ''}`;
        return text.toLowerCase().includes(q);
      }),
    [records, recordFilter, q, userById, eventById]
  );

  const selectTab = (next: Tab) => {
    setTab(next);
    setQuery('');
    setLimit(PAGE_SIZE);
    setGroupLimits({});
    setExpandedUserId(null);
  };

  const onSearch = (text: string) => {
    setQuery(text);
    setLimit(PAGE_SIZE);
    setGroupLimits({});
  };

  const handleSetRole = async (userId: string, newRole: Role) => {
    setSavingUserId(userId);
    const { error } = await setUserRole(userId, newRole);
    setSavingUserId(null);

    if (error) {
      Alert.alert('Error', error);
      return;
    }
    setUsers((prev) => prev.map((u) => (u.id === userId ? { ...u, role: newRole } : u)));
  };

  const handleSetApproval = async (userId: string, status: ApprovalStatus) => {
    setSavingUserId(userId);
    const { error } = await setUserApproval(userId, status);
    setSavingUserId(null);

    if (error) {
      Alert.alert('Error', error);
      return;
    }
    setUsers((prev) =>
      prev.map((u) => (u.id === userId ? { ...u, approval_status: status } : u))
    );
  };

  const handleRegisterCard = async (userId: string) => {
    setCardBusyId(userId);
    const res = await startCardEnrollment(userId);
    setCardBusyId(null);
    if (!res.ok) {
      Alert.alert('Register card', res.message);
      return;
    }
    const expires = res.expiresAt ? new Date(res.expiresAt).getTime() : Date.now() + 30000;
    setEnroll({ studentId: userId, expiresAt: expires, startedAt: Date.now() });
  };

  const handleCancelEnroll = async () => {
    setEnroll(null);
    await cancelCardEnrollment();
  };

  const handleRemoveCard = (u: AdminUser) => {
    Alert.alert(
      'Remove card?',
      `${u.full_name || u.email} will no longer be able to check in with their ID card.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            setCardBusyId(u.id);
            const res = await removeCard(u.id);
            setCardBusyId(null);
            if (!res.ok) {
              Alert.alert('Error', res.message);
              return;
            }
            setCardIds((prev) => {
              const next = new Set(prev);
              next.delete(u.id);
              return next;
            });
          },
        },
      ]
    );
  };

  const handleDeleteEvent = (event: AdminEvent) => {
    Alert.alert(
      'Delete event?',
      `"${event.title}" and its ${event.attendeeCount} attendance record(s) will be permanently deleted.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            const { error } = await deleteEvent(event.id);
            if (error) {
              Alert.alert('Error', error);
              return;
            }
            setEvents((prev) => prev.filter((e) => e.id !== event.id));
            setStats((prev) =>
              prev
                ? {
                    ...prev,
                    totalEvents: prev.totalEvents - 1,
                    totalAttendance: prev.totalAttendance - event.attendeeCount,
                  }
                : prev
            );
          },
        },
      ]
    );
  };

  const handleToggleStatus = async (rec: AdminAttendance) => {
    const next = rec.status === 'late' ? 'present' : 'late';
    const { error } = await setAttendanceStatus(rec.id, next);
    if (error) {
      Alert.alert('Error', error);
      return;
    }
    setRecords((prev) => prev.map((r) => (r.id === rec.id ? { ...r, status: next } : r)));
  };

  const handleDeleteRecord = (rec: AdminAttendance) => {
    Alert.alert('Delete attendance record?', 'This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          const { error } = await deleteAttendanceRecord(rec.id);
          if (error) {
            Alert.alert('Error', error);
            return;
          }
          setRecords((prev) => prev.filter((r) => r.id !== rec.id));
          setStats((prev) =>
            prev ? { ...prev, totalAttendance: prev.totalAttendance - 1 } : prev
          );
          setEvents((prev) =>
            prev.map((e) =>
              e.id === rec.eventId ? { ...e, attendeeCount: Math.max(0, e.attendeeCount - 1) } : e
            )
          );
        },
      },
    ]);
  };

  if (roleLoading) {
    return (
      <View style={styles.centered}>
        <Text style={styles.subtitle}>Checking your account...</Text>
      </View>
    );
  }

  if (role !== 'admin') {
    return (
      <View style={styles.centered}>
        <Ionicons name="shield-outline" size={48} color={COLORS.textSecondary} />
        <Text style={styles.lockTitle}>Admins Only</Text>
        <Text style={styles.lockText}>Only administrator accounts can access this page.</Text>
      </View>
    );
  }

  if (loading) {
    return (
      <View style={styles.centered}>
        <Text style={styles.subtitle}>Loading admin data...</Text>
      </View>
    );
  }

  if (loadError) {
    return (
      <View style={styles.centered}>
        <Text style={[styles.subtitle, { color: COLORS.danger }]}>
          Could not load admin data: {loadError}
        </Text>
        <Pressable onPress={load}>
          <Text style={[styles.subtitle, { color: COLORS.primary, fontWeight: '600' }]}>
            Tap to retry
          </Text>
        </Pressable>
      </View>
    );
  }

  const total =
    tab === 'users' ? filteredUsers.length : tab === 'events' ? filteredEvents.length : filteredRecords.length;
  // Users are paged per group, so the bottom "Show more" is only for events / records.
  const shown = tab === 'users' ? total : Math.min(limit, total);

  const tiles: {
    key: Tab;
    label: string;
    value: number | string | undefined;
    icon: keyof typeof Ionicons.glyphMap;
  }[] = [
    { key: 'users', label: 'Users', value: stats?.totalUsers, icon: 'people-outline' },
    { key: 'events', label: 'Events', value: stats?.totalEvents, icon: 'calendar-outline' },
    { key: 'records', label: 'Scans', value: stats?.totalAttendance, icon: 'checkmark-done-outline' },
    { key: 'analytics', label: 'Insights', value: '%', icon: 'stats-chart-outline' },
  ];

  const chips: { value: string; label: string }[] =
    tab === 'users'
      ? [
          { value: 'all', label: 'All' },
          { value: 'pending', label: `Pending (${pendingCount})` },
          ...ROLES.map((r) => ({ value: r, label: r })),
        ]
      : tab === 'events'
      ? [
          { value: 'all', label: 'All' },
          { value: 'ongoing', label: STATE_LABEL.ongoing },
          { value: 'upcoming', label: STATE_LABEL.upcoming },
          { value: 'ended', label: STATE_LABEL.ended },
          { value: 'closed', label: STATE_LABEL.closed },
        ]
      : [
          { value: 'all', label: 'All' },
          { value: 'present', label: 'Present' },
          { value: 'late', label: 'Late' },
        ];
  const activeChip = tab === 'users' ? userFilter : tab === 'events' ? eventFilter : recordFilter;

  const pickChip = (value: string) => {
    setLimit(PAGE_SIZE);
    setGroupLimits({});
    if (tab === 'users') setUserFilter(value as 'all' | Role | 'pending');
    else if (tab === 'events') setEventFilter(value as 'all' | EventState);
    else setRecordFilter(value as 'all' | 'present' | 'late');
  };

  const emptyText =
    q || activeChip !== 'all' || (tab === 'users' && programFilter !== 'all')
      ? 'No results match your search or filter.'
      : tab === 'users'
      ? 'No users found.'
      : tab === 'events'
      ? 'No events have been created yet.'
      : 'No attendance has been recorded yet.';

  const groupsAutoOpen = !!q || userFilter !== 'all' || programFilter !== 'all';

  const renderUserRow = (u: AdminUser, i: number) => {
    const open = expandedUserId === u.id;
    const name = u.full_name || u.email;
    return (
      <View key={u.id} style={i > 0 && styles.rowDivider}>
        <Pressable
          style={styles.row}
          onPress={() => setExpandedUserId(open ? null : u.id)}
        >
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{name.charAt(0).toUpperCase()}</Text>
          </View>
          <View style={styles.rowBody}>
            <Text style={styles.rowTitle} numberOfLines={1}>
              {name}
            </Text>
            <Text style={styles.rowMeta} numberOfLines={1}>
              {u.email}
              {u.program ? ` · ${programLabel(u.program, u.major)}` : ''}
            </Text>
          </View>
          {u.role === 'student' && cardIds.has(u.id) && (
            <Ionicons name="card" size={16} color={COLORS.primary} style={styles.cardIcon} />
          )}
          {u.approval_status !== 'approved' && (
            <View style={[styles.rolePill, styles.pendingPill]}>
              <Text style={[styles.rolePillText, styles.pendingPillText]}>
                {u.approval_status}
              </Text>
            </View>
          )}
          <View style={[styles.rolePill, u.role === 'admin' && styles.rolePillAdmin]}>
            <Text
              style={[styles.rolePillText, u.role === 'admin' && styles.rolePillTextAdmin]}
            >
              {u.role}
            </Text>
          </View>
          <Ionicons
            name={open ? 'chevron-up' : 'chevron-down'}
            size={18}
            color={COLORS.textSecondary}
            style={styles.chevron}
          />
        </Pressable>

        {open && u.role === 'teacher' && u.approval_status !== 'approved' && (
          <View style={styles.roleRow}>
            <Pressable
              style={[styles.roleChip, styles.roleChipActive]}
              onPress={() => handleSetApproval(u.id, 'approved')}
              disabled={savingUserId === u.id}
            >
              <Text style={[styles.roleChipText, styles.roleChipTextActive]}>
                {savingUserId === u.id ? '...' : 'Approve teacher'}
              </Text>
            </Pressable>
            {u.approval_status === 'pending' && (
              <Pressable
                style={styles.roleChip}
                onPress={() => handleSetApproval(u.id, 'rejected')}
                disabled={savingUserId === u.id}
              >
                <Text style={[styles.roleChipText, { color: COLORS.danger }]}>Reject</Text>
              </Pressable>
            )}
          </View>
        )}

        {open && u.role === 'student' && (
          <View style={styles.cardBox}>
            <Text style={styles.cardTitle}>
              ID card: {cardIds.has(u.id) ? 'registered' : 'not registered'}
            </Text>
            {enroll?.studentId === u.id ? (
              <>
                <Text style={styles.cardWait}>
                  Tap the card on the kiosk reader now... {enrollLeft}s
                </Text>
                <Pressable style={styles.roleChip} onPress={handleCancelEnroll}>
                  <Text style={styles.roleChipText}>Cancel</Text>
                </Pressable>
              </>
            ) : (
              <View style={styles.cardActions}>
                <Pressable
                  style={[styles.roleChip, styles.roleChipActive]}
                  onPress={() => handleRegisterCard(u.id)}
                  disabled={cardBusyId === u.id || !!enroll}
                >
                  <Text style={[styles.roleChipText, styles.roleChipTextActive]}>
                    {cardBusyId === u.id
                      ? '...'
                      : cardIds.has(u.id)
                      ? 'Replace card'
                      : 'Register card'}
                  </Text>
                </Pressable>
                {cardIds.has(u.id) && (
                  <Pressable
                    style={styles.roleChip}
                    onPress={() => handleRemoveCard(u)}
                    disabled={cardBusyId === u.id}
                  >
                    <Text style={[styles.roleChipText, { color: COLORS.danger }]}>Remove card</Text>
                  </Pressable>
                )}
              </View>
            )}
          </View>
        )}

        {open && (
          <View style={styles.roleRow}>
            {ROLES.map((r) => (
              <Pressable
                key={r}
                style={[styles.roleChip, u.role === r && styles.roleChipActive]}
                onPress={() => handleSetRole(u.id, r)}
                disabled={savingUserId === u.id}
              >
                <Text
                  style={[styles.roleChipText, u.role === r && styles.roleChipTextActive]}
                >
                  {savingUserId === u.id && u.role !== r ? '...' : r}
                </Text>
              </Pressable>
            ))}
          </View>
        )}
      </View>
    );
  };

  const renderUserGroup = (g: UserGroup, gi: number) => {
    const open = openGroups[g.key] ?? (groupsAutoOpen || g.key === 'pending' || userGroups.length === 1);
    const groupLimit = groupLimits[g.key] ?? PAGE_SIZE;
    return (
      <View key={g.key} style={gi > 0 && styles.rowDivider}>
        <Pressable
          style={styles.groupHeader}
          onPress={() => setOpenGroups((s) => ({ ...s, [g.key]: !open }))}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          accessibilityLabel={`${g.label}, ${g.items.length} users`}
        >
          <Ionicons name={open ? 'chevron-down' : 'chevron-forward'} size={18} color={COLORS.textPrimary} />
          <Text style={styles.groupTitle} numberOfLines={1}>
            {g.label}
          </Text>
          <View style={[styles.groupCount, g.key === 'pending' && styles.groupCountPending]}>
            <Text style={styles.groupCountText}>{g.items.length}</Text>
          </View>
        </Pressable>
        {open && (
          <View style={styles.groupBody}>
            {g.items.slice(0, groupLimit).map((u, i) => renderUserRow(u, i))}
            {g.items.length > groupLimit && (
              <Pressable
                style={styles.groupMore}
                onPress={() => setGroupLimits((s) => ({ ...s, [g.key]: groupLimit + PAGE_SIZE }))}
              >
                <Text style={styles.moreText}>
                  Show {Math.min(PAGE_SIZE, g.items.length - groupLimit)} more
                </Text>
              </Pressable>
            )}
          </View>
        )}
      </View>
    );
  };

  return (
    <KeyboardAvoid>
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.scrollContent}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={styles.title}>Admin Dashboard</Text>

      <View style={styles.statsRow}>
        {tiles.map((t) => (
          <Pressable
            key={t.key}
            style={[styles.statCard, tab === t.key && styles.statCardActive]}
            onPress={() => selectTab(t.key)}
          >
            <Ionicons
              name={t.icon}
              size={18}
              color={tab === t.key ? COLORS.textOnPrimary : COLORS.primary}
            />
            <Text style={[styles.statValue, tab === t.key && styles.statTextActive]}>
              {t.value ?? 0}
            </Text>
            <Text style={[styles.statLabel, tab === t.key && styles.statTextActive]}>
              {t.label}
            </Text>
          </Pressable>
        ))}
      </View>

      {tab === 'analytics' ? (
        <AnalyticsPanel refreshKey={stats?.totalAttendance} />
      ) : (
      <>
      {/* Search */}
      <View style={styles.searchBox}>
        <Ionicons name="search-outline" size={18} color={COLORS.textSecondary} />
        <TextInput
          style={styles.searchInput}
          value={query}
          onChangeText={onSearch}
          placeholder={
            tab === 'users'
              ? 'Search name or email'
              : tab === 'events'
              ? 'Search event title or code'
              : 'Search student or event'
          }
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

      {/* Filters */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chipRow}
        keyboardShouldPersistTaps="handled"
      >
        {chips.map((c) => (
          <Pressable
            key={c.value}
            style={[styles.chip, activeChip === c.value && styles.chipActive]}
            onPress={() => pickChip(c.value)}
          >
            <Text style={[styles.chipText, activeChip === c.value && styles.chipTextActive]}>
              {c.label}
            </Text>
          </Pressable>
        ))}
      </ScrollView>

      {tab === 'users' && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipRow}
          keyboardShouldPersistTaps="handled"
        >
          {[
            { value: 'all', label: 'All programs' },
            ...PROGRAMS.map((pr) => ({ value: pr.code as string, label: pr.code as string })),
            { value: 'none', label: 'No program' },
          ].map((c) => (
            <Pressable
              key={c.value}
              style={[styles.chip, programFilter === c.value && styles.chipActive]}
              onPress={() => {
                setProgramFilter(c.value);
                setGroupLimits({});
              }}
            >
              <Text
                style={[
                  styles.chipText,
                  styles.chipTextPlain,
                  programFilter === c.value && styles.chipTextActive,
                ]}
              >
                {c.label}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      )}

      <Text style={styles.countText}>
        {total === 0
          ? '0 results'
          : tab === 'users'
          ? `${total} user${total === 1 ? '' : 's'} in ${userGroups.length} group${userGroups.length === 1 ? '' : 's'} · tap a group to open it`
          : `Showing ${shown} of ${total}`}
      </Text>

      {total === 0 ? (
        <Text style={styles.emptyText}>{emptyText}</Text>
      ) : (
        <View style={styles.listCard}>
          {/* ------------------------------ Users ------------------------------ */}
          {tab === 'users' && userGroups.map((g, gi) => renderUserGroup(g, gi))}

          {/* ----------------------------- Events ----------------------------- */}
          {tab === 'events' &&
            filteredEvents.slice(0, limit).map((e, i) => {
              const state = getEventState(
                { status: e.status, start_time: e.startTime, end_time: e.endTime },
                now
              );
              return (
                <View key={e.id} style={[styles.row, i > 0 && styles.rowDivider]}>
                  <View style={styles.rowBody}>
                    <Text style={styles.rowTitle} numberOfLines={1}>
                      {e.title}
                    </Text>
                    <Text style={styles.rowMeta} numberOfLines={1}>
                      {e.eventCode} · {e.attendeeCount} attendee{e.attendeeCount === 1 ? '' : 's'}
                    </Text>
                  </View>
                  <Badge label={STATE_LABEL[state]} tone={STATE_TONE[state]} />
                  <Pressable style={styles.deleteButton} onPress={() => handleDeleteEvent(e)} hitSlop={6}>
                    <Ionicons name="trash-outline" size={20} color={COLORS.danger} />
                  </Pressable>
                </View>
              );
            })}

          {/* ----------------------------- Records ---------------------------- */}
          {tab === 'records' &&
            filteredRecords.slice(0, limit).map((r, i) => {
              const student = userById.get(r.studentId);
              const event = eventById.get(r.eventId);
              return (
                <View key={r.id} style={[styles.row, i > 0 && styles.rowDivider]}>
                  <View style={styles.rowBody}>
                    <Text style={styles.rowTitle} numberOfLines={1}>
                      {student?.full_name || student?.email || 'Unknown student'}
                    </Text>
                    <Text style={styles.rowMeta} numberOfLines={1}>
                      {event?.title ?? 'Unknown event'}
                    </Text>
                    <Text style={styles.rowMeta}>{formatDateTime12(r.scannedAt)}</Text>
                  </View>
                  <Pressable
                    style={[
                      styles.statePill,
                      r.status === 'late' ? styles.pillLate : styles.pillPresent,
                    ]}
                    onPress={() => handleToggleStatus(r)}
                    hitSlop={6}
                  >
                    <Text style={styles.statePillText}>
                      {r.status === 'late' ? 'Late' : 'Present'}
                    </Text>
                    <Ionicons name="swap-horizontal" size={12} color="#FFFFFF" />
                  </Pressable>
                  <Pressable style={styles.deleteButton} onPress={() => handleDeleteRecord(r)} hitSlop={6}>
                    <Ionicons name="trash-outline" size={20} color={COLORS.danger} />
                  </Pressable>
                </View>
              );
            })}
        </View>
      )}

      {shown < total && (
        <Pressable style={styles.moreButton} onPress={() => setLimit((l) => l + PAGE_SIZE)}>
          <Text style={styles.moreText}>Show {Math.min(PAGE_SIZE, total - shown)} more</Text>
        </Pressable>
      )}
      {tab === 'records' && stats && stats.totalAttendance > records.length && (
        <Text style={styles.footnote}>
          Showing the {records.length} most recent scans out of {stats.totalAttendance}.
        </Text>
      )}
      </>
      )}
    </ScrollView>
    </KeyboardAvoid>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  scrollContent: { paddingHorizontal: 20, paddingTop: 20, paddingBottom: 40 },
  centered: {
    flex: 1,
    backgroundColor: COLORS.background,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  title: { fontSize: 20, fontWeight: '600', color: COLORS.textPrimary, marginBottom: 14 },
  subtitle: { fontSize: 14, color: COLORS.textSecondary },
  lockTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: COLORS.textPrimary,
    marginTop: 12,
    marginBottom: 6,
  },
  lockText: { fontSize: 14, color: COLORS.textSecondary, textAlign: 'center', lineHeight: 20 },

  // Stat tiles (also the section switcher)
  statsRow: { flexDirection: 'row', gap: 10, marginBottom: 14 },
  statCard: {
    flex: 1,
    backgroundColor: COLORS.card,
    borderRadius: 14,
    paddingVertical: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  statCardActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  statValue: { fontSize: 20, fontWeight: '700', color: COLORS.primary, marginTop: 2 },
  statLabel: { fontSize: 12, color: COLORS.textSecondary },
  statTextActive: { color: COLORS.textOnPrimary },

  // Search + filters
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.card,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 12,
  },
  searchInput: { flex: 1, paddingVertical: 10, fontSize: 15, color: COLORS.textPrimary },
  chipRow: { flexDirection: 'row', gap: 8, paddingTop: 10, paddingRight: 8 },
  chip: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.card,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  chipActive: { backgroundColor: COLORS.textPrimary, borderColor: COLORS.textPrimary },
  chipText: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.textSecondary,
    textTransform: 'capitalize',
  },
  chipTextActive: { color: COLORS.textOnPrimary },
  chipTextPlain: { textTransform: 'none' },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 12,
    paddingHorizontal: 12,
    backgroundColor: COLORS.background,
  },
  groupTitle: { flexShrink: 1, fontSize: 14, fontWeight: '700', color: COLORS.textPrimary },
  groupCount: {
    backgroundColor: COLORS.border,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 1,
  },
  groupCountPending: { backgroundColor: '#FFE0A3' },
  groupCountText: { fontSize: 12, fontWeight: '700', color: COLORS.textPrimary },
  groupBody: { borderTopWidth: 1, borderTopColor: COLORS.border },
  groupMore: { paddingVertical: 10, alignItems: 'center', borderTopWidth: 1, borderTopColor: COLORS.border },
  countText: { fontSize: 12, color: COLORS.textSecondary, marginTop: 12, marginBottom: 8 },
  emptyText: {
    fontSize: 14,
    color: COLORS.textSecondary,
    textAlign: 'center',
    marginTop: 24,
  },

  // Compact list
  listCard: {
    backgroundColor: COLORS.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  rowDivider: { borderTopWidth: 1, borderTopColor: COLORS.border },
  rowBody: { flex: 1, minWidth: 0, paddingRight: 8 },
  rowTitle: { fontSize: 15, fontWeight: '600', color: COLORS.textPrimary },
  rowMeta: { fontSize: 12, color: COLORS.textSecondary, marginTop: 1 },
  avatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  avatarText: { color: COLORS.textOnPrimary, fontSize: 14, fontWeight: '700' },
  chevron: { marginLeft: 6 },
  rolePill: {
    backgroundColor: '#EBDAC6',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 2,
  },
  rolePillAdmin: { backgroundColor: COLORS.textPrimary },
  rolePillText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.textSecondary,
    textTransform: 'capitalize',
  },
  rolePillTextAdmin: { color: COLORS.textOnPrimary },
  pendingPill: { backgroundColor: COLORS.warning + '33', marginRight: 6 },
  pendingPillText: { color: COLORS.textPrimary },
  roleRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 12, paddingBottom: 12 },
  cardIcon: { marginRight: 6 },
  cardBox: { paddingHorizontal: 12, paddingBottom: 12, gap: 8 },
  cardTitle: { fontSize: 13, fontWeight: '700', color: COLORS.textPrimary },
  cardWait: { fontSize: 14, fontWeight: '600', color: COLORS.primary },
  cardActions: { flexDirection: 'row', gap: 8 },
  roleChip: {
    flex: 1,
    backgroundColor: COLORS.background,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: 8,
    alignItems: 'center',
  },
  roleChipActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  roleChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.textSecondary,
    textTransform: 'capitalize',
  },
  roleChipTextActive: { color: '#FFFFFF' },
  statePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  statePillText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700' },
  pillPresent: { backgroundColor: '#2E7D5B' },
  pillLate: { backgroundColor: '#C77700' },
  deleteButton: { padding: 6, marginLeft: 4 },

  moreButton: {
    marginTop: 12,
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.card,
    paddingVertical: 12,
  },
  moreText: { fontSize: 14, fontWeight: '600', color: COLORS.primary },
  footnote: { fontSize: 12, color: COLORS.textSecondary, textAlign: 'center', marginTop: 12 },
});
