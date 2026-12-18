import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';

function jsonResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
  };
}

function renderApp() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>,
  );
}

const MODERATOR = {
  id: '00000000-0000-4000-8000-000000000004',
  email: 'moderator@kismet.local',
  username: 'moderator',
  role: 'moderator',
  permissions: [
    'moderation:read',
    'moderation:write',
    'appeals:read',
    'appeals:write',
    'users:read',
    'oversight:read',
    'audit:read',
  ],
  lastActiveAt: null,
};

afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState({}, '', '/admin/');
});

describe('admin app entry', () => {
  it('shows the staff sign-in screen to an unauthenticated visitor', async () => {
    window.history.replaceState({}, '', '/admin/cases');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse(401, {
          error: { code: 'UNAUTHENTICATED', message: 'Sign in to continue.' },
        }),
      ),
    );
    renderApp();
    expect(
      await screen.findByRole('heading', { name: 'Sign in to the admin console' }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/Work email/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Password/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument();
  });

  it('shows the moderator overview with real queue figures and a role-denied metrics screen', async () => {
    window.history.replaceState({}, '', '/admin/');
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/auth/me')) return jsonResponse(200, { data: { user: MODERATOR } });
      if (url.includes('/admin/cases')) {
        return jsonResponse(200, {
          data: {
            cases: [
              {
                id: 'case-1',
                status: 'open',
                priority: 'high',
                summary: 'Repeated hostile messages',
                subjectUserId: null,
                subjectUsername: 'noah',
                assignedModeratorId: null,
                reportCount: 1,
                categories: ['harassment'],
                openAppeals: 0,
                openedAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
                closedAt: null,
              },
            ],
          },
        });
      }
      if (url.includes('/admin/appeals')) return jsonResponse(200, { data: { appeals: [] } });
      return jsonResponse(404, { error: { code: 'NOT_FOUND', message: 'Not found' } });
    });
    vi.stubGlobal('fetch', fetchMock);
    renderApp();

    expect(
      await screen.findByRole('heading', { name: 'Welcome back, moderator' }),
    ).toBeInTheDocument();
    expect(await screen.findByText('Repeated hostile messages')).toBeInTheDocument();
    expect(await screen.findByText('Open cases')).toBeInTheDocument();
    expect(
      screen.getByText(/Platform metrics and service health are available to admins/),
    ).toBeInTheDocument();
  });

  it('shows a role-denied screen when a moderator opens the metrics screen', async () => {
    window.history.replaceState({}, '', '/admin/metrics');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('/auth/me')) return jsonResponse(200, { data: { user: MODERATOR } });
        return jsonResponse(404, { error: { code: 'NOT_FOUND', message: 'Not found' } });
      }),
    );
    renderApp();
    expect(
      await screen.findByRole('heading', { name: 'You do not have access to this screen' }),
    ).toBeInTheDocument();
    expect(screen.getByText('metrics:read')).toBeInTheDocument();
  });
});
