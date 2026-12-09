import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { COLORS } from '@/constants/colors';
import { CONTROL, FONT, RADII, SEMANTIC, SHADOW } from '@/constants/theme';

export type Segment<T extends string> = { value: T; label: string; count?: number };

type Props<T extends string> = {
  options: Segment<T>[];
  value: T;
  onChange: (value: T) => void;
  style?: StyleProp<ViewStyle>;
};

/**
 * All options visible at once, equal widths, no sideways scrolling.
 * With counts, each segment shows the number above its label.
 */
export default function SegmentedControl<T extends string>({ options, value, onChange, style }: Props<T>) {
  const withCounts = options.some((o) => o.count !== undefined);
  return (
    <View style={[styles.track, withCounts && styles.trackTall, style]} accessibilityRole="tablist">
      {options.map((o) => {
        const active = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={o.count !== undefined ? `${o.label}, ${o.count}` : o.label}
            style={[styles.segment, active && styles.segmentActive]}
          >
            {o.count !== undefined && (
              <Text style={[styles.count, active && styles.textActive]}>{o.count}</Text>
            )}
            <Text
              style={[styles.label, active && styles.textActive]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}
            >
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    flexDirection: 'row',
    backgroundColor: SEMANTIC.neutralBg,
    borderRadius: RADII.md,
    padding: 4,
    gap: 4,
    minHeight: CONTROL.md,
  },
  trackTall: { minHeight: 60 },
  segment: {
    flex: 1,
    flexBasis: 0,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADII.sm,
    paddingHorizontal: 4,
    paddingVertical: 6,
  },
  segmentActive: { backgroundColor: COLORS.card, ...SHADOW.card },
  count: { fontSize: FONT.title, fontWeight: '800', color: COLORS.textSecondary },
  label: { fontSize: FONT.small, fontWeight: '600', color: COLORS.textSecondary },
  textActive: { color: COLORS.primary },
});
