import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useRef } from 'react';
import { Animated, Modal, Pressable, StatusBar, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import QRCode from 'react-native-qrcode-svg';

import CountdownRing from '@/components/CountdownRing';
import LiveCounts from '@/components/LiveCounts';
import FadeIn from '@/components/ui/FadeIn';
import type { LiveCounts as Counts, RecentCheckIn } from '@/lib/liveCounts';
import { formatTime12 } from '@/lib/format';

export type ProjectorLive = {
  counts: Counts | null;
  recent: RecentCheckIn[];
  ended: boolean;
  error?: string | null;
};

type Props = {
  visible: boolean;
  payload: string | null;
  title?: string;
  code?: string;
  /** e.g. "For: BSIT, BSHM". */
  subtitle?: string;
  /** Seconds until the QR rotates; draws the countdown ring when given. */
  secondsLeft?: number;
  windowSeconds?: number;
  /** Text next to the ring (or the only status line when there is no ring). */
  status?: string;
  /** Live counters and the latest check-ins. Omit for a plain QR screen. */
  live?: ProjectorLive;
  onClose: () => void;
};

/** Green dot that gently pulses so the room can see the screen is live. */
function LiveDot() {
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 700, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);
  return (
    <Animated.View
      style={[
        styles.liveDot,
        { opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 0.35] }) },
      ]}
    />
  );
}

/**
 * Projector view: big rotating QR, countdown ring, live counters and the
 * last check-ins (first name + initial only). Dark and high contrast.
 */
export default function FullscreenQRModal({
  visible,
  payload,
  title,
  code,
  subtitle,
  secondsLeft,
  windowSeconds = 15,
  status,
  live,
  onClose,
}: Props) {
  const { width, height } = useWindowDimensions();
  const landscape = width > height * 1.1;
  const hasLive = !!live;

  const qrSize = landscape
    ? Math.min(height * 0.72, width * 0.42)
    : hasLive
    ? Math.min(width * 0.74, height * 0.38)
    : Math.min(width, height) * 0.78;

  const statusText =
    status ?? (secondsLeft !== undefined ? `New code in ${secondsLeft}s` : undefined);

  return (
    <Modal
      visible={visible && !!payload}
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
      supportedOrientations={['portrait', 'landscape']}
    >
      <StatusBar hidden />
      <View style={styles.backdrop}>
        <Pressable
          style={styles.closeButton}
          onPress={onClose}
          hitSlop={16}
          accessibilityRole="button"
          accessibilityLabel="Exit fullscreen"
        >
          <Ionicons name="close" size={28} color="#FFFFFF" />
        </Pressable>

        <View style={[styles.layout, landscape && styles.layoutRow]}>
          <View style={styles.qrColumn}>
            {payload && (
              <View style={styles.qrBox}>
                <QRCode value={payload} size={qrSize} />
              </View>
            )}
            <View style={styles.timerRow}>
              {secondsLeft !== undefined && (
                <CountdownRing secondsLeft={secondsLeft} windowSeconds={windowSeconds} size={56} />
              )}
              {statusText ? <Text style={styles.status}>{statusText}</Text> : null}
            </View>
          </View>

          <View style={[styles.infoColumn, landscape && styles.infoColumnRow]}>
            <View style={styles.titleBlock}>
              {hasLive && (
                <View style={styles.liveRow}>
                  <LiveDot />
                  <Text style={styles.liveText}>LIVE</Text>
                </View>
              )}
              {title ? <Text style={styles.title}>{title}</Text> : null}
              {code ? <Text style={styles.code}>{code}</Text> : null}
              {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
            </View>

            {live && (
              <>
                <LiveCounts counts={live.counts} error={live.error} ended={live.ended} variant="projector" />

                <Text style={styles.feedTitle}>Just checked in</Text>
                {live.recent.length === 0 ? (
                  <Text style={styles.feedEmpty}>Waiting for the first scan...</Text>
                ) : (
                  live.recent.map((r) => (
                    <FadeIn key={r.key}>
                      <View style={styles.feedRow}>
                        <Ionicons
                          name={r.status === 'late' ? 'time' : 'checkmark-circle'}
                          size={22}
                          color={r.status === 'late' ? '#FFB74D' : '#66BB6A'}
                        />
                        <Text style={styles.feedName} numberOfLines={1}>
                          {r.name}
                        </Text>
                        <Text style={styles.feedMeta}>
                          {r.status === 'late' ? 'Late' : 'Present'} · {formatTime12(r.at)}
                        </Text>
                      </View>
                    </FadeIn>
                  ))
                )}
              </>
            )}
          </View>
        </View>

        <Text style={styles.hint}>Tap ✕ to exit fullscreen</Text>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: '#000000',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    paddingVertical: 24,
  },
  closeButton: {
    position: 'absolute',
    top: 40,
    right: 20,
    padding: 8,
    zIndex: 2,
  },
  layout: { width: '100%', alignItems: 'center', gap: 20 },
  layoutRow: { flexDirection: 'row', justifyContent: 'center', gap: 36 },
  qrColumn: { alignItems: 'center', gap: 14 },
  qrBox: { backgroundColor: '#FFFFFF', padding: 16, borderRadius: 16 },
  timerRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  status: { fontSize: 18, fontWeight: '700', color: '#FFFFFF' },
  infoColumn: { width: '100%', gap: 12 },
  infoColumnRow: { flex: 1, maxWidth: 520 },
  titleBlock: { alignItems: 'center', gap: 2 },
  liveRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 2 },
  liveDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#EF5350' },
  liveText: { fontSize: 13, fontWeight: '800', letterSpacing: 2, color: '#EF5350' },
  title: { fontSize: 26, fontWeight: '800', color: '#FFFFFF', textAlign: 'center' },
  code: { fontSize: 14, color: '#BBBBBB', textAlign: 'center' },
  subtitle: { fontSize: 15, color: '#DDDDDD', textAlign: 'center', marginTop: 2 },
  feedTitle: {
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: '#BBBBBB',
    marginTop: 4,
  },
  feedEmpty: { fontSize: 16, color: '#888888' },
  feedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 14,
    marginBottom: 8,
  },
  feedName: { flex: 1, fontSize: 20, fontWeight: '700', color: '#FFFFFF' },
  feedMeta: { fontSize: 14, color: '#CCCCCC' },
  hint: { position: 'absolute', bottom: 14, fontSize: 12, color: '#777777' },
});
