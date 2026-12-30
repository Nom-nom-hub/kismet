import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { MeResponse } from '@kismet/shared';
import { ApiError, apiRequest, readCookie } from './api';

export interface AuthState {
  me: MeResponse | null;
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  refresh: () => Promise<void>;
  setMe: (me: MeResponse | null) => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

async function fetchMe(): Promise<MeResponse | null> {
  // The readable CSRF cookie only exists while a session is active (the same hint HomeRoute
  // uses). Skipping the probe for guests keeps public pages free of a noisy 401 in the console.
  if (!readCookie('kismet_csrf')) return null;
  try {
    const data = await apiRequest<MeResponse>('/api/v1/me');
    if (!data || typeof data !== 'object' || !data.user || !data.profile) return null;
    return data;
  } catch (error) {
    if (error instanceof ApiError && (error.status === 401 || error.status === 403)) return null;
    throw error;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ['me'],
    queryFn: fetchMe,
    retry: false,
    staleTime: 15_000,
  });

  const setMe = useCallback(
    (me: MeResponse | null) => {
      queryClient.setQueryData(['me'], me);
    },
    [queryClient],
  );

  const refresh = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: ['me'] });
  }, [queryClient]);

  const logout = useCallback(async () => {
    try {
      await apiRequest('/api/v1/auth/logout', { method: 'POST' });
    } catch {
      // Even if the session was already gone, clear local state below.
    }
    queryClient.setQueryData(['me'], null);
    queryClient.removeQueries({ queryKey: ['sessions'] });
    queryClient.removeQueries({ queryKey: ['export'] });
  }, [queryClient]);

  const value = useMemo<AuthState>(
    () => ({
      me: query.data ?? null,
      isLoading: query.isPending,
      isError: query.isError,
      error: query.error,
      refresh,
      setMe,
      logout,
    }),
    [query.data, query.isPending, query.isError, query.error, refresh, setMe, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}
