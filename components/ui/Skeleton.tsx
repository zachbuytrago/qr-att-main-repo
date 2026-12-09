import { useEffect, useRef } from 'react';
import { Animated, type DimensionValue, type StyleProp, type ViewStyle } from 'react-native';

import { COLORS } from '@/constants/colors';
import { RADII } from '@/constants/theme';

type Props = { width?: DimensionValue; height?: number; style?: StyleProp<ViewStyle> };

/** Pulsing placeholder shown while data loads. */
export default function Skeleton({ width = '100%', height = 16, style }: Props) {
  const pulse = useRef(new Animated.Value(0.4)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.4, duration: 700, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  return (
    <Animated.View
      style={[
        { width, height, borderRadius: RADII.sm, backgroundColor: COLORS.border, opacity: pulse },
        style,
      ]}
    />
  );
}
