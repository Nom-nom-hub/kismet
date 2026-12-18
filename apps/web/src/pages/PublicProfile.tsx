import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  CalendarDays,
  ExternalLink,
  Flag,
  MapPin,
  MessageSquare,
  Pencil,
  ShieldBan,
  ShieldQuestion,
  UserCheck,
  UserPlus,
  Video,
} from 'lucide-react';
import type {
  ConversationSummary,
  FriendStatus,
  PersonSummary,
  PublicProfile as PublicProfileData,
} from '@kismet/shared';
import {
  Avatar,
  Badge,
  Button,
  EmptyState,
  ErrorState,
  LoadingState,
  Panel,
  PresenceDot,
  useToast,
} from '@kismet/ui';
import { apiRequest, assetUrl, isApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useCall } from '../lib/call';
import { PublicLayout } from '../components/PublicLayout';
import { SafetyReportDialog } from '../components/SafetyReportDialog';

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
  const isOwn = Boolean(me && query.data && me.user.username === query.data.username);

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
            isOwnProfile={Boolean(isOwn)}
            canCall={Boolean(me) && !isOwn}
            signedIn={Boolean(me)}
          />
        )}
      </div>
    </PublicLayout>
  );
}

interface ProfileRelationship {
  status: FriendStatus;
  blocked: boolean;
  isFriend: boolean;
  pendingRequestId: string | null;
}

