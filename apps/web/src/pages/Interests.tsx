import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Compass, Search, Users } from 'lucide-react';
import type {
  InterestDetailResponse,
  InterestDiscoveryResponse,
  InterestSuggestionsResponse,
} from '@kismet/shared';
import {
  Avatar,
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Input,
  LoadingState,
  Panel,
} from '@kismet/ui';
import { apiRequest } from '../lib/api';

export function Interests() {
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string | null>(null);

  const listQuery = useQuery({
    queryKey: ['interest-discovery', search],
    queryFn: () =>
      apiRequest<InterestDiscoveryResponse>(
        `/api/v1/discovery/interests${search.trim() ? `?q=${encodeURIComponent(search.trim())}` : ''}`,
      ),
  });
  const suggestionsQuery = useQuery({
    queryKey: ['interest-suggestions'],
    queryFn: () => apiRequest<InterestSuggestionsResponse>('/api/v1/discovery/suggestions'),
  });
  const detailQuery = useQuery({
    queryKey: ['interest-detail', selected],
    queryFn: () =>
      apiRequest<InterestDetailResponse>(
        `/api/v1/discovery/interests/${encodeURIComponent(selected ?? '')}`,
      ),
    enabled: Boolean(selected),
  });

  const interests = listQuery.data?.interests ?? [];
  const suggestions = suggestionsQuery.data;

  return (
    <div className="animate-fade-up" data-testid="interests-page">
      <div>
        <p className="text-xs font-medium tracking-[0.12em] text-iris-300 uppercase">
          Shared interests
        </p>
        <h1 className="mt-2 text-3xl text-cream-50 sm:text-4xl">Browse by interest</h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-cream-400">
          Find people, rooms and circles that match what you care about. Suggestions use only the
          interests on your profile.
        </p>
      </div>

      <Panel className="mt-6 p-5">
        <h2 className="text-lg text-cream-50">Suggested for you</h2>
        {suggestionsQuery.isPending ? (
          <LoadingState label="Finding suggestions…" className="py-6" />
        ) : suggestionsQuery.isError ? (
          <ErrorState
            title="Could not load suggestions"
            onRetry={() => void suggestionsQuery.refetch()}
            className="py-6"
          />
        ) : !suggestions || (suggestions.people.length === 0 && suggestions.rooms.length === 0) ? (
          <p className="mt-2 text-sm text-cream-400">
            Add a few interests to{' '}
            <Link
              to="/settings/profile"
              className="text-ember-400 underline-offset-2 hover:underline"
            >
              your profile
            </Link>{' '}
            to see people and rooms with shared interests.
          </p>
        ) : (
          <div className="mt-4 grid gap-5 md:grid-cols-2">
            <div>
              <h3 className="text-sm font-medium text-cream-200">People</h3>
              {suggestions.people.length === 0 ? (
                <p className="mt-2 text-sm text-cream-400">No people suggestions right now.</p>
              ) : (
                <ul className="mt-2 space-y-2">
                  {suggestions.people.map((person) => (
                    <li key={person.id}>
                      <Link
                        to={`/u/${person.username}`}
                        className="flex items-start gap-3 rounded-lg border border-white/10 bg-ink-850 p-3 hover:border-white/20"
                        data-testid={`interest-person-${person.username}`}
                      >
                        <Avatar
                          name={person.displayName}
                          src={person.avatarUrl ?? undefined}
                          size="sm"
                        />
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-medium text-cream-100">
                            {person.displayName}
                          </span>
                          <span className="block text-xs text-cream-400">@{person.username}</span>
                          <span className="mt-1 block text-xs text-iris-300">
                            Shares: {person.sharedInterests.join(', ')}
                          </span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <h3 className="text-sm font-medium text-cream-200">Rooms</h3>
              {suggestions.rooms.length === 0 ? (
                <p className="mt-2 text-sm text-cream-400">No room suggestions right now.</p>
              ) : (
                <ul className="mt-2 space-y-2">
                  {suggestions.rooms.map((room) => (
                    <li key={room.id}>
                      <Link
                        to={`/rooms/${room.id}`}
                        className="block rounded-lg border border-white/10 bg-ink-850 p-3 hover:border-white/20"
                      >
                        <span className="block text-sm font-medium text-cream-100">
                          {room.name}
                        </span>
                        <span className="mt-0.5 block text-xs text-cream-400">
                          {room.memberCount} members · {room.interests.join(', ')}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </Panel>

      <div className="mt-8 grid gap-6 lg:grid-cols-[0.9fr_1.1fr]">
        <section aria-labelledby="interest-list">
          <div className="flex items-center justify-between gap-3">
            <h2 id="interest-list" className="text-xl text-cream-50">
              Interests
            </h2>
            <label className="w-44">
              <span className="sr-only">Search interests</span>
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search"
                leadingIcon={<Search className="size-4" aria-hidden="true" />}
                data-testid="interest-search"
              />
            </label>
          </div>
          <div className="mt-4">
            {listQuery.isPending ? (
              <LoadingState label="Loading interests…" />
            ) : listQuery.isError ? (
              <ErrorState
                title="Could not load interests"
                onRetry={() => void listQuery.refetch()}
              />
            ) : interests.length === 0 ? (
              <EmptyState
                icon={<Compass className="size-5" aria-hidden="true" />}
                title="No interests match that search"
                description="Try a shorter word, or browse the full list."
              />
            ) : (
              <ul className="grid gap-2 sm:grid-cols-2">
                {interests.map((interest) => (
                  <li key={interest.id}>
                    <button
                      type="button"
                      onClick={() => setSelected(interest.slug)}
                      aria-pressed={selected === interest.slug}
                      data-testid={`interest-${interest.slug}`}
                      className={
                        selected === interest.slug
                          ? 'w-full rounded-lg border border-ember-400/60 bg-ember-500/10 p-3 text-left'
                          : 'w-full rounded-lg border border-white/10 bg-ink-850 p-3 text-left hover:border-white/20'
                      }
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium text-cream-100">{interest.name}</span>
                        <Badge tone="neutral">{interest.category}</Badge>
                      </span>
                      <span className="mt-1 block text-xs text-cream-400">
                        {interest.memberCount} members · {interest.roomCount} rooms
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <section aria-labelledby="interest-detail">
          <h2 id="interest-detail" className="text-xl text-cream-50">
            {selected ? 'Interest details' : 'Pick an interest'}
          </h2>
          <div className="mt-4">
            {!selected ? (
              <EmptyState
                icon={<Compass className="size-5" aria-hidden="true" />}
                title="Choose an interest to explore"
                description="You will see people, public rooms and circles for that interest."
              />
            ) : detailQuery.isPending ? (
              <LoadingState label="Loading interest…" />
            ) : detailQuery.isError || !detailQuery.data ? (
              <ErrorState
                title="Could not load this interest"
                onRetry={() => void detailQuery.refetch()}
              />
            ) : (
              <div className="space-y-4" data-testid="interest-detail">
                <Panel className="p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-lg text-cream-50">{detailQuery.data.interest.name}</h3>
                    <div className="flex gap-2">
                      <Badge tone="ember">{detailQuery.data.interest.memberCount} members</Badge>
                      <Badge tone="tide">{detailQuery.data.interest.roomCount} rooms</Badge>
                    </div>
                  </div>
                  <p className="mt-1 text-sm text-cream-400">
                    {detailQuery.data.interest.description}
                  </p>
                </Panel>

                <Panel className="p-4">
                  <h3 className="flex items-center gap-2 text-sm font-medium text-cream-100">
                    <Users className="size-4 text-ember-400" aria-hidden="true" />
                    People
                  </h3>
                  {detailQuery.data.people.length === 0 ? (
                    <p className="mt-2 text-sm text-cream-400">
                      No members to show for this interest yet.
                    </p>
                  ) : (
                    <ul className="mt-2 space-y-2">
                      {detailQuery.data.people.map((person) => (
                        <li key={person.id}>
                          <Link
                            to={`/u/${person.username}`}
                            className="flex items-center gap-2 text-sm text-cream-100 hover:text-ember-300"
                          >
                            <Avatar
                              name={person.displayName}
                              src={person.avatarUrl ?? undefined}
                              size="sm"
                            />
                            <span>{person.displayName}</span>
                            {person.sharedInterests.length > 0 ? (
                              <Badge tone="iris">Shares {person.sharedInterests.length}</Badge>
                            ) : null}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </Panel>

                <Panel className="p-4">
                  <h3 className="text-sm font-medium text-cream-100">Public rooms</h3>
                  {detailQuery.data.rooms.length === 0 ? (
                    <p className="mt-2 text-sm text-cream-400">
                      No public rooms for this interest yet.
                    </p>
                  ) : (
                    <ul className="mt-2 space-y-2">
                      {detailQuery.data.rooms.map((room) => (
                        <li key={room.id}>
                          <Link
                            to={`/rooms/${room.id}`}
                            className="block rounded-md border border-white/10 bg-ink-850 p-3 text-sm hover:border-white/20"
                          >
                            <span className="font-medium text-cream-100">{room.name}</span>
                            <span className="mt-0.5 block text-xs text-cream-400">
                              {room.memberCount} members
                            </span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </Panel>

                <Panel className="p-4">
                  <h3 className="text-sm font-medium text-cream-100">Circles</h3>
                  {detailQuery.data.circles.length === 0 ? (
                    <p className="mt-2 text-sm text-cream-400">
                      No circles tagged with this interest yet.
                    </p>
                  ) : (
                    <ul className="mt-2 space-y-2">
                      {detailQuery.data.circles.map((circle) => (
                        <li key={circle.id}>
                          <Link
                            to={`/circles/${circle.id}`}
                            className="block rounded-md border border-white/10 bg-ink-850 p-3 text-sm hover:border-white/20"
                          >
                            <span className="font-medium text-cream-100">{circle.name}</span>
                            <span className="mt-0.5 block text-xs text-cream-400">
                              {circle.memberCount} / {circle.maxMembers} members
                            </span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </Panel>
              </div>
            )}
          </div>
        </section>
      </div>
      <div className="mt-6">
        <Link to="/discover">
          <Button variant="ghost" size="sm">
            Also browse all members in Discover
          </Button>
        </Link>
      </div>
    </div>
  );
}
