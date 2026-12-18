import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { MessagesSquare, RefreshCw, Sparkles } from 'lucide-react';
import type { PromptDecksResponse } from '@kismet/shared';
import { Badge, Button, ErrorState, LoadingState, Panel } from '@kismet/ui';
import { apiRequest } from '../lib/api';

export interface PromptDeckProps {
  deckSlug: string;
  title?: string;
  compact?: boolean;
}

/** Conversation prompt deck for calls and rooms. Loads real prompts when opened. */
export function PromptDeck({
  deckSlug,
  title = 'Icebreaker prompts',
  compact = false,
}: PromptDeckProps) {
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const query = useQuery({
    queryKey: ['prompt-deck', deckSlug],
    queryFn: () =>
      apiRequest<PromptDecksResponse>(`/api/v1/prompts/decks?deck=${encodeURIComponent(deckSlug)}`),
    enabled: open,
  });
  const prompts = query.data?.decks[0]?.prompts ?? [];
  const prompt = prompts.length > 0 ? prompts[index % prompts.length] : null;

  return (
    <Panel tone="outline" className={compact ? 'p-3' : 'p-5'} data-testid="prompt-deck">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-medium text-cream-100">
          <MessagesSquare className="size-4 text-iris-300" aria-hidden="true" />
          {title}
        </div>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => setOpen((value) => !value)}
          data-testid="prompt-deck-toggle"
          leftIcon={<Sparkles className="size-3.5" aria-hidden="true" />}
        >
          {open ? 'Hide prompts' : 'Show prompts'}
        </Button>
      </div>
      {open ? (
        <div className="mt-3">
          {query.isPending ? (
            <LoadingState label="Loading prompts…" className="py-4" />
          ) : query.isError ? (
            <ErrorState
              title="Could not load prompts"
              description="Check your connection and try again."
              onRetry={() => void query.refetch()}
              className="py-4"
            />
          ) : !prompt ? (
            <p className="text-sm text-cream-400">No prompts are available for this deck yet.</p>
          ) : (
            <div>
              <div className="flex items-center gap-2">
                <Badge tone="iris">{prompt.depth}</Badge>
                <span className="text-xs text-cream-500">
                  {((index % prompts.length) + 1).toString()} of {prompts.length}
                </span>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-cream-100" data-testid="prompt-text">
                {prompt.text}
              </p>
              {prompts.length > 1 ? (
                <Button
                  className="mt-3"
                  size="sm"
                  variant="ghost"
                  onClick={() => setIndex((value) => (value + 1) % prompts.length)}
                  leftIcon={<RefreshCw className="size-3.5" aria-hidden="true" />}
                  data-testid="prompt-next"
                >
                  Another prompt
                </Button>
              ) : null}
            </div>
          )}
        </div>
      ) : null}
    </Panel>
  );
}
