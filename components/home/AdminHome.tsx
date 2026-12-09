import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import AppButton from '@/components/AppButton';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import Card from '@/components/ui/Card';
import EmptyState from '@/components/ui/EmptyState';
import FadeIn from '@/components/ui/FadeIn';
import SectionHeader from '@/components/ui/SectionHeader';
import Skeleton from '@/components/ui/Skeleton';
import StatCard from '@/components/ui/StatCard';
import { COLORS } from '@/constants/colors';
import { FONT, RADII, SPACING } from '@/constants/theme';
import { setUserApproval } from '@/lib/admin';
import { loadAdminHome } from '@/lib/home';
import { useLoad } from '@/lib/useLoad';

type Props = { reloadKey: number; onSettled: () => void };

export default function AdminHome({ reloadKey, onSettled }: Props) {
  const { data, loading, error, retry } = useLoad(loadAdminHome, reloadKey, onSettled);
  // Teachers already handled on this screen, hidden right away (no refetch needed).
  const [handled, setHandled] = useState<string[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);

  const decide = async (id: string, status: 'approved' | 'rejected') => {
    setBusyId(id);
    const { error: err } = await setUserApproval(id, status);
    setBusyId(null);
    if (err) {
      Alert.alert('Could not update', err);
      return;
    }
    setHandled((h) => [...h, id]);
  };

  if (loading && !data) {
    return (
      <View>
        <Skeleton height={80} style={styles.gap} />
        <Skeleton height={120} />
      </View>
    );
  }

  if (error && !data) {
    return (
      <Card>
        <EmptyState icon="cloud-offline-outline" title="Could not load the dashboard" text={error} />
        <AppButton title="Try again" icon="refresh-outline" onPress={retry} />
      </Card>
    );
  }

  if (!data) return null;
  const pending = data.pendingTeachers.filter((t) => !handled.includes(t.id));

  return (
    <View>
      <FadeIn>
        <View style={styles.statsRow}>
          <StatCard label="Users" value={data.stats.totalUsers} icon="people-outline" />
          <StatCard label="Events" value={data.stats.totalEvents} icon="calendar-outline" color={COLORS.primary} />
        </View>
        <View style={[styles.statsRow, styles.statsRowSecond]}>
          <StatCard label="Check-ins" value={data.stats.totalAttendance} icon="checkmark-done-outline" color="#2E7D32" />
          <StatCard label="Attendance rate" value={data.rate === null ? null : `${data.rate}%`} icon="stats-chart-outline" color="#2E7D32" />
        </View>
      </FadeIn>

      <SectionHeader title="Teacher approvals" />
      <FadeIn delay={80}>
        {pending.length === 0 ? (
          <Card>
            <EmptyState icon="shield-checkmark-outline" title="No pending approvals" text="New teacher sign-ups will wait here for you." />
          </Card>
        ) : (
          <Card>
            {pending.slice(0, 2).map((t, i) => (
              <View key={t.id} style={[styles.row, i > 0 && styles.rowBorder]}>
                <View style={styles.rowText}>
                  <Text style={styles.name} numberOfLines={1}>{t.full_name || t.email}</Text>
                  <Text style={styles.meta} numberOfLines={1}>{t.email}</Text>
                  <Badge label="Pending" tone="pending" />
                </View>
                <View style={styles.rowActions}>
                  <Pressable
                    style={[styles.btn, styles.approve, busyId === t.id && styles.busy]}
                    disabled={busyId === t.id}
                    onPress={() => decide(t.id, 'approved')}
                    accessibilityRole="button"
                    accessibilityLabel={`Approve ${t.full_name || t.email}`}
                  >
                    <Text style={styles.approveText}>Approve</Text>
                  </Pressable>
                  <Pressable
                    style={[styles.btn, styles.reject, busyId === t.id && styles.busy]}
                    disabled={busyId === t.id}
                    onPress={() => decide(t.id, 'rejected')}
                    accessibilityRole="button"
                    accessibilityLabel={`Reject ${t.full_name || t.email}`}
                  >
                    <Text style={styles.rejectText}>Reject</Text>
                  </Pressable>
                </View>
              </View>
            ))}
            {pending.length > 2 && (
              <Text style={styles.more} onPress={() => router.push('/admin')}>
                +{pending.length - 2} more waiting · open Admin
              </Text>
            )}
          </Card>
        )}
      </FadeIn>

      <View style={styles.actions}>
        <Button grow variant="primary" icon="shield-outline" title="Admin" onPress={() => router.push('/admin')} />
        <Button grow icon="clipboard-outline" title="Events" onPress={() => router.push('/teacher')} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { marginBottom: SPACING.md },
  statsRow: { flexDirection: 'row', gap: SPACING.sm },
  statsRowSecond: { marginTop: SPACING.sm },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: SPACING.sm },
  rowBorder: { borderTopWidth: 1, borderTopColor: COLORS.border },
  rowText: { flex: 1, paddingRight: SPACING.sm, gap: 2 },
  rowActions: { gap: SPACING.sm },
  name: { fontSize: FONT.body, fontWeight: '600', color: COLORS.textPrimary },
  meta: { fontSize: FONT.small, color: COLORS.textSecondary },
  btn: { width: 96, height: 36, borderRadius: RADII.sm, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  approve: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  approveText: { color: COLORS.textOnPrimary, fontWeight: '700', fontSize: FONT.small },
  reject: { backgroundColor: COLORS.card, borderColor: COLORS.danger },
  rejectText: { color: COLORS.danger, fontWeight: '700', fontSize: FONT.small },
  busy: { opacity: 0.5 },
  actions: { flexDirection: 'row', gap: SPACING.sm, marginTop: SPACING.lg },
  more: { fontSize: FONT.small, fontWeight: '700', color: COLORS.primary, textAlign: 'center', paddingTop: SPACING.sm },
});
