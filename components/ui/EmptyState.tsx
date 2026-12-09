import Ionicons from '@expo/vector-icons/Ionicons';
import { StyleSheet, Text, View } from 'react-native';

import { COLORS } from '@/constants/colors';
import { FONT, SPACING } from '@/constants/theme';

type Props = { icon: keyof typeof Ionicons.glyphMap; title: string; text?: string };

export default function EmptyState({ icon, title, text }: Props) {
  return (
    <View style={styles.box}>
      <Ionicons name={icon} size={36} color={COLORS.surface} />
      <Text style={styles.title}>{title}</Text>
      {text ? <Text style={styles.text}>{text}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: 'center', paddingVertical: SPACING.xl, paddingHorizontal: SPACING.lg },
  title: { fontSize: FONT.body, fontWeight: '700', color: COLORS.textPrimary, marginTop: SPACING.sm },
  text: { fontSize: FONT.small, color: COLORS.textSecondary, textAlign: 'center', marginTop: 4 },
});
