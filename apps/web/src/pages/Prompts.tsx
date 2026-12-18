import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Sparkles } from 'lucide-react';
import type {
  ConversationPreferencesDto,
  DailyPromptResponse,
  DiscoveryMetaResponse,
  PromptDecksResponse,
} from '@kismet/shared';
import { Badge, Button, ErrorState, LoadingState, Panel, useToast } from '@kismet/ui';
import { apiRequest, isApiError } from '../lib/api';

const SELECT_CLASS =
  'h-11 w-full rounded-md border border-white/10 bg-ink-900/80 px-3 text-sm text-cream-50 focus:border-iris-400 focus:ring-2 focus:ring-iris-400/25 focus:outline-none';

function ConversationForm({
  initial,
  allInterests,
  topicsLoading,
}: {
  initial: ConversationPreferencesDto;
  allInterests: Array<{ id: string; slug: string; name: string }>;
  topicsLoading: boolean;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [enabled, setEnabled] = useState(initial.enabled);
  const [depth, setDepth] = useState(initial.depth);
  const [topics, setTopics] = useState<string[]>(initial.topics);
  const save = useMutation({
    mutationFn: () =>
      apiRequest<ConversationPreferencesDto>('/api/v1/me/conversation-preferences', {
        method: 'PUT',
        body: { enabled, depth, topics },
      }),
    onSuccess: (data) => {
      queryClient.setQueryData(['conversation-preferences'], data);
      void queryClient.invalidateQueries({ queryKey: ['prompt-decks'] });
      toast({
        title: 'Conversation preferences saved',
        description: data.enabled
          ? `Decks are filtered to ${data.depth} prompts and lighter.`
          : 'Preferences are off, so every prompt depth is shown.',
        variant: 'success',
      });
    },
    onError: (error) =>
      toast({
        title: 'Preferences not saved',
        description: isApiError(error) ? error.message : 'Try again.',
        variant: 'danger',
      }),
  });
  const toggleTopic = (slug: string) => {
    setTopics((current) =>
      current.includes(slug)
        ? current.filter((item) => item !== slug)
        : [...current, slug].slice(0, 8),
    );
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate();
  };
  return (
    <form onSubmit={submit} className="space-y-4">
      <label className="flex items-start gap-3 rounded-lg border border-white/10 bg-ink-850 p-3">
        <input
          type="checkbox"
          className="mt-0.5 size-4 accent-ember-400"
          checked={enabled}
          onChange={(event) => setEnabled(event.target.checked)}
          data-testid="conversation-enabled"
        />
        <span>
          <span className="block text-sm font-medium text-cream-100">
            Use my conversation preferences
          </span>
          <span className="mt-0.5 block text-xs text-cream-400">
            Optional. When off, every prompt depth is shown.
          </span>
        </span>
      </label>

      <label className="block text-sm text-cream-200">
        Level of depth
        <select
          className={`${SELECT_CLASS} mt-1`}
          value={depth}
          onChange={(event) => setDepth(event.target.value as ConversationPreferencesDto['depth'])}
          data-testid="conversation-depth"
          disabled={!enabled}
        >
          <option value="light">Light — easy openers</option>
          <option value="medium">Medium — light and medium</option>
          <option value="deep">Deep — all depths</option>
        </select>
      </label>

      <fieldset>
        <legend className="text-sm text-cream-200">Topics you enjoy talking about (up to 8)</legend>
        {topicsLoading ? (
          <p className="mt-2 text-xs text-cream-500">Loading topics…</p>
        ) : allInterests.length === 0 ? (
          <p className="mt-2 text-xs text-cream-500">No topics available.</p>
        ) : (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {allInterests.map((interest) => {
              const active = topics.includes(interest.slug);
              return (
                <button
                  key={interest.id}
                  type="button"
                  aria-pressed={active}
                  disabled={!enabled}
                  onClick={() => toggleTopic(interest.slug)}
                  className={
                    active
                      ? 'rounded-full border border-ember-400/60 bg-ember-500/15 px-3 py-1 text-xs font-medium text-ember-200'
                      : 'rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-cream-300 hover:border-white/20 disabled:opacity-50'
                  }
                >
                  {interest.name}
                </button>
              );
            })}
          </div>
        )}
      </fieldset>

      <Button type="submit" loading={save.isPending} data-testid="conversation-save">
        Save preferences
      </Button>
    </form>
  );
}

export function Prompts() {
  const dailyQuery = useQuery({
    queryKey: ['prompt-daily'],
    queryFn: () => apiRequest<DailyPromptResponse>('/api/v1/prompts/daily'),
  });
  const decksQuery = useQuery({
    queryKey: ['prompt-decks'],
    queryFn: () => apiRequest<PromptDecksResponse>('/api/v1/prompts/decks'),
  });
  const prefsQuery = useQuery({
    queryKey: ['conversation-preferences'],
    queryFn: () => apiRequest<ConversationPreferencesDto>('/api/v1/me/conversation-preferences'),
  });
  const metaQuery = useQuery({
    queryKey: ['discover-meta'],
    queryFn: () => apiRequest<DiscoveryMetaResponse>('/api/v1/discover/meta'),
  });

  const allInterests = (metaQuery.data?.categories ?? []).flatMap((group) => group.interests);
  const decks = decksQuery.data?.decks ?? [];

  return (
    <div className="animate-fade-up" data-testid="prompts-page">
      <div>
        <p className="text-xs font-medium tracking-[0.12em] text-ember-400 uppercase">
          Conversation challenges
        </p>
        <h1 className="mt-2 text-3xl text-cream-50 sm:text-4xl">Icebreakers</h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-cream-400">
          Prompt decks for 1:1 calls and rooms, plus one daily discovery question on your home page.
          Conversation preferences are optional and only change which prompts you see.
        </p>
      </div>

      <Panel className="mt-6 p-5 sm:p-6" data-testid="daily-prompt-card">
        <p className="flex items-center gap-1.5 text-xs font-medium tracking-[0.12em] text-ember-400 uppercase">
          <Sparkles className="size-3.5" aria-hidden="true" />
          Today&apos;s discovery prompt
        </p>
        {dailyQuery.isPending ? (
          <LoadingState label="Loading today's prompt…" className="py-4" />
        ) : dailyQuery.isError ? (
          <ErrorState
            title="Could not load today's prompt"
            onRetry={() => void dailyQuery.refetch()}
            className="py-4"
          />
        ) : dailyQuery.data ? (
          <>
            <p className="mt-2 text-xl text-cream-50">{dailyQuery.data.prompt.text}</p>
            <p className="mt-2 text-xs text-cream-500">
              {dailyQuery.data.date} · {dailyQuery.data.deckTitle}
            </p>
          </>
        ) : null}
      </Panel>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1.1fr_0.9fr]">
        <section aria-labelledby="prompt-decks">
          <h2 id="prompt-decks" className="text-xl text-cream-50">
            Prompt decks
          </h2>
          <div className="mt-4 space-y-4">
            {decksQuery.isPending ? (
              <LoadingState label="Loading decks…" />
            ) : decksQuery.isError ? (
              <ErrorState
                title="Could not load prompt decks"
                onRetry={() => void decksQuery.refetch()}
              />
            ) : decks.length === 0 ? (
              <p className="text-sm text-cream-400">No prompt decks are available yet.</p>
            ) : (
              decks.map((deck) => (
                <Panel key={deck.id} className="p-5" data-testid={`prompt-deck-${deck.slug}`}>
                  <h3 className="text-lg text-cream-50">{deck.title}</h3>
                  <p className="mt-0.5 text-sm text-cream-400">{deck.description}</p>
                  {deck.prompts.length === 0 ? (
                    <p className="mt-3 text-sm text-cream-400">
                      No prompts match your saved depth preference. Raise the depth to see more.
                    </p>
                  ) : (
                    <ul className="mt-3 space-y-2">
                      {deck.prompts.map((prompt) => (
                        <li
                          key={prompt.id}
                          className="flex items-start justify-between gap-3 rounded-md border border-white/10 bg-ink-850 p-3"
                        >
                          <span className="text-sm text-cream-200">{prompt.text}</span>
                          <Badge tone="iris">{prompt.depth}</Badge>
                        </li>
                      ))}
                    </ul>
                  )}
                </Panel>
              ))
            )}
          </div>
        </section>

        <section aria-labelledby="conversation-preferences">
          <h2 id="conversation-preferences" className="text-xl text-cream-50">
            Conversation preferences
          </h2>
          <Panel className="mt-4 p-5" data-testid="conversation-preferences">
            {prefsQuery.isPending ? (
              <LoadingState label="Loading preferences…" />
            ) : prefsQuery.isError ? (
              <ErrorState
                title="Could not load preferences"
                onRetry={() => void prefsQuery.refetch()}
              />
            ) : (
              <ConversationForm
                initial={prefsQuery.data}
                allInterests={allInterests}
                topicsLoading={metaQuery.isPending}
              />
            )}
          </Panel>
        </section>
      </div>
    </div>
  );
}
