import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@kismet/ui';
import { App } from '../App';

function renderAt(path: string) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <MemoryRouter initialEntries={[path]}>
          <App />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

function jsonResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
  };
}

function apiError(status: number, code: string, message: string, details?: unknown) {
  return jsonResponse(status, { error: { code, message, details } });
}

const UNAUTHENTICATED = () => apiError(401, 'UNAUTHENTICATED', 'Sign in to continue.');

type Handler = (url: string, init?: RequestInit) => ReturnType<typeof jsonResponse> | undefined;

function mockFetch(handler: Handler) {
  const calls: Array<{ url: string; method: string; body?: string }> = [];
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    const method = (init?.method ?? 'GET').toUpperCase();
    calls.push({ url, method, body: typeof init?.body === 'string' ? init.body : undefined });
    if (url.includes('/api/v1/health')) {
      return jsonResponse(200, {
        data: {
          status: 'ok',
          service: 'kismet-api',
          version: '0.1.0',
          environment: 'test',
          timestamp: '2026-01-01T00:00:00Z',
          uptimeSeconds: 1,
        },
      });
    }
    const result = handler(url, init);
    if (result) return result;
    return apiError(404, 'NOT_FOUND', `No mock for ${method} ${url}`);
  });
  vi.stubGlobal('fetch', fn);
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

const MIRA_PUBLIC_PROFILE = {
  username: 'mira',
  displayName: 'Mira Lane',
  bio: 'Film club regular.',
  avatarUrl: null,
  countryCode: 'PT',
  city: 'Lisbon',
  socialLinks: [{ label: 'Letterboxd', url: 'https://example.test/mira' }],
  languages: ['en', 'pt'],
  interests: [{ id: 'i1', slug: 'film', name: 'Film', description: '', category: 'arts' }],
  memberSince: '2026-01-05T10:00:00.000Z',
  onlineStatus: 'online',
  visibility: 'members',
};

