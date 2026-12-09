import { supabase } from './supabase';
import { parseQRPayload } from './qr';

/* ------------------------------------------------------------------ */
/* Student: scan a QR code and record attendance                       */
/* ------------------------------------------------------------------ */

export type AttendanceStatus = 'present' | 'late';

export type AttendanceRecord = {
  id: string;
  eventId: string;
  eventTitle: string;
  scannedAt: string;
  status: AttendanceStatus;
  /** How you checked in (phone QR or ID card at the kiosk). */
  method: CheckinMethod;
  /** Your latest uniform result for this event, or null = not checked. */
  uniform: UniformResult | null;
};

/**
 * Result codes: the ones from record_attendance() ('ok', 'duplicate',
 * 'expired', 'invalid_qr', 'closed', 'not_started', 'ended', 'not_eligible',
 * 'profile_incomplete', 'forbidden', 'unauthorized') plus app-side 'network'.
 */
export type RegisterCode = string;

export type RegisterResult = {
  success: boolean;
  code: RegisterCode;
  message: string;
  eventTitle?: string;
  status?: AttendanceStatus;
  /** The event's check-in method ('qr' | 'kiosk' | 'both'), when the server says. */
  checkinMode?: string;
};

export async function registerAttendance(
  rawPayload: string,
  _studentId?: string
): Promise<RegisterResult> {
  const parsed = parseQRPayload(rawPayload);
  if (!parsed.ok) {
    return { success: false, code: 'invalid_qr', message: parsed.message };
  }

  const { data, error } = await supabase.rpc('record_attendance', {
    p_event_code: parsed.payload.event,
    p_token: parsed.payload.t,
  });

  if (error) {
    return {
      success: false,
      code: 'network',
      message: 'Could not record attendance. Check your connection and try again.',
    };
  }

  const res = data as {
    ok: boolean;
    code: string;
    message: string;
    title?: string;
    status?: AttendanceStatus;
    checkin_mode?: string;
  };

  return {
    success: res.ok,
    code: res.code ?? (res.ok ? 'ok' : 'error'),
    message: res.message,
    eventTitle: res.title,
    status: res.ok ? (res.status === 'late' ? 'late' : 'present') : undefined,
    checkinMode: res.checkin_mode,
  };
}

export async function getAttendanceHistory(
  studentId: string
): Promise<AttendanceRecord[]> {
  const { data, error } = await supabase
    .from('attendance')
    .select('id, event_id, scanned_at, status, method, events ( event_code, title )')
    .eq('student_id', studentId)
    .order('scanned_at', { ascending: false });

  if (error) throw new Error(error.message);

  // Students can read their own uniform results; the newest per event wins.
  const uniform = new Map<string, UniformResult>();
  const { data: checks } = await supabase
    .from('uniform_checks')
    .select('event_id, result, created_at')
    .eq('student_id', studentId)
    .order('created_at', { ascending: false });
  (checks ?? []).forEach((c: any) => {
    if (c.event_id && !uniform.has(c.event_id)) {
      uniform.set(c.event_id, c.result === 'compliant' ? 'compliant' : 'noncompliant');
    }
  });

  return (data ?? []).map((row: any) => ({
    id: row.id,
    eventId: row.events?.event_code ?? '',
    eventTitle: row.events?.title ?? '',
    scannedAt: row.scanned_at,
    status: (row.status === 'late' ? 'late' : 'present') as AttendanceStatus,
    method: (row.method === 'rfid' ? 'rfid' : 'qr') as CheckinMethod,
    uniform: uniform.get(row.event_id) ?? null,
  }));
}

export type UniformResult = 'compliant' | 'noncompliant';
export type CheckinMethod = 'qr' | 'rfid';

/** Teacher: mark a student's uniform by hand (they must already be checked in). */
export async function setUniformManual(
  eventId: string,
  studentId: string,
  result: UniformResult
): Promise<{ ok: boolean; message: string }> {
  const { data, error } = await supabase.rpc('set_uniform_manual', {
    p_event_id: eventId,
    p_student_id: studentId,
    p_result: result,
  });
  if (error || !data) return { ok: false, message: 'Could not save. Check your connection.' };
  const res = data as { ok: boolean; message?: string };
  return { ok: !!res.ok, message: res.message ?? (res.ok ? 'Saved.' : 'Could not save.') };
}

/* ------------------------------------------------------------------ */
/* Teacher: my events + who attended                                   */
/* ------------------------------------------------------------------ */

export type TeacherEventAttendance = {
  eventId: string;
  eventCode: string;
  title: string;
  startTime: string | null;
  endTime: string | null;
  venue: string | null;
  status: 'open' | 'closed';
  /** Empty = all programs. */
  targetPrograms: string[];
  attendeeCount: number;
  presentCount: number;
  lateCount: number;
  attendees: {
    studentId: string;
    studentName: string | null;
    scannedAt: string;
    status: AttendanceStatus;
    /** How they checked in: phone QR or RFID card at the kiosk. */
    method: CheckinMethod;
    /** Latest uniform result for this event, or null = not checked. */
    uniform: UniformResult | null;
  }[];
};

