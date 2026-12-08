// Academic programs. Keep in sync with the `programs` table in
// supabase/schema.sql (the database is the source of truth: it rejects any
// code not in that table).

export const PROGRAMS = [
  { code: 'BSIT', name: 'BS Information Technology' },
  { code: 'BSHM', name: 'BS Hospitality Management' },
  { code: 'BSEntrep', name: 'BS Entrepreneurship' },
  { code: 'BPED', name: 'Bachelor of Physical Education' },
  { code: 'BEED', name: 'Bachelor of Elementary Education' },
  { code: 'BSED', name: 'Bachelor of Secondary Education' },
] as const;

export type ProgramCode = (typeof PROGRAMS)[number]['code'];

/** Programs that require a major. */
export const PROGRAMS_WITH_MAJORS: readonly string[] = ['BSED'];

export const BSED_MAJORS = ['English', 'Mathematics', 'Science'] as const;
export type Major = (typeof BSED_MAJORS)[number];

export function needsMajor(program: string | null | undefined): boolean {
  return !!program && PROGRAMS_WITH_MAJORS.includes(program);
}

export function programName(code: string | null | undefined): string | null {
  if (!code) return null;
  return PROGRAMS.find((p) => p.code === code)?.name ?? code;
}

/** e.g. "BSED – Mathematics" or "BSIT". */
export function programLabel(
  program: string | null | undefined,
  major?: string | null
): string | null {
  if (!program) return null;
  return major ? `${program} – ${major}` : program;
}

/** Who an event is for, e.g. "All programs" or "BSIT, BSHM". */
export function targetLabel(targets: readonly string[] | null | undefined): string {
  return targets && targets.length > 0 ? targets.join(', ') : 'All programs';
}

export const PROGRAM_OPTIONS = PROGRAMS.map((p) => ({ value: p.code, label: p.code }));
export const MAJOR_OPTIONS = BSED_MAJORS.map((m) => ({ value: m, label: m }));
