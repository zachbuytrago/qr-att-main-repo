import { supabase } from './supabase';

/* ------------------------------------------------------------------ */
/* RFID cards (admin): link a student's ID card to their account        */
/* ------------------------------------------------------------------ */

export type CardResult = { ok: boolean; code: string; message: string; expiresAt?: string };

function toResult(data: unknown, error: { message: string } | null): CardResult {
  if (error || !data) {
    return { ok: false, code: 'network', message: 'Could not reach the server. Try again.' };
  }
  const res = data as { ok: boolean; code?: string; message?: string; expires_at?: string };
  return {
    ok: !!res.ok,
    code: res.code ?? (res.ok ? 'ok' : 'error'),
    message: res.message ?? (res.ok ? 'Done.' : 'Something went wrong.'),
    expiresAt: res.expires_at,
  };
}

/** Ids of students who already have a card (admins can read all; others only their own). */
export async function getCardStudentIds(): Promise<Set<string>> {
  const { data, error } = await supabase.from('student_cards').select('student_id');
  if (error) return new Set();
  return new Set((data ?? []).map((r: any) => r.student_id as string));
}

/** When this student's card was linked (ISO), or null if they have none. */
export async function getCardLinkedAt(studentId: string): Promise<string | null> {
  const { data, error } = await supabase
    .from('student_cards')
    .select('linked_at')
    .eq('student_id', studentId)
    .maybeSingle();
  if (error || !data) return null;
  return (data as { linked_at: string }).linked_at ?? null;
}

/** Opens a 30 second window: the next unknown card tapped at the kiosk is linked to this student. */
export async function startCardEnrollment(studentId: string): Promise<CardResult> {
  const { data, error } = await supabase.rpc('start_card_enrollment', { p_student_id: studentId });
  return toResult(data, error);
}

export async function cancelCardEnrollment(): Promise<CardResult> {
  const { data, error } = await supabase.rpc('cancel_card_enrollment');
  return toResult(data, error);
}

export async function removeCard(studentId: string): Promise<CardResult> {
  const { data, error } = await supabase.rpc('remove_card', { p_student_id: studentId });
  return toResult(data, error);
}