function ProfileView({
  profile,
  isOwnProfile,
  canCall,
  signedIn,
}: {
  profile: PublicProfileData;
  isOwnProfile: boolean;
  canCall: boolean;
  signedIn: boolean;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [reportOpen, setReportOpen] = useState(false);
  const relationshipQuery = useQuery({
    queryKey: ['friend-status', profile.id],
    queryFn: () => apiRequest<ProfileRelationship>(`/api/v1/friends/status/${profile.id}`),
    enabled: signedIn && !isOwnProfile,
    retry: false,
  });
  const mutualQuery = useQuery({
    queryKey: ['mutual-friends', profile.id],
    queryFn: () =>
      apiRequest<{ mutualFriends: PersonSummary[] }>(`/api/v1/friends/${profile.id}/mutual`),
    enabled: signedIn && !isOwnProfile,
    retry: false,
  });
  const relationship = relationshipQuery.data;
  const refreshRelationship = () => {
    void queryClient.invalidateQueries({ queryKey: ['friend-status', profile.id] });
    void queryClient.invalidateQueries({ queryKey: ['friends'] });
    void queryClient.invalidateQueries({ queryKey: ['blocks'] });
    void queryClient.invalidateQueries({ queryKey: ['notifications-unread'] });
  };
  const friendAction = useMutation({
    mutationFn: async (kind: 'request' | 'accept' | 'block' | 'unblock') => {
      if (kind === 'request') {
        return apiRequest('/api/v1/friends/requests', {
          method: 'POST',
          body: { username: profile.username },
        });
      }
      if (kind === 'accept') {
        return apiRequest(`/api/v1/friends/requests/${relationship?.pendingRequestId}/accept`, {
          method: 'POST',
        });
      }
      if (kind === 'block') {
        return apiRequest('/api/v1/blocks', { method: 'POST', body: { userId: profile.id } });
      }
      return apiRequest(`/api/v1/blocks/${profile.id}`, { method: 'DELETE' });
    },
    onSuccess: (_data, kind) => {
      const labels = {
        request: 'Friend request sent',
        accept: 'Friend request accepted',
        block: 'Member blocked',
        unblock: 'Member unblocked',
      } as const;
      toast({ title: labels[kind], variant: 'success' });
      refreshRelationship();
    },
    onError: (error) => {
      toast({
        title: 'Action failed',
        description: isApiError(error) ? error.message : 'Try again.',
        variant: 'danger',
      });
    },
  });
  const messageAction = useMutation({
    mutationFn: () =>
      apiRequest<ConversationSummary>('/api/v1/conversations', {
        method: 'POST',
        body: { username: profile.username },
      }),
    onSuccess: (conversation) => {
      void queryClient.invalidateQueries({ queryKey: ['conversations'] });
      navigate(`/messages?c=${conversation.id}`);
    },
    onError: (error) => {
      toast({
        title: 'Could not open conversation',
        description: isApiError(error) ? error.message : 'Try again.',
        variant: 'danger',
      });
    },
  });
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
            ) : (
              <div className="flex flex-wrap gap-2 sm:pb-1">
                {relationship?.status === 'friends' ? (
                  <Button
                    size="sm"
                    loading={messageAction.isPending}
                    onClick={() => messageAction.mutate()}
                    leftIcon={<MessageSquare className="size-3.5" aria-hidden="true" />}
                  >
                    Message
                  </Button>
                ) : relationship?.status === 'pending_in' ? (
                  <Button
                    size="sm"
                    leftIcon={<UserCheck className="size-3.5" aria-hidden="true" />}
                    loading={friendAction.isPending}
                    onClick={() => friendAction.mutate('accept')}
                  >
                    Accept friend request
                  </Button>
                ) : relationship?.status === 'pending_out' ? (
                  <Badge tone="neutral">Friend request sent</Badge>
                ) : relationship?.status === 'none' ? (
                  <Button
                    size="sm"
                    leftIcon={<UserPlus className="size-3.5" aria-hidden="true" />}
                    loading={friendAction.isPending}
                    onClick={() => friendAction.mutate('request')}
                  >
                    Add friend
                  </Button>
                ) : null}
                {canCall ? (
                  <Button
                    size="sm"
                    variant="secondary"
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
                ) : null}
                {signedIn ? (
                  <>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setReportOpen(true)}
                      leftIcon={<Flag className="size-3.5" aria-hidden="true" />}
                    >
                      Report
                    </Button>
                    {relationship?.blocked ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        loading={friendAction.isPending}
                        onClick={() => friendAction.mutate('unblock')}
                        leftIcon={<ShieldBan className="size-3.5" aria-hidden="true" />}
                      >
                        Unblock
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="ghost"
                        loading={friendAction.isPending}
                        onClick={() => friendAction.mutate('block')}
                        leftIcon={<ShieldBan className="size-3.5" aria-hidden="true" />}
                      >
                        Block
                      </Button>
                    )}
                  </>
                ) : null}
              </div>
            )}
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
            {profile.sharedInterests && profile.sharedInterests.length > 0 ? (
              <div
                className="mt-4 rounded-md border border-iris-400/30 bg-iris-500/10 p-3"
                data-testid="shared-interests"
              >
                <p className="text-xs font-medium tracking-wide text-iris-200 uppercase">
                  You both like
                </p>
                <ul className="mt-2 flex flex-wrap gap-2">
                  {profile.sharedInterests.map((interest) => (
                    <li key={interest.id}>
                      <Badge tone="iris">{interest.name}</Badge>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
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
          {signedIn &&
          !isOwnProfile &&
          mutualQuery.data &&
          mutualQuery.data.mutualFriends.length > 0 ? (
            <Panel className="p-5 sm:p-6">
              <h2 className="text-lg text-cream-50">Mutual friends</h2>
              <ul className="mt-3 space-y-2">
                {mutualQuery.data.mutualFriends.slice(0, 6).map((person) => (
                  <li key={person.id}>
                    <Link
                      to={`/u/${person.username}`}
                      className="flex items-center gap-2 text-sm text-cream-200 hover:text-ember-300"
                    >
                      <Avatar
                        name={person.displayName}
                        src={assetUrl(person.avatarUrl)}
                        size="xs"
                      />
                      {person.displayName}
                    </Link>
                  </li>
                ))}
              </ul>
            </Panel>
          ) : null}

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
      {signedIn && !isOwnProfile ? (
        <SafetyReportDialog
          open={reportOpen}
          onOpenChange={setReportOpen}
          reportedUserId={profile.id}
          reportedName={profile.displayName}
          contextType="profile"
          contextId={profile.id}
        />
      ) : null}
    </article>
  );
}
