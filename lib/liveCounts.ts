import { useCallback, useEffect, useState } from 'react';

import { supabase } from './supabase';
import { useRealtimeRefresh } from './realtime';

export type LiveCounts = {
  expected: number;
  present: number;
  late: number;
  /** Students expected but with no attendance record yet. */
  missing: number;
};

export type RecentCheckIn = {
  key: string;
  /** Privacy-friendly display name, e.g. "Maria S.". */
  name: string;
  status: 'present' | 'late';
  at: string;
};

/**
 * "Maria Santos" -> "Maria S.". Used on screens other people can see, so a
 * full name is never shown. Falls back to the start of the email address.
 */
export function shortName(full: string | null | undefined): string {
  const text = (full ?? '').trim();
  if (!text) return 'Student';
  if (text.includes('@')) {
    const local = text.split('@')[0].split(/[._-]/)[0];
    return local ? local.charAt(0).toUpperCase() + local.slice(1) : 'Student';
  }
  const parts = text.split(/\s+/);
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[parts.length - 1].charAt(0).toUpperCase()}.`;
}

/**
 * Live Expected / Present / Late / Missing numbers for one event, and
 * optionally the last few check-ins (for the projector view).
 * Event: attendance row inserted -> Handler: realtime refresh -> Action:
 * re-count -> Result: the teacher's counters change without a manual refresh.
 */
export function useLiveCounts(
  event: { id: string; target_programs: string[] } | null,
  options: { recent?: boolean } = {}
) {
  const withRecent = !!options.recent;
  const [counts, setCounts] = useState<LiveCounts | null>(null);
  const [recent, setRecent] = useState<RecentCheckIn[]>([]);
  const [error, setError] = useState<string | null>(null);

  const eventId = event?.id ?? null;
  const programsKey = (event?.target_programs ?? []).join(',');

  const load = useCallback(async () => {
    if (!eventId) return;

    const attendanceRes = await supabase
      .from('attendance')
      .select('status')
      .eq('event_id', eventId);

    let expectedQuery = supabase
      .from('profiles')
      .select('id', { count: 'exact', head: true })
      .eq('role', 'student');
    if (programsKey) expectedQuery = expectedQuery.in('program', programsKey.split(','));
    const expectedRes = await expectedQuery;

    if (attendanceRes.error || expectedRes.error) {
      setError(attendanceRes.error?.message ?? expectedRes.error?.message ?? 'Could not load counts.');
      return;
    }

    const rows = attendanceRes.data ?? [];
    const late = rows.filter((r: any) => r.status === 'late').length;
    const present = rows.length - late;
    const expected = expectedRes.count ?? 0;

    setError(null);
    setCounts({ expected, present, late, missing: Math.max(0, expected - rows.length) });

    if (withRecent) {
      const lastRes = await supabase
        .from('attendance')
        .select('student_id, status, scanned_at')
        .eq('event_id', eventId)
        .order('scanned_at', { ascending: false })
        .limit(3);

      const last = lastRes.data ?? [];
      const ids = Array.from(new Set(last.map((r: any) => r.student_id as string)));
      const names: Record<string, string> = {};
      if (ids.length > 0) {
        const { data: profs } = await supabase
          .from('profiles')
          .select('id, full_name, email')
          .in('id', ids);
        (profs ?? []).forEach((p: any) => {
          names[p.id] = shortName(p.full_name || p.email);
        });
      }
      setRecent(
        last.map((r: any) => ({
          key: `${r.student_id}-${r.scanned_at}`,
          name: names[r.student_id] ?? 'Student',
          status: r.status === 'late' ? 'late' : 'present',
          at: r.scanned_at,
        }))
      );
    }
  }, [eventId, programsKey, withRecent]);

  useEffect(() => {
    setCounts(null);
    setRecent([]);
    setError(null);
    load();
  }, [load]);

  useRealtimeRefresh('live-counts', ['attendance'], load, !!eventId);

  return { counts, recent, error };
}