export type TeacherEventSummary = {
  eventId: string;
  eventCode: string;
  title: string;
  status: 'open' | 'closed';
  attendeeCount: number;
};

export async function getTeacherEventAttendance(
  userId: string,
  allEvents: boolean = false
): Promise<TeacherEventAttendance[]> {
  let query = supabase
    .from('events')
    .select('id, event_code, title, start_time, end_time, venue, status, target_programs')
    .order('created_at', { ascending: false });
  if (!allEvents) query = query.eq('created_by', userId);

  const { data: events, error: eventError } = await query;

  if (eventError) throw new Error(eventError.message);
  if (!events) return [];

  const eventIds = events.map((e: any) => e.id);
  if (eventIds.length === 0) return [];

  const { data: attendance, error: attError } = await supabase
    .from('attendance')
    .select('student_id, scanned_at, event_id, status, method')
    .in('event_id', eventIds)
    .order('scanned_at', { ascending: false });

  if (attError) throw new Error(attError.message);
  if (!attendance) return [];

  // Latest uniform result per student per event (rows come newest first).
  const uniform = new Map<string, UniformResult>();
  const { data: checks } = await supabase
    .from('uniform_checks')
    .select('student_id, event_id, result, created_at')
    .in('event_id', eventIds)
    .order('created_at', { ascending: false });
  (checks ?? []).forEach((c: any) => {
    const key = `${c.event_id}:${c.student_id}`;
    if (!uniform.has(key)) uniform.set(key, c.result === 'compliant' ? 'compliant' : 'noncompliant');
  });

  const studentIds = Array.from(new Set(attendance.map((a: any) => a.student_id as string)));
  const names: Record<string, string> = {};
  if (studentIds.length > 0) {
    const { data: profs } = await supabase
      .from('profiles')
      .select('id, full_name, email')
      .in('id', studentIds);
    (profs ?? []).forEach((p: any) => {
      names[p.id] = p.full_name || p.email;
    });
  }

  return events.map((e: any) => {
    const rows = attendance.filter((a: any) => a.event_id === e.id);
    return {
      eventId: e.id,
      eventCode: e.event_code,
      title: e.title,
      startTime: e.start_time,
      endTime: e.end_time,
      venue: e.venue,
      status: e.status,
      targetPrograms: e.target_programs ?? [],
      attendeeCount: rows.length,
      presentCount: rows.filter((a: any) => a.status !== 'late').length,
      lateCount: rows.filter((a: any) => a.status === 'late').length,
      attendees: rows.map((a: any) => ({
        studentId: a.student_id,
        studentName: names[a.student_id] ?? null,
        scannedAt: a.scanned_at,
        status: (a.status === 'late' ? 'late' : 'present') as AttendanceStatus,
        method: (a.method === 'rfid' ? 'rfid' : 'qr') as CheckinMethod,
        uniform: uniform.get(`${e.id}:${a.student_id}`) ?? null,
      })),
    };
  });
}

/* ------------------------------------------------------------------ */
/* Live counts: Expected / Present / Late / Absent                     */
/* ------------------------------------------------------------------ */

export type EventStats = {
  /** Students the event is for (its target programs, or all students). */
  expected: number;
  present: number;
  late: number;
  /** Expected students with no scan yet. */
  absent: number;
};

/** Counts come from the get_event_stats() database function (creator or admin only). */
export async function getEventStats(eventId: string): Promise<EventStats | null> {
  const { data, error } = await supabase.rpc('get_event_stats', { p_event_id: eventId });
  if (error || !data) return null;

  const res = data as { ok: boolean } & Partial<EventStats>;
  if (!res.ok) return null;

  return {
    expected: res.expected ?? 0,
    present: res.present ?? 0,
    late: res.late ?? 0,
    absent: res.absent ?? 0,
  };
}

export type MissingStudent = {
  studentId: string;
  studentName: string;
  program: string | null;
};

/**
 * Students the event is for who have not scanned yet.
 * RLS only returns students targeted by the teacher's own events (admins see all).
 */
export async function getMissingStudents(
  targetPrograms: string[],
  attendeeIds: string[]
): Promise<MissingStudent[]> {
  let query = supabase
    .from('profiles')
    .select('id, full_name, email, program')
    .eq('role', 'student')
    .order('full_name', { ascending: true });
  if (targetPrograms.length > 0) query = query.in('program', targetPrograms);

  const { data, error } = await query;
  if (error) throw new Error(error.message);

  const attended = new Set(attendeeIds);
  return (data ?? [])
    .filter((p: any) => !attended.has(p.id))
    .map((p: any) => ({
      studentId: p.id,
      studentName: p.full_name || p.email,
      program: p.program,
    }));
}

export async function getTeacherEventSummary(
  teacherId: string
): Promise<TeacherEventSummary[]> {
  const full = await getTeacherEventAttendance(teacherId);
  return full.map((e) => ({
    eventId: e.eventId,
    eventCode: e.eventCode,
    title: e.title,
    status: e.status,
    attendeeCount: e.attendeeCount,
  }));
}