describe('authentication pages', () => {
  it('skips the session probe when a guest has no session cookie', async () => {
    const calls = mockFetch(() => undefined);
    renderAt('/');
    expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument();
    expect(calls.some((call) => call.url.endsWith('/api/v1/me'))).toBe(false);
  });

  it('redirects guests from a protected route to the login page', async () => {
    mockFetch((url) => (url.endsWith('/api/v1/me') ? UNAUTHENTICATED() : undefined));
    renderAt('/settings/account');
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
  });

  it('shows a generic error when sign-in fails', async () => {
    const user = userEvent.setup();
    mockFetch((url, init) => {
      if (url.endsWith('/api/v1/me')) return UNAUTHENTICATED();
      if (url.endsWith('/api/v1/auth/login') && init?.method === 'POST') {
        return apiError(401, 'UNAUTHENTICATED', 'Email or password is incorrect.');
      }
      return undefined;
    });
    renderAt('/login');
    await user.type(await screen.findByLabelText(/^Email/), 'mira@kismet.local');
    await user.type(await screen.findByLabelText(/^Password/), 'wrong-password-123');
    await user.click(screen.getByRole('button', { name: 'Log in' }));
    expect(await screen.findByText('Email or password is incorrect.')).toBeInTheDocument();
  });

  it('offers a verification resend when the email is not verified', async () => {
    const user = userEvent.setup();
    mockFetch((url, init) => {
      if (url.endsWith('/api/v1/me')) return UNAUTHENTICATED();
      if (url.endsWith('/api/v1/auth/login') && init?.method === 'POST') {
        return apiError(403, 'EMAIL_NOT_VERIFIED', 'Verify your email address before signing in.');
      }
      return undefined;
    });
    renderAt('/login');
    await user.type(await screen.findByLabelText(/^Email/), 'new@example.test');
    await user.type(await screen.findByLabelText(/^Password/), 'correct-horse-battery-9');
    await user.click(screen.getByRole('button', { name: 'Log in' }));
    expect(
      await screen.findByRole('link', { name: 'Resend the verification link' }),
    ).toBeInTheDocument();
  });

  it('verifies an email token from the URL and confirms the result', async () => {
    const calls = mockFetch((url, init) => {
      if (url.endsWith('/api/v1/me')) return UNAUTHENTICATED();
      if (url.endsWith('/api/v1/auth/verify-email') && init?.method === 'POST') {
        return jsonResponse(200, { data: { verified: true, username: 'alice' } });
      }
      return undefined;
    });
    renderAt('/verify-email?token=abcdefghijklmnopqrstuvwxyz123456');
    expect(await screen.findByRole('heading', { name: 'Email verified' })).toBeInTheDocument();
    const verifyCall = calls.find((call) => call.url.endsWith('/api/v1/auth/verify-email'));
    expect(verifyCall?.body).toContain('abcdefghijklmnopqrstuvwxyz123456');
    expect(screen.getByRole('link', { name: /Continue to log in/ })).toBeInTheDocument();
  });

  it('blocks registration until consent and age checkboxes are ticked', async () => {
    const user = userEvent.setup();
    const calls = mockFetch((url) => (url.endsWith('/api/v1/me') ? UNAUTHENTICATED() : undefined));
    renderAt('/register');
    await user.type(await screen.findByLabelText(/^Email/), 'new@example.test');
    await user.type(screen.getByLabelText(/^Username/), 'newmember');
    await user.type(screen.getByLabelText(/^Display name/), 'New Member');
    await user.type(screen.getByLabelText(/^Date of birth/), '1990-05-05');
    await user.type(screen.getByLabelText(/^Password/), 'correct-horse-battery-9');
    await user.type(screen.getByLabelText(/^Confirm password/), 'correct-horse-battery-9');
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByText('You must accept the Terms of Service')).toBeInTheDocument();
    expect(calls.some((call) => call.url.endsWith('/api/v1/auth/register'))).toBe(false);
  });

  it('admits that no email was sent in local development mode on forgot-password', async () => {
    const user = userEvent.setup();
    mockFetch((url, init) => {
      if (url.endsWith('/api/v1/me')) return UNAUTHENTICATED();
      if (url.endsWith('/api/v1/auth/forgot-password') && init?.method === 'POST') {
        return jsonResponse(202, {
          data: {
            status: 'verification_sent',
            email: 'mira@kismet.local',
            devLink: 'http://localhost:3000/reset-password?token=dev-token',
          },
        });
      }
      return undefined;
    });
    renderAt('/forgot-password');
    await user.type(await screen.findByLabelText(/^Email/), 'mira@kismet.local');
    await user.click(screen.getByRole('button', { name: 'Send reset link' }));
    expect(
      await screen.findByText('Local development mode: no email was sent.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Open reset link/ })).toHaveAttribute(
      'href',
      'http://localhost:3000/reset-password?token=dev-token',
    );
  });
});

describe('public profile privacy rendering', () => {
  it('renders only the public fields returned by the API', async () => {
    mockFetch((url) => {
      if (url.endsWith('/api/v1/me')) return UNAUTHENTICATED();
      if (url.endsWith('/api/v1/profiles/mira')) {
        return jsonResponse(200, { data: MIRA_PUBLIC_PROFILE });
      }
      return undefined;
    });
    renderAt('/u/mira');
    expect(await screen.findByRole('heading', { name: 'Mira Lane' })).toBeInTheDocument();
    expect(screen.getByText('@mira')).toBeInTheDocument();
    expect(screen.getByText('Film club regular.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Letterboxd/ })).toHaveAttribute(
      'href',
      'https://example.test/mira',
    );
    expect(screen.queryByText(/kismet\.local/)).not.toBeInTheDocument();
  });

  it('shows a neutral empty state when the profile is hidden (404)', async () => {
    mockFetch((url) => {
      if (url.endsWith('/api/v1/me')) return UNAUTHENTICATED();
      if (url.includes('/api/v1/profiles/secret')) {
        return apiError(404, 'NOT_FOUND', 'Profile not found.');
      }
      return undefined;
    });
    renderAt('/u/secret');
    expect(await screen.findByText('This profile is not available')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Profile not found.')).not.toBeInTheDocument());
  });
});
