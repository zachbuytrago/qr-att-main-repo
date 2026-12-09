import Ionicons from '@expo/vector-icons/Ionicons';
import { StyleSheet, Text, View } from 'react-native';

import { COLORS } from '@/constants/colors';
import { FONT, RADII, SPACING } from '@/constants/theme';

/** Red message box with an icon, shared by the sign-in and sign-up screens. */
export default function ErrorBanner({ message }: { message: string }) {
  return (
    <View style={styles.box} accessibilityRole="alert" accessibilityLiveRegion="polite">
      <Ionicons name="alert-circle" size={18} color={COLORS.danger} />
      <Text style={styles.text}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.danger + '14',
    borderRadius: RADII.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginTop: SPACING.md,
  },
  text: { flex: 1, fontSize: FONT.small + 1, color: COLORS.danger },
});
