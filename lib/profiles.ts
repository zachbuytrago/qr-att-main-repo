import { supabase } from './supabase';

export type Role = 'student' | 'teacher' | 'admin';

/** Teachers start as 'pending' after sign-up until an admin approves them. */
export type ApprovalStatus = 'pending' | 'approved' | 'rejected';

export type Profile = {
  id: string;
  email: string;
  full_name: string | null;
  role: Role;
  approval_status: ApprovalStatus;
  student_number: string | null;
  section: string | null;
  program: string | null;
  major: string | null;
};

export async function getProfile(userId: string): Promise<Profile | null> {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, email, full_name, role, approval_status, student_number, section, program, major')
    .eq('id', userId)
    .maybeSingle();

  if (error || !data) {
    return null;
  }

  return data as Profile;
}

export async function updateProfile(
  userId: string,
  updates: {
    full_name?: string;
    role?: Role;
    student_number?: string | null;
    section?: string | null;
    program?: string | null;
    major?: string | null;
  }
): Promise<{ error: string | null }> {
  const { error } = await supabase
    .from('profiles')
    .update(updates)
    .eq('id', userId);

  return { error: error?.message ?? null };
}