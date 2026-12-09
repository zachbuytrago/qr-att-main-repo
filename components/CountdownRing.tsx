import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

type Props = {
  secondsLeft: number;
  /** Length of one QR window in seconds (the database rotates every 15 s). */
  windowSeconds?: number;
  size?: number;
};

/** Ring that empties as the QR code runs out; turns amber for the last 5 seconds. */
export default function CountdownRing({ secondsLeft, windowSeconds = 15, size = 64 }: Props) {
  const stroke = Math.max(4, Math.round(size / 10));
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const fraction = Math.min(1, Math.max(0, secondsLeft / windowSeconds));
  const color = secondsLeft <= 5 ? '#FFB74D' : '#66BB6A';

  return (
    <View
      style={{ width: size, height: size }}
      accessibilityLabel={`New code in ${secondsLeft} seconds`}
    >
      <Svg width={size} height={size}>
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke="rgba(255,255,255,0.18)"
          strokeWidth={stroke}
          fill="none"
        />
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={color}
          strokeWidth={stroke}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={`${circumference} ${circumference}`}
          strokeDashoffset={circumference * (1 - fraction)}
          rotation={-90}
          origin={`${size / 2}, ${size / 2}`}
        />
      </Svg>
      <View style={[StyleSheet.absoluteFill, styles.center]}>
        <Text style={[styles.number, { fontSize: size * 0.34 }]}>{secondsLeft}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  number: { color: '#FFFFFF', fontWeight: '800' },
});
