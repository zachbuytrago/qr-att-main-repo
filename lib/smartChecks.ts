import {
  attendanceRate,
  lateRate,
  uniformCoverage,
  uniformRate,
  type AdminAnalytics,
} from './analytics';

/**
 * "Smart checks": plain, rule-based flags computed from the analytics numbers.
 * No AI model and no data leaves the device; every rule is listed below.
 */
export type CheckSeverity = 'alert' | 'watch' | 'good';

export type SmartCheck = {
  id: string;
  severity: CheckSeverity;
  title: string;
  detail: string;
};

export const THRESHOLDS = {
  /** A program or event under this attendance % is flagged. */
  lowAttendance: 60,
  /** A program this many points under the campus average is flagged. */
  gapFromAverage: 15,
  /** A late share above this % is flagged. */
  highLate: 30,
  /** Fewer expected check-ins than this is too little data to judge. */
  minExpected: 5,
  /** A drop of at least this many points over 3 recent events is a decline. */
  trendDrop: 10,
  /** A program under this uniform-compliance % is flagged. */
  lowUniform: 80,
  /** Fewer uniform results than this is too little data to judge. */
  minUniform: 5,
  /** Below this % of check-ins having a uniform result is "mostly not checked". */
  lowCoverage: 50,
} as const;

const ORDER: Record<CheckSeverity, number> = { alert: 0, watch: 1, good: 2 };

export function runSmartChecks(data: AdminAnalytics): SmartCheck[] {
  const t = THRESHOLDS;
  const out: SmartCheck[] = [];
  const overall = attendanceRate(data.totals);

  // 1. Programs with low attendance (or nobody showing up at all).
  for (const p of data.byProgram) {
    if (p.expected < t.minExpected) continue;
    const rate = attendanceRate(p);
    if (rate === null) continue;
    if (p.attended === 0) {
      out.push({
        id: `zero-${p.program}`,
        severity: 'alert',
        title: `${p.program}: no check-ins yet`,
        detail: `${p.expected} expected check-ins and none recorded. Is the program set on their events?`,
      });
    } else if (rate < t.lowAttendance) {
      out.push({
        id: `low-${p.program}`,
        severity: 'alert',
        title: `${p.program} attendance is ${rate}%`,
        detail: `Below the ${t.lowAttendance}% mark (${p.attended} of ${p.expected} expected).`,
      });
    } else if (overall !== null && overall - rate >= t.gapFromAverage) {
      out.push({
        id: `gap-${p.program}`,
        severity: 'watch',
        title: `${p.program} trails the campus average`,
        detail: `${rate}% vs ${overall}% campus-wide.`,
      });
    }
  }

  // 2. Late arrivals.
  const overallLate = lateRate(data.totals);
  if (overallLate !== null && overallLate > t.highLate) {
    out.push({
      id: 'late-campus',
      severity: 'watch',
      title: `${overallLate}% of check-ins are late`,
      detail: 'Consider a longer grace period or an earlier start reminder.',
    });
  }
  for (const p of data.byProgram) {
    if (p.attended < t.minExpected) continue;
    const l = lateRate(p);
    if (l !== null && l > t.highLate && (overallLate === null || l > overallLate)) {
      out.push({
        id: `late-${p.program}`,
        severity: 'watch',
        title: `${p.program} is often late`,
        detail: `${l}% of their check-ins were late (${p.late} of ${p.attended}).`,
      });
    }
  }

  // 3. Recent events with very low turnout.
  const low = data.trend.filter((e) => {
    const r = attendanceRate(e);
    return e.expected >= t.minExpected && r !== null && r < t.lowAttendance;
  });
  if (low.length > 0) {
    const worst = low.reduce((a, b) =>
      (attendanceRate(a) ?? 0) <= (attendanceRate(b) ?? 0) ? a : b
    );
    out.push({
      id: 'low-events',
      severity: low.length >= 3 ? 'alert' : 'watch',
      title: `${low.length} recent event${low.length > 1 ? 's' : ''} under ${t.lowAttendance}%`,
      detail: `Lowest: "${worst.title}" at ${attendanceRate(worst)}%.`,
    });
  }

  // 4. Declining trend across the last three events.
  const rates = data.trend.slice(-3).map((e) => attendanceRate(e));
  if (
    rates.length === 3 &&
    rates.every((r): r is number => r !== null) &&
    rates[0] > rates[1] &&
    rates[1] > rates[2] &&
    rates[0] - rates[2] >= t.trendDrop
  ) {
    out.push({
      id: 'trend-down',
      severity: 'watch',
      title: 'Attendance is trending down',
      detail: `Last three events: ${rates.join('% → ')}%.`,
    });
  }

  // 5. Uniform compliance (kiosk and teacher marks).
  for (const p of data.byProgram) {
    if ((p.uniform_checked ?? 0) < t.minUniform) continue;
    const u = uniformRate(p);
    if (u !== null && u < t.lowUniform) {
      out.push({
        id: `uniform-${p.program}`,
        severity: 'watch',
        title: `${p.program} uniform compliance is ${u}%`,
        detail: `Below the ${t.lowUniform}% mark (${p.uniform_compliant ?? 0} of ${p.uniform_checked} checked).`,
      });
    }
  }

  // 6. Many check-ins with no uniform result (only when the kiosk is actually in use).
  const coverage = uniformCoverage(data.totals);
  if (
    coverage !== null &&
    (data.totals.uniform_checked ?? 0) > 0 &&
    data.totals.attended >= 10 &&
    coverage < t.lowCoverage
  ) {
    out.push({
      id: 'uniform-coverage',
      severity: 'watch',
      title: `${100 - coverage}% of check-ins have no uniform result`,
      detail: 'Students who check in by QR are "Not checked". Use the kiosk for events where uniform matters.',
    });
  }

  if (out.length === 0) {
    out.push({
      id: 'all-good',
      severity: 'good',
      title: 'No issues found',
      detail: overall === null ? 'Not enough data yet.' : `Campus attendance is ${overall}% and no program stands out.`,
    });
  }

  return out.sort((a, b) => ORDER[a.severity] - ORDER[b.severity]);
}
