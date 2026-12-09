import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';

import { COLORS } from '@/constants/colors';
import { FONT, RADII, SPACING } from '@/constants/theme';

type Props = TextInputProps & {
  label: string;
  icon?: keyof typeof Ionicons.glyphMap;
  /** Inline message under the field; also turns the border red. */
  error?: string | null;
};

/** Labeled input used by Login and Register: icon, focus highlight, inline error. */
export default function TextField({ label, icon, error, style, onFocus, onBlur, ...rest }: Props) {
  const [focused, setFocused] = useState(false);

  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>{label}</Text>
      <View
        style={[
          styles.field,
          focused && styles.focused,
          !!error && styles.errored,
          rest.editable === false && styles.disabled,
        ]}
      >
        {icon && <Ionicons name={icon} size={20} color={focused ? COLORS.primary : COLORS.textSecondary} />}
        <TextInput
          {...rest}
          style={[styles.input, style]}
          placeholderTextColor={COLORS.textSecondary}
          accessibilityLabel={label}
          onFocus={(e) => {
            setFocused(true);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            onBlur?.(e);
          }}
        />
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: SPACING.sm },
  label: {
    fontSize: FONT.small + 1,
    fontWeight: '600',
    color: COLORS.textPrimary,
    marginBottom: 6,
    marginTop: 2,
  },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.card,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 14,
  },
  focused: { borderColor: COLORS.primary, borderWidth: 2, paddingHorizontal: 13 },
  errored: { borderColor: COLORS.danger },
  disabled: { opacity: 0.6 },
  input: { flex: 1, paddingVertical: 12, fontSize: 16, color: COLORS.textPrimary },
  error: { fontSize: FONT.caption, color: COLORS.danger, marginTop: 4 },
});
