import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { AdminPermission, AdminSessionUser } from '@kismet/shared';
import { adminRequest, isAdminApiError } from './api';

interface AuthContextValue {
  user: AdminSessionUser | null;
  isLoading: boolean;
  /** A network or server failure other than 401 while checking the session. */
  loadError: unknown;
  refetch: () => void;
  login: (email: string, password: string) => Promise<AdminSessionUser>;
  logout: () => Promise<void>;
  can: (permission: AdminPermission) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const meQuery = useQuery({
    queryKey: ['admin', 'me'],
    queryFn: ({ signal }) =>
      adminRequest<{ user: AdminSessionUser }>('/auth/me', { signal }).then((data) => data.user),
    retry: false,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });

  const login = useCallback(
    async (email: string, password: string) => {
      const data = await adminRequest<{ user: AdminSessionUser }>('/auth/login', {
        method: 'POST',
        body: { email, password },
      });
      queryClient.setQueryData(['admin', 'me'], data.user);
      return data.user;
    },
    [queryClient],
  );

  const logout = useCallback(async () => {
    try {
      await adminRequest<{ loggedOut: boolean }>('/auth/logout', { method: 'POST', body: {} });
    } finally {
      queryClient.clear();
      queryClient.setQueryData(['admin', 'me'], null);
    }
  }, [queryClient]);

  const value = useMemo<AuthContextValue>(() => {
    const user = meQuery.data ?? null;
    const unauthorized = isAdminApiError(meQuery.error) && meQuery.error.status === 401;
    const loadError = unauthorized ? null : meQuery.error;
    const permissions = new Set(user?.permissions ?? []);
    return {
      user,
      isLoading: meQuery.isPending,
      loadError,
      refetch: () => {
        void meQuery.refetch();
      },
      login,
      logout,
      can: (permission: AdminPermission) => permissions.has(permission),
    };
  }, [meQuery, login, logout]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside <AuthProvider>');
  return context;
}
