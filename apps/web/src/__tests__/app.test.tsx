import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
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

function mockHealthResponse(body: unknown, ok = true) {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      ok,
      status: ok ? 200 : 503,
      json: async () => body,
    }),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('member web app routes', () => {
  it('renders the landing page with the brand promise and real health check', async () => {
    mockHealthResponse({
      data: {
        status: 'ok',
        service: 'kismet-api',
        version: '0.1.0',
        environment: 'test',
        timestamp: '2026-01-01T00:00:00Z',
        uptimeSeconds: 5,
      },
    });
    renderAt('/');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Meet someone new.');
    expect(screen.getByText('Stay for the people.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /explore the design system/i })).toBeInTheDocument();
    expect(await screen.findAllByTestId('api-status')).not.toHaveLength(0);
    expect(screen.getAllByTestId('api-status')[0]).toHaveTextContent('API ok · v0.1.0 · test');
    expect(vi.mocked(fetch)).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/v1\/health$/),
      expect.anything(),
    );
  });

  it('reports the API as unreachable when the request fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('connect ECONNREFUSED')));
    renderAt('/');
    expect(await screen.findAllByText(/API unreachable/, {}, { timeout: 3000 })).not.toHaveLength(
      0,
    );
  });

  it('renders the style guide with live components', () => {
    mockHealthResponse({
      data: {
        status: 'ok',
        version: '0.1.0',
        environment: 'test',
        service: 'kismet-api',
        timestamp: '',
        uptimeSeconds: 1,
      },
    });
    renderAt('/styleguide');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('The Kismet design system');
    expect(screen.getByText('The Crossing')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open dialog' })).toBeInTheDocument();
    expect(screen.getByText('Idle')).toBeInTheDocument();
  });

  it('renders a not-found page for unknown routes', () => {
    renderAt('/does-not-exist');
    expect(screen.getByText('This page is not here')).toBeInTheDocument();
  });
});
