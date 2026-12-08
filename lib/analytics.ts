import { supabase } from './supabase';

export type AnalyticsCounts = {
  expected: number;
  attended: number;
  late: number;
};

export type ProgramAnalytics = AnalyticsCounts & { program: string };

export type EventAnalytics = AnalyticsCounts & {
  title: string;
  code: string;
  start_time: string;
};

export type AdminAnalytics = {
  totals: AnalyticsCounts & { students: number; events: number };
  byProgram: ProgramAnalytics[];
  topEvents: EventAnalytics[];
  trend: EventAnalytics[];
};

/** Campus-wide analytics from the get_admin_analytics() database function (admins only). */
export async function getAdminAnalytics(): Promise<AdminAnalytics> {
  const { data, error } = await supabase.rpc('get_admin_analytics');
  if (error) throw new Error(error.message);

  const res = data as any;
  if (!res?.ok) throw new Error(res?.message ?? 'Could not load analytics.');

  return {
    totals: res.totals,
    byProgram: res.by_program ?? [],
    topEvents: res.top_events ?? [],
    trend: res.trend ?? [],
  };
}

/** Attended ÷ expected as a whole percent, capped at 100. */
export function attendanceRate(c: AnalyticsCounts): number | null {
  if (!c.expected) return null;
  return Math.min(100, Math.round((c.attended / c.expected) * 100));
}

/** Share of attendees who were late, as a whole percent. */
export function lateRate(c: AnalyticsCounts): number | null {
  if (!c.attended) return null;
  return Math.round((c.late / c.attended) * 100);
}
