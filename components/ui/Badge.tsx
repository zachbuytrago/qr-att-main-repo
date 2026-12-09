import { StyleSheet, Text, View } from 'react-native';

import { FONT, RADII, TONES, type Tone } from '@/constants/theme';

type Props = { label: string; tone?: Tone };

/** Small colored pill, e.g. Present / Late / Open / Pending. */
export default function Badge({ label, tone = 'info' }: Props) {
  const { fg, bg } = TONES[tone];
  return (
    <View style={[styles.pill, { backgroundColor: bg }]}>
      <Text style={[styles.text, { color: fg }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: RADII.pill,
  },
  text: { fontSize: FONT.caption, fontWeight: '700' },
});
