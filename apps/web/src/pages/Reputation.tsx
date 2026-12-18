import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Award, HeartHandshake, ShieldCheck, Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { RateableMatchesResponse, ReputationSummary } from '@kismet/shared';
import {
  Avatar,
  Badge,
  Button,
  EmptyState,
  ErrorState,
  LoadingState,
  Panel,
  useToast,
} from '@kismet/ui';
import { apiRequest, isApiError } from '../lib/api';

export function Reputation() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const summaryQuery = useQuery({
    queryKey: ['reputation'],
    queryFn: () => apiRequest<ReputationSummary>('/api/v1/me/reputation'),
  });
  const matchesQuery = useQuery({
    queryKey: ['reputation-matches'],
    queryFn: () => apiRequest<RateableMatchesResponse>('/api/v1/reputation/matches'),
  });
  const feedback = useMutation({
    mutationFn: (matchId: string) =>
      apiRequest('/api/v1/reputation/feedback', {
        method: 'POST',
        body: { matchId, helpful: true },
      }),
    onSuccess: () => {
      toast({ title: 'Thanks — positive feedback recorded', variant: 'success' });
      void queryClient.invalidateQueries({ queryKey: ['reputation-matches'] });
      void queryClient.invalidateQueries({ queryKey: ['reputation'] });
    },
    onError: (error) =>
      toast({
        title: 'Feedback not recorded',
        description: isApiError(error) ? error.message : 'Try again.',
        variant: 'danger',
      }),
  });

  if (summaryQuery.isPending) return <LoadingState label="Loading your reputation…" />;
  if (summaryQuery.isError || !summaryQuery.data) {
    return (
      <ErrorState
        title="Could not load your reputation"
        description="Check your connection and try again."
        onRetry={() => void summaryQuery.refetch()}
      />
    );
  }
  const summary = summaryQuery.data;
  const matches = matchesQuery.data?.matches ?? [];

  return (
    <div className="animate-fade-up" data-testid="reputation-page">
      <div>
        <p className="text-xs font-medium tracking-[0.12em] text-tide-300 uppercase">
          Positive participation
        </p>
        <h1 className="mt-2 text-3xl text-cream-50 sm:text-4xl">Reputation</h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-cream-400">{summary.note}</p>
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-[0.8fr_1.2fr]">
        <Panel className="p-5 sm:p-6" data-testid="reputation-total">
          <p className="text-sm text-cream-400">Participation points</p>
          <p className="mt-1 text-4xl text-cream-50">{summary.totalPoints}</p>
          <p className="mt-2 text-xs text-cream-500">
            Shown only to you. There is no leaderboard and no public score.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {summary.badges.length === 0 ? (
              <span className="text-xs text-cream-500">No badges earned yet.</span>
            ) : (
              summary.badges.map((badge) => (
                <Badge
                  key={badge.key}
                  tone="tide"
                  icon={<Award className="size-3" aria-hidden="true" />}
                >
                  {badge.label}
                </Badge>
              ))
            )}
          </div>
        </Panel>

        <Panel className="p-5 sm:p-6" data-testid="reputation-breakdown">
          <h2 className="text-lg text-cream-50">What earned your points</h2>
          <ul className="mt-3 space-y-3">
            {summary.breakdown.map((item) => (
              <li
                key={item.kind}
                className="flex flex-wrap items-start justify-between gap-2 rounded-md border border-white/10 bg-ink-850 p-3"
                data-testid={`reputation-row-${item.kind}`}
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-cream-100">{item.label}</p>
                  <p className="mt-0.5 text-xs text-cream-400">{item.description}</p>
                </div>
                <div className="text-right text-xs text-cream-300">
                  <p>
                    {item.count} × {item.points} pts
                  </p>
                  <p className="font-medium text-cream-100">{item.earned} pts</p>
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      <Panel className="mt-6 p-5 sm:p-6" data-testid="reputation-rules">
        <h2 className="flex items-center gap-2 text-lg text-cream-50">
          <ShieldCheck className="size-4 text-tide-300" aria-hidden="true" />
          The exact rules
        </h2>
        <p className="mt-1 text-sm text-cream-400">
          Nothing here subtracts points. We do not count followers, likes, time online or how many
          people you meet. Reports are optional and never rewarded just for sending them — only when
          moderators take action.
        </p>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-cream-300">
          {summary.rules.map((rule) => (
            <li key={rule.kind}>
              <span className="font-medium text-cream-100">{rule.label}:</span> {rule.description}{' '}
              (+
              {rule.points} points)
            </li>
          ))}
        </ul>
        <div className="mt-4">
          <h3 className="text-sm font-medium text-cream-100">
            Badges (positive participation only)
          </h3>
          <ul className="mt-2 flex flex-wrap gap-2">
            {summary.badges.length === 0 ? (
              <li className="text-xs text-cream-500">
                Earn your first badge with a good conversation.
              </li>
            ) : (
              summary.badges.map((badge) => (
                <li
                  key={badge.key}
                  className="rounded-md border border-white/10 bg-ink-850 px-3 py-2"
                >
                  <p className="flex items-center gap-1.5 text-xs font-medium text-cream-100">
                    <Sparkles className="size-3 text-ember-400" aria-hidden="true" />
                    {badge.label}
                  </p>
                  <p className="mt-0.5 text-xs text-cream-400">{badge.description}</p>
                </li>
              ))
            )}
          </ul>
        </div>
      </Panel>

      <section
        className="mt-8"
        aria-labelledby="rate-conversations"
        data-testid="rate-conversations"
      >
        <h2 id="rate-conversations" className="text-xl text-cream-50">
          Rate a recent conversation
        </h2>
        <p className="mt-1 text-sm text-cream-400">
          Only positive feedback exists. Marking a conversation as helpful gives the other person
          points. Skipping it does nothing.
        </p>
        <div className="mt-4">
          {matchesQuery.isPending ? (
            <LoadingState label="Loading conversations…" />
          ) : matchesQuery.isError ? (
            <ErrorState
              title="Could not load conversations"
              onRetry={() => void matchesQuery.refetch()}
            />
          ) : matches.length === 0 ? (
            <EmptyState
              icon={<HeartHandshake className="size-5" aria-hidden="true" />}
              title="No completed conversations yet"
              description="After a 1:1 matchmaking call, you can come back and thank the person you met."
              action={
                <Link to="/match">
                  <Button size="sm">Start matching</Button>
                </Link>
              }
            />
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2">
              {matches.map((match) => (
                <li key={match.matchId}>
                  <Panel className="flex h-full flex-col justify-between gap-3 p-4">
                    <div className="flex items-center gap-3">
                      <Avatar name={match.peer.displayName} size="sm" />
                      <div className="min-w-0">
                        <Link
                          to={`/u/${match.peer.username}`}
                          className="block truncate text-sm font-medium text-cream-100 hover:text-ember-300"
                        >
                          {match.peer.displayName}
                        </Link>
                        <p className="text-xs text-cream-400">
                          {new Date(match.endedAt).toLocaleDateString()} · {match.durationSeconds}s
                        </p>
                      </div>
                    </div>
                    {match.rated ? (
                      <Badge tone="tide">
                        {match.helpful ? 'Marked as helpful' : 'Feedback recorded'}
                      </Badge>
                    ) : (
                      <Button
                        size="sm"
                        loading={feedback.isPending}
                        onClick={() => feedback.mutate(match.matchId)}
                        data-testid={`rate-match-${match.peer.username}`}
                      >
                        This conversation helped me
                      </Button>
                    )}
                  </Panel>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
