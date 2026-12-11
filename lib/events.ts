import { supabase } from './supabase';

export type EventStatus = 'open' | 'closed';

/** How students can check in: rotating QR on their phone, the RFID kiosk, or both. */
export type CheckinMode = 'qr' | 'kiosk' | 'both';

export const CHECKIN_MODE_LABEL: Record<CheckinMode, string> = {
  qr: 'QR only',
  kiosk: 'Kiosk only',
  both: 'QR + Kiosk',
};

export type Event = {
  eventId: string;
  title: string;
  start: string;
  end: string;
  venue?: string;
  description?: string;
  graceMinutes?: number;
  /** Program codes that may attend. Empty = all programs. */
  targetPrograms?: string[];
  checkinMode?: CheckinMode;
};

export type CloudEvent = {
  id: string;
  event_code: string;
  title: string;
  start_time: string | null;
  end_time: string | null;
  venue: string | null;
  description: string | null;
  grace_minutes: number;
  /** Empty array = open to all programs. */
  target_programs: string[];
  /** 'qr' | 'kiosk' | 'both' (default 'both'). */
  checkin_mode: CheckinMode;
  status: EventStatus;
  created_by: string | null;
  created_at: string;
  /** Teacher switched the kiosk on for this event (several events can be on at once). */
  kiosk_on?: boolean;
};

function toUtcISO(value?: string): string | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export async function createEvent(
  event: Event
): Promise<{ error: string | null }> {
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { error } = await supabase.from('events').insert(
    {
      event_code: event.eventId,
      title: event.title,
      start_time: toUtcISO(event.start),
      end_time: toUtcISO(event.end),
      venue: event.venue?.trim() || null,
      description: event.description?.trim() || null,
      grace_minutes: event.graceMinutes ?? 15,
      target_programs: event.targetPrograms ?? [],
      checkin_mode: event.checkinMode ?? 'both',
      created_by: user?.id ?? null,
    }
  );

  if (error?.code === '23505') {
    return { error: 'That event code is already taken. Please save again.' };
  }
  return { error: error?.message ?? null };
}

export type EventUpdate = {
  title?: string;
  start?: string;
  end?: string;
  venue?: string;
  description?: string;
  graceMinutes?: number;
  targetPrograms?: string[];
  checkinMode?: CheckinMode;
};

export async function updateEvent(
  eventId: string,
  updates: EventUpdate
): Promise<{ error: string | null }> {
  const payload: Record<string, any> = {};
  if (updates.title !== undefined) payload.title = updates.title;
  if (updates.start !== undefined) payload.start_time = toUtcISO(updates.start);
  if (updates.end !== undefined) payload.end_time = toUtcISO(updates.end);
  if (updates.venue !== undefined) payload.venue = updates.venue.trim() || null;
  if (updates.description !== undefined) {
    payload.description = updates.description.trim() || null;
  }

  if (updates.graceMinutes !== undefined) payload.grace_minutes = updates.graceMinutes;
  if (updates.targetPrograms !== undefined) payload.target_programs = updates.targetPrograms;
  if (updates.checkinMode !== undefined) payload.checkin_mode = updates.checkinMode;

  const { error } = await supabase.from('events').update(payload).eq('id', eventId);
  return { error: error?.message ?? null };
}

export async function setEventStatus(
  eventId: string,
  status: EventStatus
): Promise<{ error: string | null }> {
  const { error } = await supabase.from('events').update({ status }).eq('id', eventId);
  return { error: error?.message ?? null };
}

export async function getEventsByTeacher(
  teacherId: string
): Promise<CloudEvent[]> {
  const { data, error } = await supabase
    .from('events')
    .select('*')
    .eq('created_by', teacherId)
    .order('created_at', { ascending: false });

  if (error) throw new Error(error.message);
  return (data ?? []) as CloudEvent[];
}

export async function getAllEventsForAdmin(): Promise<CloudEvent[]> {
  const { data, error } = await supabase
    .from('events')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) throw new Error(error.message);
  return (data ?? []) as CloudEvent[];
}

/* ------------------------------------------------------------------ */
/* Kiosk (RFID gate): which event do card taps count for?               */
/* ------------------------------------------------------------------ */

