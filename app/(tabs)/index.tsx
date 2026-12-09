import { useCallback, useState } from 'react';
import { RefreshControl, SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';

import AdminHome from '@/components/home/AdminHome';
import StudentHome from '@/components/home/StudentHome';
import TeacherHome from '@/components/home/TeacherHome';
import Badge from '@/components/ui/Badge';
import FadeIn from '@/components/ui/FadeIn';
import Skeleton from '@/components/ui/Skeleton';
import { COLORS } from '@/constants/colors';
import { FONT, SPACING } from '@/constants/theme';
import { useAuth } from '@/lib/auth';
import { getProfile } from '@/lib/profiles';
import { programLabel } from '@/lib/programs';
import { useRole } from '@/lib/role';
import { useLoad } from '@/lib/useLoad';

function greeting(): string {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}

export default function Index() {
  const { user } = useAuth();
  const { role, approval, loading: roleLoading } = useRole();
  const [reloadKey, setReloadKey] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  // Home only scrolls when its content is taller than the screen (small phones, big fonts).
  const [boxH, setBoxH] = useState(0);
  const [contentH, setContentH] = useState(0);
  const needsScroll = boxH > 0 && contentH > boxH + 1;

  const { data: profile } = useLoad(
    () => (user ? getProfile(user.id) : Promise.resolve(null)),
    reloadKey
  );

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    setReloadKey((k) => k + 1);
  }, []);
  const onSettled = useCallback(() => setRefreshing(false), []);

  const firstName = (profile?.full_name || user?.email || '').split(/[\s@]/)[0];
  const roleLabel = role === 'admin' ? 'Administrator' : role === 'teacher' ? 'Teacher' : null;

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView
        contentContainerStyle={styles.content}
        scrollEnabled={needsScroll}
        showsVerticalScrollIndicator={needsScroll}
        bounces={needsScroll}
        overScrollMode={needsScroll ? 'auto' : 'never'}
        onLayout={(e) => setBoxH(e.nativeEvent.layout.height)}
        onContentSizeChange={(_, h) => setContentH(h)}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.primary} />
        }
      >
        <FadeIn>
          <Text style={styles.hello}>{greeting()},</Text>
          {firstName ? (
            <Text style={styles.name}>{firstName}</Text>
          ) : (
            <Skeleton width={160} height={32} />
          )}
          <View style={styles.badges}>
            {roleLabel && <Badge label={roleLabel} tone="info" />}
            {role === 'student' && profile?.program && (
              <Badge label={programLabel(profile.program, profile.major) ?? ''} tone="info" />
            )}
          </View>
        </FadeIn>

        <View style={styles.body}>
          {roleLoading || !role || !user ? (
            <Skeleton height={120} />
          ) : role === 'admin' ? (
            <AdminHome reloadKey={reloadKey} onSettled={onSettled} />
          ) : role === 'teacher' ? (
            <TeacherHome
              userId={user.id}
              approved={approval === 'approved'}
              reloadKey={reloadKey}
              onSettled={onSettled}
            />
          ) : (
            <StudentHome
              userId={user.id}
              program={profile?.program ?? null}
              reloadKey={reloadKey}
              onSettled={onSettled}
            />
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  content: { paddingHorizontal: SPACING.xl, paddingTop: SPACING.lg, paddingBottom: SPACING.lg },
  hello: { fontSize: FONT.body, color: COLORS.textSecondary },
  name: { fontSize: FONT.display, fontWeight: '800', color: COLORS.textPrimary },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm, marginTop: SPACING.sm },
  body: { marginTop: SPACING.md },
});
