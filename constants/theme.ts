// Design tokens shared by the new UI components. Colors still come from
// constants/colors.ts so the existing brown / cream look is unchanged.
import { COLORS } from './colors';

export const SPACING = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

export const RADII = { sm: 8, md: 12, lg: 16, pill: 999 } as const;

export const FONT = {
  caption: 12,
  small: 13,
  body: 15,
  title: 18,
  heading: 22,
  display: 28,
} as const;

export const SHADOW = {
  card: {
    shadowColor: COLORS.shadow,
    shadowOpacity: 0.08,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
} as const;

export type Tone = 'present' | 'late' | 'absent' | 'open' | 'closed' | 'pending' | 'info';

/** Foreground / background pair for each status badge. */
export const TONES: Record<Tone, { fg: string; bg: string }> = {
  present: { fg: '#2E7D32', bg: '#E3F1E4' },
  open: { fg: '#2E7D32', bg: '#E3F1E4' },
  late: { fg: '#B26A00', bg: '#FFF0D6' },
  pending: { fg: '#B26A00', bg: '#FFF0D6' },
  absent: { fg: COLORS.danger, bg: '#FBE4E2' },
  closed: { fg: '#6B5B55', bg: '#EFE6DC' },
  info: { fg: COLORS.primary, bg: '#F5E6E4' },
};