/** The event picked on the kiosk dashboard (card taps count for it), or null. Staff can read this. */
export async function getKioskEventId(): Promise<string | null> {
  const { data, error } = await supabase
    .from('gate_settings')
    .select('kiosk_event_id')
    .maybeSingle();
  if (error || !data) return null;
  return (data as { kiosk_event_id: string | null }).kiosk_event_id ?? null;
}

export type KioskSetResult = { ok: boolean; code: string; message: string };

/** Switch the kiosk ON for an event (other events stay on). The database checks the rules. */
export async function setKioskEvent(eventId: string | null): Promise<KioskSetResult> {
  const { data, error } = await supabase.rpc('set_kiosk_event', { p_event_id: eventId });
  if (error || !data) {
    return { ok: false, code: 'network', message: 'Could not reach the server. Try again.' };
  }
  const res = data as { ok: boolean; code?: string; message?: string };
  return {
    ok: !!res.ok,
    code: res.code ?? (res.ok ? 'ok' : 'error'),
    message: res.message ?? (res.ok ? 'Done.' : 'Something went wrong.'),
  };
}

/** Switch the kiosk OFF for one event. Other events that are on stay on. */
export async function unsetKioskEvent(eventId: string): Promise<KioskSetResult> {
  const { data, error } = await supabase.rpc('unset_kiosk_event', { p_event_id: eventId });
  if (error || !data) {
    return { ok: false, code: 'network', message: 'Could not reach the server. Try again.' };
  }
  const res = data as { ok: boolean; code?: string; message?: string };
  return {
    ok: !!res.ok,
    code: res.code ?? (res.ok ? 'ok' : 'error'),
    message: res.message ?? (res.ok ? 'Done.' : 'Something went wrong.'),
  };
}

export async function rotateEventSecret(eventId: string): Promise<{ error: string | null }> {
  const { error } = await supabase.rpc('rotate_event_secret', { p_event_id: eventId });
  return { error: error?.message ?? null };
}

export type EventQrToken = {
  token: string;
  /** When this token stops being the current one (ISO string). */
  expiresAt: string;
  /** Seconds each token is the current one. */
  period: number;
};

/**
 * Rotating QR: ask the server for the token to show right now.
 * The event secret never leaves the database; only short-lived tokens do.
 */
export async function getEventQr(code: string): Promise<EventQrToken | null> {
  const { data, error } = await supabase.rpc('get_event_qr', { p_event_code: code });
  if (error || !data) return null;

  const res = data as {
    ok: boolean;
    token?: string;
    expires_at?: string;
    period?: number;
  };
  if (!res.ok || !res.token || !res.expires_at) return null;

  return { token: res.token, expiresAt: res.expires_at, period: res.period ?? 15 };
}

export async function getEventByCode(
  code: string
): Promise<CloudEvent | null> {
  const { data, error } = await supabase
    .from('events')
    .select('*')
    .eq('event_code', code)
    .maybeSingle();

  if (error || !data) {
    return null;
  }

  return data as CloudEvent;
}

/* ------------------------------------------------------------------ */
/* Student: browse events                                              */
/* ------------------------------------------------------------------ */

export type EventState = 'ongoing' | 'upcoming' | 'ended' | 'closed';

export function getEventState(
  event: Pick<CloudEvent, 'status' | 'start_time' | 'end_time'>,
  now: number = Date.now()
): EventState {
  if (event.status === 'closed') return 'closed';
  const start = event.start_time ? new Date(event.start_time).getTime() : null;
  const end = event.end_time ? new Date(event.end_time).getTime() : null;
  if (end !== null && now > end) return 'ended';
  if (start !== null && now < start) return 'upcoming';
  return 'ongoing';
}

export async function getEventsForStudent(studentId: string): Promise<{
  events: CloudEvent[];
  attendedIds: string[];
  error: string | null;
}> {
  const [eventsRes, attendanceRes] = await Promise.all([
    supabase.from('events').select('*').order('start_time', { ascending: true }),
    supabase.from('attendance').select('event_id').eq('student_id', studentId),
  ]);

  if (eventsRes.error) {
    return { events: [], attendedIds: [], error: eventsRes.error.message };
  }

  return {
    events: (eventsRes.data ?? []) as CloudEvent[],
    attendedIds: (attendanceRes.data ?? []).map((r: any) => r.event_id as string),
    error: null,
  };
}
