import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PromptDeck } from '../components/PromptDeck';

function renderDeck() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <PromptDeck deckSlug="call-icebreakers" />
    </QueryClientProvider>,
  );
}

function jsonResponse(body: unknown) {
  return { ok: true, status: 200, text: async () => JSON.stringify(body) };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('PromptDeck', () => {
  it('loads real prompts on demand and cycles through them', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn(async (_input: RequestInfo | URL) =>
      jsonResponse({
        data: {
          decks: [
            {
              id: 'deck-1',
              slug: 'call-icebreakers',
              title: 'Call icebreakers',
              description: 'Openers',
              prompts: [
                { id: 'p1', text: 'First prompt for the call', depth: 'light', position: 1 },
                { id: 'p2', text: 'Second prompt for the call', depth: 'medium', position: 2 },
              ],
            },
          ],
        },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    renderDeck();

    expect(screen.getByText('Show prompts')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();

    await user.click(screen.getByTestId('prompt-deck-toggle'));
    expect(await screen.findByTestId('prompt-text')).toHaveTextContent('First prompt for the call');
    expect(fetchMock.mock.calls[0]?.[0]).toContain('/api/v1/prompts/decks?deck=call-icebreakers');

    await user.click(screen.getByTestId('prompt-next'));
    expect(screen.getByTestId('prompt-text')).toHaveTextContent('Second prompt for the call');
  });

  it('shows an error state when the deck cannot be loaded', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        status: 500,
        text: async () =>
          JSON.stringify({ error: { code: 'INTERNAL_ERROR', message: 'Deck unavailable' } }),
      })),
    );
    renderDeck();
    await user.click(screen.getByTestId('prompt-deck-toggle'));
    expect(await screen.findByText('Could not load prompts')).toBeInTheDocument();
  });
});
