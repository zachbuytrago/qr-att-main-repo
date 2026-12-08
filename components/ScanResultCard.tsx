import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useRef } from 'react';
import { ActivityIndicator, Animated, StyleSheet, Text, View } from 'react-native';

import AppButton from '@/components/AppButton';
import { COLORS } from '@/constants/colors';
import type { RegisterResult } from '@/lib/attendance';

export type ResultTone = 'success' | 'warning' | 'error';

export const TONE_COLOR: Record<ResultTone, string> = {
  success: '#2E7D32',
  warning: '#C77700',
  error: '#C62828',
};

type View_ = {
  tone: ResultTone;
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  /** Extra line under the server message (what to do next). */
  hint?: string;
};

/** How each result code looks: color, icon, headline and next step. */
export function describeResult(r: RegisterResult): View_ {
  if (r.success) {
    return r.status === 'late'
      ? { tone: 'warning', icon: 'time', title: 'Checked in, but late' }
      : { tone: 'success', icon: 'checkmark-circle', title: "You're checked in!" };
  }
  switch (r.code) {
    case 'duplicate':
      return { tone: 'warning', icon: 'information-circle', title: 'Already checked in',
               hint: 'Your attendance for this event is already saved.' };
    case 'expired':
      return { tone: 'warning', icon: 'timer-outline', title: 'QR code expired',
               hint: "Scan the live code on the teacher's screen. Screenshots stop working after about 30 seconds." };
    case 'not_eligible':
      return { tone: 'error', icon: 'ban-outline', title: 'Not for your program' };
    case 'profile_incomplete':
      return { tone: 'warning', icon: 'person-circle-outline', title: 'Complete your profile',
               hint: 'Choose your program in Profile, then scan again.' };
    case 'closed':
      return { tone: 'error', icon: 'lock-closed', title: 'Event closed' };
    case 'ended':
      return { tone: 'error', icon: 'calendar-outline', title: 'Event has ended' };
    case 'not_started':
      return { tone: 'warning', icon: 'hourglass-outline', title: "Event hasn't started",
               hint: 'Try again once the event starts.' };
    case 'invalid_qr':
      return { tone: 'error', icon: 'qr-code-outline', title: 'Not a valid attendance QR' };
    case 'no_qr':
      return { tone: 'error', icon: 'image-outline', title: 'No QR code found' };
    case 'network':
      return { tone: 'error', icon: 'cloud-offline-outline', title: 'No connection' };
    case 'forbidden':
    case 'unauthorized':
      return { tone: 'error', icon: 'shield-outline', title: 'Not allowed' };
    default:
      return { tone: 'error', icon: 'close-circle', title: "Couldn't record attendance" };
  }
}

type Props = {
  /** null while the scan is being checked. */
  result: RegisterResult | null;
  onScanAgain: () => void;
  onGoToProfile: () => void;
};

/** Bottom card on the Scan screen: slides up, icon pops in. */
export default function ScanResultCard({ result, onScanAgain, onGoToProfile }: Props) {
  const slide = useRef(new Animated.Value(0)).current;
  const pop = useRef(new Animated.Value(0)).current;

  // Slide the card in once; pop the icon each time a result arrives.
  useEffect(() => {
    Animated.spring(slide, { toValue: 1, useNativeDriver: true, friction: 8 }).start();
  }, [slide]);

  useEffect(() => {
    if (!result) return;
    pop.setValue(0);
    Animated.spring(pop, { toValue: 1, useNativeDriver: true, friction: 4, tension: 120 }).start();
  }, [result, pop]);

  const cardStyle = {
    opacity: slide,
    transform: [{ translateY: slide.interpolate({ inputRange: [0, 1], outputRange: [40, 0] }) }],
  };

  if (!result) {
    return (
      <Animated.View style={[styles.card, cardStyle]}>
        <View style={styles.row}>
          <ActivityIndicator color={COLORS.primary} />
          <Text style={styles.checking}>Checking your attendance...</Text>
        </View>
      </Animated.View>
    );
  }

  const d = describeResult(result);
  const color = TONE_COLOR[d.tone];

  return (
    <Animated.View style={[styles.card, { borderTopColor: color }, cardStyle]}>
      <View style={styles.row}>
        <Animated.View style={{ transform: [{ scale: pop }] }}>
          <Ionicons name={d.icon} size={40} color={color} />
        </Animated.View>
        <View style={styles.body}>
          <Text style={[styles.title, { color }]}>{d.title}</Text>
          {result.eventTitle && <Text style={styles.event}>{result.eventTitle}</Text>}
          <Text style={styles.message}>{result.message}</Text>
          {d.hint && <Text style={styles.hint}>{d.hint}</Text>}
        </View>
      </View>

      {result.code === 'profile_incomplete' && (
        <AppButton theme="primary" title="Go to Profile" icon="person-outline" onPress={onGoToProfile} />
      )}
      <AppButton
        theme={result.code === 'profile_incomplete' ? undefined : 'primary'}
        title="Scan Again"
        icon="refresh"
        onPress={onScanAgain}
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    position: 'absolute',
    left: 20,
    right: 20,
    bottom: 24,
    backgroundColor: COLORS.card,
    borderRadius: 16,
    borderTopWidth: 5,
    borderTopColor: COLORS.border,
    padding: 16,
    gap: 12,
    shadowColor: COLORS.shadow,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 10,
    elevation: 8,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  body: { flex: 1 },
  title: { fontSize: 18, fontWeight: '800' },
  event: { fontSize: 14, fontWeight: '600', color: COLORS.textPrimary, marginTop: 2 },
  message: { fontSize: 14, color: COLORS.textSecondary, marginTop: 4, lineHeight: 19 },
  hint: { fontSize: 13, color: COLORS.textSecondary, marginTop: 4, lineHeight: 18, fontStyle: 'italic' },
  checking: { fontSize: 15, fontWeight: '600', color: COLORS.textPrimary },
});
