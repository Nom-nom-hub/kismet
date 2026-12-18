import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  CalendarDays,
  ExternalLink,
  MapPin,
  Pencil,
  ShieldQuestion,
  Video,
} from 'lucide-react';
import type { PublicProfile as PublicProfileData } from '@kismet/shared';
import {
  Avatar,
  Badge,
  Button,
  EmptyState,
  ErrorState,
  LoadingState,
  Panel,
  PresenceDot,
} from '@kismet/ui';
import { apiRequest, assetUrl, isApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useCall } from '../lib/call';
import { PublicLayout } from '../components/PublicLayout';

const LANGUAGE_NAMES: Record<string, string> = {
  en: 'English',
  pt: 'Portuguese',
  es: 'Spanish',
  fr: 'French',
  de: 'German',
  ja: 'Japanese',
  ko: 'Korean',
  zh: 'Chinese',
  it: 'Italian',
  nl: 'Dutch',
};

function languageName(code: string): string {
  return LANGUAGE_NAMES[code] ?? code.toUpperCase();
}

function memberSince(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(date);
}

/** Public profile page. The API decides what a viewer may see; this page renders only that. */
export function PublicProfile() {
  const { username } = useParams<{ username: string }>();
  const { me } = useAuth();
  const query = useQuery({
    queryKey: ['profile', username],
    queryFn: () =>
      apiRequest<PublicProfileData>(`/api/v1/profiles/${encodeURIComponent(username ?? '')}`),
    enabled: Boolean(username),
    retry: false,
  });

  const isNotFound = isApiError(query.error) && query.error.status === 404;

  return (
    <PublicLayout>
      <Link
        to="/"
        className="inline-flex items-center gap-1.5 text-sm text-cream-400 transition-colors hover:text-cream-100"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        Back to Kismet
      </Link>

      <div className="mt-6">
        {query.isPending ? (
          <LoadingState label="Loading profile…" />
        ) : isNotFound ? (
          <EmptyState
            icon={<ShieldQuestion className="size-5" aria-hidden="true" />}
            title="This profile is not available"
            description="The member may have limited who can see their profile, or the link is out of date."
            action={
              <Link to="/">
                <Button variant="secondary">Back to home</Button>
              </Link>
            }
          />
        ) : query.isError ? (
          <ErrorState
            title="We could not load this profile"
            description="Check your connection and try again."
            onRetry={() => void query.refetch()}
          />
        ) : (
          <ProfileView
            profile={query.data}
            isOwnProfile={me?.user.username === query.data.username}
            canCall={Boolean(me) && me?.user.username !== query.data.username}
          />
        )}
      </div>
    </PublicLayout>
  );
}

