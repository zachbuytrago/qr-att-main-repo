import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';

import { useAuth } from './auth';
import { getProfile, type ApprovalStatus, type Role } from './profiles';

export type TabName = 'index' | 'events' | 'scan' | 'history' | 'teacher' | 'admin' | 'profile';

export const ALL_TABS: TabName[] = ['index', 'events', 'scan', 'history', 'teacher', 'admin', 'profile'];

export const TAB_ACCESS: Record<Role, TabName[]> = {
  student: ['index', 'events', 'scan', 'history', 'profile'],
  teacher: ['index', 'history', 'teacher', 'profile'],
  admin: ['index', 'history', 'teacher', 'admin', 'profile'],
};

export function canAccessTab(role: Role | null, tab: TabName): boolean {
  if (!role) return false;
  return TAB_ACCESS[role].includes(tab);
}

export function useRole(): {
  role: Role | null;
  /** 'pending' for a teacher an admin has not approved yet. */
  approval: ApprovalStatus | null;
  loading: boolean;
} {
  const { user } = useAuth();
  const [role, setRole] = useState<Role | null>(null);
  const [approval, setApproval] = useState<ApprovalStatus | null>(null);
  const [loading, setLoading] = useState(true);

  useFocusEffect(
    useCallback(() => {
      let active = true;

      if (!user) {
        setRole(null);
        setApproval(null);
        setLoading(false);
        return () => {
          active = false;
        };
      }

      setLoading(true);
      getProfile(user.id).then((profile) => {
        if (!active) return;
        setRole(profile?.role ?? 'student');
        setApproval(profile?.approval_status ?? 'approved');
        setLoading(false);
      });

      return () => {
        active = false;
      };
    }, [user])
  );

  return { role, approval, loading };
}

export function useNavRole(): { role: Role | null; loading: boolean } {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const [role, setRole] = useState<Role | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;

    const fetchRole = (showLoading: boolean) => {
      if (!userId) {
        setRole(null);
        setLoading(false);
        return;
      }
      if (showLoading) setLoading(true);
      getProfile(userId).then((profile) => {
        if (!active) return;
        setRole(profile?.role ?? 'student');
        setLoading(false);
      });
    };

    setRole(null);
    fetchRole(true);

    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') fetchRole(false);
    });

    return () => {
      active = false;
      sub.remove();
    };
  }, [userId]);

  return { role, loading };
}
