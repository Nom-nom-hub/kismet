import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Users, UsersRound } from 'lucide-react';
import type { CircleListResponse, MyCirclesResponse } from '@kismet/shared';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Field,
  Input,
  LoadingState,
  Panel,
  Textarea,
  useToast,
} from '@kismet/ui';
import { apiRequest, fieldErrors, isApiError } from '../lib/api';

const SELECT_CLASS =
  'h-11 w-full rounded-md border border-white/10 bg-ink-900/80 px-3 text-sm text-cream-50 focus:border-iris-400 focus:ring-2 focus:ring-iris-400/25 focus:outline-none';

const POLICY_LABEL: Record<string, string> = {
  open: 'Open to join',
  request: 'Request to join',
  invite: 'Invite only',
};

export function Circles() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [search, setSearch] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [joinPolicy, setJoinPolicy] = useState('request');
  const [maxMembers, setMaxMembers] = useState('12');
  const [discoverable, setDiscoverable] = useState(true);
  const [tags, setTags] = useState('');
  const [formError, setFormError] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const listQuery = useQuery({
    queryKey: ['circles', search],
    queryFn: () =>
      apiRequest<CircleListResponse>(
        `/api/v1/circles${search.trim() ? `?q=${encodeURIComponent(search.trim())}` : ''}`,
      ),
  });
  const mineQuery = useQuery({
    queryKey: ['my-circles'],
    queryFn: () => apiRequest<MyCirclesResponse>('/api/v1/circles/mine'),
  });

  const create = useMutation({
    mutationFn: () =>
      apiRequest<{ id: string }>('/api/v1/circles', {
        method: 'POST',
        body: {
          name: name.trim(),
          description: description.trim(),
          joinPolicy,
          maxMembers: Number(maxMembers) || 12,
          discoverable,
          tags: tags
            .split(',')
            .map((tag) => tag.trim().toLowerCase())
            .filter(Boolean),
        },
      }),
    onSuccess: (circle) => {
      setFormError('');
      setErrors({});
      toast({ title: 'Circle created', variant: 'success' });
      void queryClient.invalidateQueries({ queryKey: ['circles'] });
      void queryClient.invalidateQueries({ queryKey: ['my-circles'] });
      navigate(`/circles/${circle.id}`);
    },
    onError: (error) => {
      setErrors(fieldErrors(error));
      setFormError(isApiError(error) ? error.message : 'Could not create the circle.');
    },
  });

  const respondInvite = useMutation({
    mutationFn: (input: { id: string; accept: boolean }) =>
      apiRequest(`/api/v1/circle-invitations/${input.id}/${input.accept ? 'accept' : 'decline'}`, {
        method: 'POST',
      }),
    onSuccess: (_data, input) => {
      toast({
        title: input.accept ? 'Joined the circle' : 'Invitation declined',
        variant: 'success',
      });
      void queryClient.invalidateQueries({ queryKey: ['my-circles'] });
      void queryClient.invalidateQueries({ queryKey: ['circles'] });
    },
    onError: (error) =>
      toast({
        title: 'Could not answer the invitation',
        description: isApiError(error) ? error.message : 'Try again.',
        variant: 'danger',
      }),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setFormError('');
    if (name.trim().length < 2) {
      setFormError('Give the circle a name of at least 2 characters.');
      return;
    }
    create.mutate();
  };

  const invitations = mineQuery.data?.invitations ?? [];
  const circles = listQuery.data?.circles ?? [];

  return (
    <div className="animate-fade-up" data-testid="circles-page">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium tracking-[0.12em] text-iris-300 uppercase">
            Small groups
          </p>
          <h1 className="mt-2 text-3xl text-cream-50 sm:text-4xl">Circles</h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-cream-400">
            Circles are small member-created groups with a bounded size, clear join rules and a
            private discussion feed. Only members can read the feed.
          </p>
        </div>
        <Button
          onClick={() => setShowCreate((value) => !value)}
          leftIcon={<Plus className="size-4" aria-hidden="true" />}
          data-testid="circle-create-toggle"
        >
          {showCreate ? 'Close form' : 'Create a circle'}
        </Button>
      </div>

      {showCreate ? (
        <Panel className="mt-6 p-5 sm:p-6" data-testid="circle-create-form">
          <h2 className="text-lg text-cream-50">New circle</h2>
          <form onSubmit={submit} className="mt-4 grid gap-4 sm:grid-cols-2">
            <Field id="circle-name" label="Name" error={errors.name} required>
              <Input
                id="circle-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={60}
                placeholder="Sunday sketchers"
              />
            </Field>
            <Field id="circle-policy" label="Join rule">
              <select
                id="circle-policy"
                className={SELECT_CLASS}
                value={joinPolicy}
                onChange={(event) => setJoinPolicy(event.target.value)}
              >
                <option value="open">Open to join</option>
                <option value="request">Request to join</option>
                <option value="invite">Invite only</option>
              </select>
            </Field>
            <Field id="circle-max" label="Maximum members (3–25)" error={errors.maxMembers}>
              <Input
                id="circle-max"
                type="number"
                min={3}
                max={25}
                value={maxMembers}
                onChange={(event) => setMaxMembers(event.target.value)}
              />
            </Field>
            <Field id="circle-tags" label="Interest tags" hint="Comma separated, e.g. film, books">
              <Input
                id="circle-tags"
                value={tags}
                onChange={(event) => setTags(event.target.value)}
                placeholder="film, books"
              />
            </Field>
            <Field
              id="circle-description"
              label="Description"
              error={errors.description}
              className="sm:col-span-2"
            >
              <Textarea
                id="circle-description"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                maxLength={500}
                rows={3}
                placeholder="What is this circle for?"
              />
            </Field>
            <label className="flex items-center gap-2 text-sm text-cream-200 sm:col-span-2">
              <input
                type="checkbox"
                className="size-4 accent-ember-400"
                checked={discoverable}
                onChange={(event) => setDiscoverable(event.target.checked)}
              />
              Show this circle in browse and search (members can still keep the feed private)
            </label>
            {formError ? (
              <p role="alert" className="text-sm text-danger-300 sm:col-span-2">
                {formError}
              </p>
            ) : null}
            <div className="sm:col-span-2">
              <Button type="submit" loading={create.isPending} data-testid="circle-create-submit">
                Create circle
              </Button>
            </div>
          </form>
        </Panel>
      ) : null}

      {invitations.length > 0 ? (
        <section
          className="mt-8"
          aria-labelledby="circle-invitations"
          data-testid="circle-invitations"
        >
          <h2 id="circle-invitations" className="text-xl text-cream-50">
            Invitations to you
          </h2>
          <ul className="mt-4 grid gap-3 sm:grid-cols-2">
            {invitations.map((invite) => (
              <li key={invite.id}>
                <Panel className="flex h-full flex-col gap-3 p-4">
                  <div>
                    <p className="font-medium text-cream-50">{invite.circle.name}</p>
                    <p className="mt-1 text-sm text-cream-400">{invite.circle.description}</p>
                    <p className="mt-1 text-xs text-cream-500">
                      Invited by {invite.inviter?.displayName ?? 'a member'}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      loading={respondInvite.isPending}
                      onClick={() => respondInvite.mutate({ id: invite.id, accept: true })}
                    >
                      Accept
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      loading={respondInvite.isPending}
                      onClick={() => respondInvite.mutate({ id: invite.id, accept: false })}
                    >
                      Decline
                    </Button>
                  </div>
                </Panel>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="mt-8 grid gap-4 lg:grid-cols-[1.3fr_0.7fr]">
        <section aria-labelledby="circle-browse">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h2 id="circle-browse" className="text-xl text-cream-50">
              Browse circles
            </h2>
            <label className="w-full sm:w-64">
              <span className="sr-only">Search circles</span>
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search circles"
                data-testid="circle-search"
              />
            </label>
          </div>
          <div className="mt-4">
            {listQuery.isPending ? (
              <LoadingState label="Loading circles…" />
            ) : listQuery.isError ? (
              <ErrorState
                title="Could not load circles"
                description="Check your connection and try again."
                onRetry={() => void listQuery.refetch()}
              />
            ) : circles.length === 0 ? (
              <EmptyState
                icon={<UsersRound className="size-5" aria-hidden="true" />}
                title={search.trim() ? 'No circles match that search' : 'No circles yet'}
                description={
                  search.trim()
                    ? 'Try a different word, or create a circle for your interest.'
                    : 'Create the first small group for something you care about.'
                }
                action={
                  <Button size="sm" onClick={() => setShowCreate(true)}>
                    Create a circle
                  </Button>
                }
              />
            ) : (
              <ul className="grid gap-3 sm:grid-cols-2">
                {circles.map((circle) => (
                  <li key={circle.id}>
                    <Link
                      to={`/circles/${circle.id}`}
                      className="block h-full rounded-lg border border-white/10 bg-ink-850 p-4 transition-colors hover:border-iris-400/40 hover:bg-ink-800"
                      data-testid={`circle-card-${circle.name.toLowerCase().replace(/\s+/g, '-')}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="font-medium text-cream-50">{circle.name}</p>
                        <Badge tone={circle.joinPolicy === 'open' ? 'tide' : 'neutral'}>
                          {POLICY_LABEL[circle.joinPolicy]}
                        </Badge>
                      </div>
                      <p className="mt-1 line-clamp-2 text-sm text-cream-400">
                        {circle.description}
                      </p>
                      <p className="mt-3 flex items-center gap-1.5 text-xs text-cream-500">
                        <Users className="size-3.5" aria-hidden="true" />
                        {circle.memberCount} / {circle.maxMembers} members
                        {circle.isMember ? ' · You are a member' : ''}
                      </p>
                      {circle.tags.length > 0 ? (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {circle.tags.map((tag) => (
                            <Badge key={tag} tone="iris">
                              {tag}
                            </Badge>
                          ))}
                        </div>
                      ) : null}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <section aria-labelledby="my-circles">
          <h2 id="my-circles" className="text-xl text-cream-50">
            Your circles
          </h2>
          <div className="mt-4">
            {mineQuery.isPending ? (
              <LoadingState label="Loading your circles…" />
            ) : mineQuery.isError ? (
              <ErrorState
                title="Could not load your circles"
                onRetry={() => void mineQuery.refetch()}
              />
            ) : (mineQuery.data?.circles ?? []).length === 0 ? (
              <p className="text-sm text-cream-400">You have not joined a circle yet.</p>
            ) : (
              <ul className="space-y-2">
                {mineQuery.data?.circles.map((circle) => (
                  <li key={circle.id}>
                    <Link
                      to={`/circles/${circle.id}`}
                      className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-ink-850 px-4 py-3 text-sm hover:border-white/20"
                    >
                      <span className="min-w-0 truncate text-cream-100">{circle.name}</span>
                      <Badge tone={circle.myRole === 'owner' ? 'ember' : 'neutral'}>
                        {circle.myRole ?? 'member'}
                      </Badge>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
