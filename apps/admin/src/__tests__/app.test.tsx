import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';

function renderApp() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('admin app scaffold', () => {
  it('renders the admin shell, planned modules and live API status', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          data: { status: 'ok', version: '0.1.0', environment: 'test', service: 'kismet-api' },
        }),
      }),
    );
    renderApp();
    expect(screen.getByText('Admin console')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Moderation and operations, kept apart from the member app.',
    );
    expect(screen.getByText('Reports & cases')).toBeInTheDocument();
    expect(screen.getByText('Nothing to moderate here yet')).toBeInTheDocument();
    expect(await screen.findByText('API ok · v0.1.0 · test')).toBeInTheDocument();
  });

  it('shows API unreachable when the health call fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    renderApp();
    expect(await screen.findByText('API unreachable', {}, { timeout: 3000 })).toBeInTheDocument();
  });
});
