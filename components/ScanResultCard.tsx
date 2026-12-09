import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useMemo, useRef } from 'react';
import { ActivityIndicator, Animated, Pressable, StyleSheet, Text, View } from 'react-native';

import { COLORS } from '@/constants/colors';
import type { RegisterResult } from '@/lib/attendance';
import { formatTime12 } from '@/lib/format';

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
      : {
          tone: 'success',
          icon: 'checkmark-circle',
          title: "You're checked in!",
          hint:
            r.checkinMode === 'both'
              ? 'Want your uniform checked too? Tap your ID card at the kiosk.'
              : undefined,
        };
  }
  switch (r.code) {
    case 'duplicate':
      return { tone: 'warning', icon: 'information-circle', title: 'Already checked in',
               hint: 'Your attendance for this event is already saved.' };
    case 'kiosk_only':
      return { tone: 'warning', icon: 'card-outline', title: 'Check in at the kiosk',
               hint: 'This event takes attendance at the kiosk. Tap your ID card on the reader.' };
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

/**
 * Scan feedback. While checking: a small card at the bottom. Once the server
 * answers: the whole screen turns green / amber / red with a big icon, so it
 * is readable from across a room when the phone is mirrored on a projector.
 */
export default function ScanResultCard({ result, onScanAgain, onGoToProfile }: Props) {
  const slide = useRef(new Animated.Value(0)).current;
  const fade = useRef(new Animated.Value(0)).current;
  const pop = useRef(new Animated.Value(0)).current;
  const textIn = useRef(new Animated.Value(0)).current;

  // Checking card: slide up once.
  useEffect(() => {
    Animated.spring(slide, { toValue: 1, useNativeDriver: true, friction: 8 }).start();
  }, [slide]);

  // Result screen: fade the color in, pop the icon, then bring in the text.
  useEffect(() => {
    if (!result) return;
    fade.setValue(0);
    pop.setValue(0);
    textIn.setValue(0);
    Animated.parallel([
      Animated.timing(fade, { toValue: 1, duration: 200, useNativeDriver: true }),
      Animated.spring(pop, { toValue: 1, useNativeDriver: true, friction: 5, tension: 110 }),
      Animated.timing(textIn, { toValue: 1, duration: 350, delay: 150, useNativeDriver: true }),
    ]).start();
  }, [result, fade, pop, textIn]);

  // Time shown on the success screen (when the answer arrived).
  const checkedAt = useMemo(() => formatTime12(new Date()), [result]);

  if (!result) {
    return (
      <Animated.View
        style={[
          styles.card,
          {
            opacity: slide,
            transform: [{ translateY: slide.interpolate({ inputRange: [0, 1], outputRange: [40, 0] }) }],
          },
        ]}
      >
        <View style={styles.row}>
          <ActivityIndicator color={COLORS.primary} />
          <Text style={styles.checking}>Checking your attendance...</Text>
        </View>
      </Animated.View>
    );
  }

  const d = describeResult(result);
  const color = TONE_COLOR[d.tone];
  const textStyle = {
    opacity: textIn,
    transform: [{ translateY: textIn.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) }],
  };

  return (
    <Animated.View style={[StyleSheet.absoluteFill, styles.overlay, { backgroundColor: color, opacity: fade }]}>
      <Animated.View style={[styles.iconCircle, { transform: [{ scale: pop }] }]}>
        <Ionicons name={d.icon} size={92} color="#FFFFFF" />
      </Animated.View>

      <Animated.View
        style={[styles.textBlock, textStyle]}
        accessibilityLiveRegion="polite"
        accessible
        accessibilityLabel={`${d.title}. ${result.message}`}
      >
        <Text style={styles.bigTitle}>{d.title}</Text>
        {result.eventTitle ? <Text style={styles.bigEvent}>{result.eventTitle}</Text> : null}
        {result.success ? <Text style={styles.bigTime}>Recorded at {checkedAt}</Text> : null}
        <Text style={styles.bigMessage}>{result.message}</Text>
        {d.hint ? <Text style={styles.bigHint}>{d.hint}</Text> : null}
      </Animated.View>

      <Animated.View style={[styles.actions, textStyle]}>
        {result.code === 'profile_incomplete' && (
          <Pressable
            style={[styles.bigButton, styles.bigButtonSolid]}
            onPress={onGoToProfile}
            accessibilityRole="button"
          >
            <Ionicons name="person-outline" size={20} color={color} />
            <Text style={[styles.bigButtonText, { color }]}>Go to Profile</Text>
          </Pressable>
        )}
        <Pressable
          style={[
            styles.bigButton,
            result.code === 'profile_incomplete' ? styles.bigButtonOutline : styles.bigButtonSolid,
          ]}
          onPress={onScanAgain}
          accessibilityRole="button"
        >
          <Ionicons
            name="refresh"
            size={20}
            color={result.code === 'profile_incomplete' ? '#FFFFFF' : color}
          />
          <Text
            style={[
              styles.bigButtonText,
              { color: result.code === 'profile_incomplete' ? '#FFFFFF' : color },
            ]}
          >
            {result.success ? 'Done, scan another' : 'Scan again'}
          </Text>
        </Pressable>
      </Animated.View>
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
  checking: { fontSize: 15, fontWeight: '600', color: COLORS.textPrimary },

  overlay: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
    gap: 22,
  },
  iconCircle: {
    width: 150,
    height: 150,
    borderRadius: 75,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  textBlock: { alignItems: 'center', gap: 6 },
  bigTitle: { fontSize: 30, fontWeight: '800', color: '#FFFFFF', textAlign: 'center' },
  bigEvent: { fontSize: 20, fontWeight: '700', color: '#FFFFFF', textAlign: 'center' },
  bigTime: { fontSize: 16, fontWeight: '600', color: 'rgba(255,255,255,0.9)' },
  bigMessage: { fontSize: 16, color: 'rgba(255,255,255,0.9)', textAlign: 'center', lineHeight: 22 },
  bigHint: {
    fontSize: 14,
    color: 'rgba(255,255,255,0.85)',
    textAlign: 'center',
    lineHeight: 20,
    fontStyle: 'italic',
  },
  actions: { width: '100%', gap: 12, marginTop: 8 },
  bigButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 12,
    paddingVertical: 16,
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  bigButtonSolid: { backgroundColor: '#FFFFFF' },
  bigButtonOutline: { backgroundColor: 'transparent' },
  bigButtonText: { fontSize: 17, fontWeight: '800' },
});