function ProfileView({
  profile,
  isOwnProfile,
  canCall,
}: {
  profile: PublicProfileData;
  isOwnProfile: boolean;
  canCall: boolean;
}) {
  const location = [profile.city, profile.countryCode].filter(Boolean).join(', ');
  const joined = memberSince(profile.memberSince);
  const { startCall, state } = useCall();
  const callBusy =
    state.phase !== 'idle' &&
    state.phase !== 'ended' &&
    state.phase !== 'failed' &&
    state.phase !== 'media-denied';

  return (
    <article className="animate-fade-up">
      <Panel className="overflow-hidden">
        <div className="bg-aurora h-24 sm:h-32" aria-hidden="true" />
        <div className="px-5 pb-6 sm:px-8 sm:pb-8">
          <div className="-mt-12 flex flex-col gap-4 sm:-mt-14 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex items-end gap-4">
              <span className="rounded-full ring-4 ring-ink-850">
                <Avatar name={profile.displayName} src={assetUrl(profile.avatarUrl)} size="xl" />
              </span>
              <div className="pb-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-2xl text-cream-50 sm:text-3xl">{profile.displayName}</h1>
                  {profile.onlineStatus ? (
                    <Badge tone={profile.onlineStatus === 'online' ? 'tide' : 'neutral'}>
                      <PresenceDot status={profile.onlineStatus} />
                      {profile.onlineStatus === 'online' ? 'Online' : 'Offline'}
                    </Badge>
                  ) : null}
                </div>
                <p className="mt-0.5 text-sm text-cream-400">@{profile.username}</p>
              </div>
            </div>
            {isOwnProfile ? (
              <Link to="/settings/profile" className="sm:pb-1">
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<Pencil className="size-3.5" aria-hidden="true" />}
                >
                  Edit profile
                </Button>
              </Link>
            ) : canCall ? (
              <div className="sm:pb-1">
                <Button
                  size="sm"
                  disabled={callBusy}
                  onClick={() =>
                    void startCall({
                      username: profile.username,
                      displayName: profile.displayName,
                      avatarUrl: profile.avatarUrl,
                    })
                  }
                  leftIcon={<Video className="size-3.5" aria-hidden="true" />}
                >
                  Start video call
                </Button>
              </div>
            ) : null}
          </div>

          {profile.bio ? (
            <p className="mt-5 max-w-2xl text-base leading-relaxed whitespace-pre-line text-cream-200">
              {profile.bio}
            </p>
          ) : (
            <p className="mt-5 text-sm text-cream-500 italic">No bio yet.</p>
          )}

          <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-cream-400">
            {location ? (
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="size-4" aria-hidden="true" />
                {location}
              </span>
            ) : null}
            {joined ? (
              <span className="inline-flex items-center gap-1.5">
                <CalendarDays className="size-4" aria-hidden="true" />
                Member since {joined}
              </span>
            ) : null}
          </div>
        </div>
      </Panel>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1.4fr_0.6fr]">
        <div className="space-y-6">
          <Panel className="p-5 sm:p-6">
            <h2 className="text-lg text-cream-50">Interests</h2>
            {profile.interests.length > 0 ? (
              <ul className="mt-4 flex flex-wrap gap-2">
                {profile.interests.map((interest) => (
                  <li key={interest.id}>
                    <Badge tone="ember">{interest.name}</Badge>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-cream-500">No interests listed yet.</p>
            )}
          </Panel>

          <Panel className="p-5 sm:p-6">
            <h2 className="text-lg text-cream-50">Languages</h2>
            {profile.languages.length > 0 ? (
              <ul className="mt-4 flex flex-wrap gap-2">
                {profile.languages.map((code) => (
                  <li
                    key={code}
                    className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-cream-200"
                  >
                    {languageName(code)}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-cream-500">No languages listed yet.</p>
            )}
          </Panel>
        </div>

        <div className="space-y-6">
          <Panel tone="outline" className="p-5 sm:p-6">
            <h2 className="text-lg text-cream-50">Links</h2>
            {profile.socialLinks.length > 0 ? (
              <ul className="mt-4 space-y-2.5">
                {profile.socialLinks.map((link) => (
                  <li key={`${link.label}-${link.url}`}>
                    <a
                      href={link.url}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="inline-flex items-center gap-2 text-sm text-ember-400 underline-offset-2 hover:text-ember-300 hover:underline"
                    >
                      <ExternalLink className="size-3.5 shrink-0" aria-hidden="true" />
                      <span className="break-all">{link.label}</span>
                    </a>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-cream-500">No links shared.</p>
            )}
          </Panel>

          <Panel tone="outline" className="p-5 sm:p-6">
            <h2 className="text-lg text-cream-50">Privacy</h2>
            <p className="mt-3 text-sm leading-relaxed text-cream-400">
              This profile is visible to{' '}
              <span className="text-cream-200">
                {profile.visibility === 'public'
                  ? 'anyone with the link'
                  : profile.visibility === 'members'
                    ? 'signed-in members'
                    : profile.visibility === 'friends'
                      ? 'accepted friends'
                      : 'you only'}
                .
              </span>{' '}
              Kismet never shows your email address on your profile.
            </p>
            {isOwnProfile ? (
              <Link
                to="/settings/privacy"
                className="mt-3 inline-flex text-sm text-ember-400 underline-offset-2 hover:underline"
              >
                Change privacy settings
              </Link>
            ) : null}
          </Panel>
        </div>
      </div>
    </article>
  );
}
