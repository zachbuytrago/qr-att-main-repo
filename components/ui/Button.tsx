import Ionicons from '@expo/vector-icons/Ionicons';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { COLORS } from '@/constants/colors';
import { CONTROL, FONT, RADII, SEMANTIC } from '@/constants/theme';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success';

type Props = {
  title: string;
  onPress: () => void;
  icon?: keyof typeof Ionicons.glyphMap;
  variant?: ButtonVariant;
  size?: 'md' | 'sm';
  disabled?: boolean;
  loading?: boolean;
  /** Use inside a row of buttons: each one takes an equal share of the width. */
  grow?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
};

const LOOK: Record<ButtonVariant, { bg: string; fg: string; border: string }> = {
  primary: { bg: COLORS.primary, fg: '#FFFFFF', border: COLORS.primary },
  secondary: { bg: COLORS.card, fg: COLORS.primary, border: COLORS.border },
  ghost: { bg: 'transparent', fg: COLORS.primary, border: 'transparent' },
  danger: { bg: SEMANTIC.dangerBg, fg: SEMANTIC.danger, border: SEMANTIC.dangerBg },
  success: { bg: SEMANTIC.successBg, fg: SEMANTIC.success, border: SEMANTIC.success },
};

/** The one button used everywhere: same height, radius and icon spacing in every variant. */
export default function Button({
  title,
  onPress,
  icon,
  variant = 'secondary',
  size = 'md',
  disabled,
  loading,
  grow,
  style,
  accessibilityLabel,
}: Props) {
  const look = LOOK[variant];
  const off = disabled || loading;
  return (
    <Pressable
      onPress={onPress}
      disabled={off}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ disabled: !!off, busy: !!loading }}
      style={({ pressed }) => [
        styles.base,
        {
          height: CONTROL[size],
          backgroundColor: look.bg,
          borderColor: look.border,
          paddingHorizontal: size === 'md' ? 18 : 14,
        },
        grow && styles.grow,
        pressed && !off && styles.pressed,
        off && styles.disabled,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={look.fg} />
      ) : (
        <>
          {icon && <Ionicons name={icon} size={size === 'md' ? 20 : 18} color={look.fg} />}
          <Text
            style={[styles.label, { color: look.fg, fontSize: size === 'md' ? FONT.body : FONT.small }]}
            numberOfLines={1}
          >
            {title}
          </Text>
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: RADII.md,
    borderWidth: 1,
  },
  grow: { flex: 1, flexBasis: 0 },
  label: { fontWeight: '700' },
  pressed: { opacity: 0.8, transform: [{ scale: 0.98 }] },
  disabled: { opacity: 0.5 },
});
