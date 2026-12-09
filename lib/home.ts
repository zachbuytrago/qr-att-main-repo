import { getAllUsers, getStats, type AdminStats, type AdminUser } from './admin';
import { attendanceRate, getAdminAnalytics } from './analytics';
import { getAttendanceHistory, type AttendanceRecord } from './attendance';
import { getEventState, getEventsByTeacher, getEventsForStudent, type CloudEvent } from './events';

/* ---------------------------- Student ---------------------------- */

export type StudentHomeData = {
  /** Open event the student can scan for right now. */
  nowEvent: CloudEvent | null;
  /** Soonest upcoming event for the student's program. */
  nextEvent: CloudEvent | null;
  present: number;
  late: number;
  absent: number;
  /** Attended ÷ (attended + absent), whole percent, or null with no data yet. */
  rate: number | null;
  recent: AttendanceRecord[];
};

/** True when the event is open to everyone or to the student's program. */
export function isEligible(event: CloudEvent, program: string | null): boolean {
  if (!event.target_programs || event.target_programs.length === 0) return true;
  return !!program && event.target_programs.includes(program);
}

/** Eligible events that are over (ended or closed) and the student never scanned. */
export function missedEvents(
  events: CloudEvent[],
  attendedIds: string[],
  program: string | null,
  now: number = Date.now()
): CloudEvent[] {
  const attended = new Set(attendedIds);
  return events.filter((e) => {
    if (attended.has(e.id) || !isEligible(e, program)) return false;
    const state = getEventState(e, now);
    return state === 'ended' || state === 'closed';
  });
}

export async function loadStudentHome(
  userId: string,
  program: string | null
): Promise<StudentHomeData> {
  const [eventsRes, history] = await Promise.all([
    getEventsForStudent(userId),
    getAttendanceHistory(userId),
  ]);
  if (eventsRes.error) throw new Error(eventsRes.error);

  const attended = new Set(eventsRes.attendedIds);
  const now = Date.now();
  const eligible = eventsRes.events.filter((e) => isEligible(e, program));

  const nowEvent =
    eligible.find((e) => !attended.has(e.id) && getEventState(e, now) === 'ongoing') ?? null;
  const nextEvent = eligible.find((e) => getEventState(e, now) === 'upcoming') ?? null;

  const absent = missedEvents(eventsRes.events, eventsRes.attendedIds, program, now).length;

  const late = history.filter((h) => h.status === 'late').length;
  const present = history.length - late;
  const total = history.length + absent;

  return {
    nowEvent,
    nextEvent,
    present,
    late,
    absent,
    rate: total > 0 ? Math.round((history.length / total) * 100) : null,
    recent: history.slice(0, 3),
  };
}

/* ---------------------------- Teacher ---------------------------- */

export type TeacherHomeData = {
  /** Open events happening right now (up to 3 shown live). */
  live: CloudEvent[];
  upcomingCount: number;
  totalCount: number;
};

export async function loadTeacherHome(userId: string): Promise<TeacherHomeData> {
  const events = await getEventsByTeacher(userId);
  const now = Date.now();
  return {
    live: events.filter((e) => getEventState(e, now) === 'ongoing').slice(0, 3),
    upcomingCount: events.filter((e) => getEventState(e, now) === 'upcoming').length,
    totalCount: events.length,
  };
}

/* ----------------------------- Admin ----------------------------- */

export type AdminHomeData = {
  stats: AdminStats;
  /** Campus-wide attended ÷ expected, or null when analytics are unavailable. */
  rate: number | null;
  pendingTeachers: AdminUser[];
};

export async function loadAdminHome(): Promise<AdminHomeData> {
  const [stats, users, analytics] = await Promise.all([
    getStats(),
    getAllUsers(),
    getAdminAnalytics().catch(() => null),
  ]);
  return {
    stats,
    rate: analytics ? attendanceRate(analytics.totals) : null,
    pendingTeachers: users.filter((u) => u.role === 'teacher' && u.approval_status === 'pending'),
  };
}
