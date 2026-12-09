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

/**
 * Live Expected / Present / Late / Missing numbers for one event.
 * Event: attendance row inserted -> Handler: realtime refresh -> Action:
 * re-count -> Result: the teacher's counters change without a manual refresh.
 */
export function useLiveCounts(
  event: { id: string; target_programs: string[] } | null
) {
  const [counts, setCounts] = useState<LiveCounts | null>(null);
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
  }, [eventId, programsKey]);

  useEffect(() => {
    setCounts(null);
    setError(null);
    load();
  }, [load]);

  useRealtimeRefresh('live-counts', ['attendance'], load, !!eventId);

  return { counts, error };
}
