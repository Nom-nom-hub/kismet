import { useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Eye, MessageSquare, ShieldCheck } from 'lucide-react';
import type { ContactPolicy, DmPolicy, MeResponse, ProfileVisibility } from '@kismet/shared';
import { Button, Panel, Select, useToast } from '@kismet/ui';
import { apiRequest, fieldErrors, isApiError } from '../../lib/api';
import { useAuth } from '../../lib/auth';

const VISIBILITY_OPTIONS: Array<{ value: ProfileVisibility; label: string; description: string }> =
  [
    {
      value: 'public',
      label: 'Anyone (including guests)',
      description: 'Anyone with the link can see your profile, even without signing in.',
    },
    {
      value: 'members',
      label: 'Signed-in members',
      description:
        'Only people signed in to Kismet can see your profile. Guests see "not available".',
    },
    {
      value: 'friends',
      label: 'Friends only',
      description: 'Only your accepted friends can see your profile.',
    },
    {
      value: 'private',
      label: 'Only me',
      description: 'Nobody else can see your profile. Others get "not available".',
    },
  ];

const DM_OPTIONS: Array<{ value: DmPolicy; label: string }> = [
  { value: 'friends', label: 'Friends only (default)' },
  { value: 'everyone', label: 'Any signed-in member' },
  { value: 'nobody', label: 'Nobody' },
];

const CONTACT_OPTIONS: Array<{ value: ContactPolicy; label: string }> = [
  { value: 'everyone', label: 'Everyone' },
  { value: 'mutual_friends', label: 'Friends of friends' },
  { value: 'nobody', label: 'Nobody' },
];

interface ToggleRowProps {
  id: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  title: string;
  description: string;
}

function ToggleRow({ id, checked, onChange, title, description }: ToggleRowProps) {
  return (
    <label
      htmlFor={id}
      className="flex cursor-pointer items-start gap-3 rounded-md border border-white/10 bg-ink-900/60 p-4 transition-colors hover:border-white/20"
    >
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-0.5 size-4 shrink-0 accent-ember-500"
      />
      <span>
        <span className="block text-sm font-medium text-cream-100">{title}</span>
        <span className="mt-0.5 block text-xs leading-relaxed text-cream-400">{description}</span>
      </span>
    </label>
  );
}

/** Privacy and contact preferences: who can see you, find you and message you. */
export function PrivacySettings() {
  const { me, setMe } = useAuth();
  const { toast } = useToast();

  const [visibility, setVisibility] = useState<ProfileVisibility>(
    me?.profile.visibility ?? 'members',
  );
  const [discoverable, setDiscoverable] = useState(me?.profile.discoverable ?? true);
  const [showOnlineStatus, setShowOnlineStatus] = useState(me?.profile.showOnlineStatus ?? true);
  const [showRecentlyMet, setShowRecentlyMet] = useState(me?.profile.showRecentlyMet ?? true);
  const [allowDiscovery, setAllowDiscovery] = useState(me?.preferences.allowDiscovery ?? true);
  const [dmPolicy, setDmPolicy] = useState<DmPolicy>(me?.preferences.dmPolicy ?? 'friends');
  const [friendRequestPolicy, setFriendRequestPolicy] = useState<ContactPolicy>(
    me?.preferences.friendRequestPolicy ?? 'everyone',
  );
  const [roomInvitePolicy, setRoomInvitePolicy] = useState<ContactPolicy>(
    me?.preferences.roomInvitePolicy ?? 'everyone',
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const mutation = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      apiRequest<MeResponse>('/api/v1/me/privacy', { method: 'PATCH', body: payload }),
    onSuccess: (updated) => {
      setMe(updated);
      setFormError(null);
      setSaved(true);
      toast({ title: 'Privacy settings saved', variant: 'success' });
    },
    onError: (error) => {
      const fields = fieldErrors(error);
      setSaved(false);
      setFormError(
        isApiError(error) && Object.keys(fields).length === 0
          ? error.message
          : 'Could not save your settings. Check the form and try again.',
      );
    },
  });

  if (!me) return null;

  const visibilityDescription =
    VISIBILITY_OPTIONS.find((option) => option.value === visibility)?.description ??
    'Choose who can see your profile.';

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaved(false);
    setFormError(null);
    mutation.mutate({
      visibility,
      discoverable,
      showOnlineStatus,
      showRecentlyMet,
      allowDiscovery,
      dmPolicy,
      friendRequestPolicy,
      roomInvitePolicy,
    });
  };

  return (
    <form className="space-y-6" onSubmit={handleSubmit}>
      <Panel className="p-5 sm:p-6">
        <div className="flex items-center gap-2">
          <Eye className="size-4 text-ember-400" aria-hidden="true" />
          <h2 className="text-xl text-cream-50">Who can see your profile</h2>
        </div>
        <div className="mt-5 max-w-md">
          <Select
            id="privacy-visibility"
            label="Profile visibility"
            value={visibility}
            onChange={(event) => {
              setVisibility(event.target.value as ProfileVisibility);
              setSaved(false);
            }}
            hint={visibilityDescription}
          >
            {VISIBILITY_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </div>
        <div className="mt-5 space-y-3">
          <ToggleRow
            id="privacy-discoverable"
            checked={discoverable}
            onChange={(checked) => {
              setDiscoverable(checked);
              setSaved(false);
            }}
            title="Let others find me"
            description="Show your profile in member search and discovery. Turn this off to stay reachable only by direct link or username."
          />
          <ToggleRow
            id="privacy-online"
            checked={showOnlineStatus}
            onChange={(checked) => {
              setShowOnlineStatus(checked);
              setSaved(false);
            }}
            title="Show when I am online"
            description="Let other members see an online indicator on your profile and in friend lists. Turn this off to hide your presence."
          />
          <ToggleRow
            id="privacy-recently-met"
            checked={showRecentlyMet}
            onChange={(checked) => {
              setShowRecentlyMet(checked);
              setSaved(false);
            }}
            title="Show me in other members' recently met lists"
            description="When you connect in a matchmaking call, the other person can add you to friends or invite you to reconnect. Turn this off to hide your entry from their list."
          />
        </div>
        <p className="mt-4 text-xs leading-relaxed text-cream-500">
          Blocked people can never see your profile, whatever your visibility setting. Your email
          address is never shown to anyone.
        </p>
      </Panel>

      <Panel className="p-5 sm:p-6">
        <div className="flex items-center gap-2">
          <MessageSquare className="size-4 text-tide-300" aria-hidden="true" />
          <h2 className="text-xl text-cream-50">Who can contact you</h2>
        </div>
        <p className="mt-1.5 text-sm text-cream-400">
          These settings are enforced by the server as soon as you save them. Direct messages
          default to friends only.
        </p>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <Select
            id="privacy-dm"
            label="Who can message me"
            value={dmPolicy}
            onChange={(event) => {
              setDmPolicy(event.target.value as DmPolicy);
              setSaved(false);
            }}
          >
            {DM_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
          <Select
            id="privacy-friend-requests"
            label="Who can send me friend requests"
            value={friendRequestPolicy}
            onChange={(event) => {
              setFriendRequestPolicy(event.target.value as ContactPolicy);
              setSaved(false);
            }}
          >
            {CONTACT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
          <Select
            id="privacy-room-invites"
            label="Who can invite me to rooms"
            value={roomInvitePolicy}
            onChange={(event) => {
              setRoomInvitePolicy(event.target.value as ContactPolicy);
              setSaved(false);
            }}
          >
            {CONTACT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </div>
        <div className="mt-5">
          <ToggleRow
            id="privacy-allow-discovery"
            checked={allowDiscovery}
            onChange={(checked) => {
              setAllowDiscovery(checked);
              setSaved(false);
            }}
            title="Include me in matching and discovery"
            description="Let other members find you in Discover and include you in suggestions. Turn this off to stay out of discovery and suggestions."
          />
        </div>
      </Panel>

      {formError ? (
        <p
          role="alert"
          className="rounded-md border border-danger-500/30 bg-danger-500/10 px-4 py-3 text-sm text-danger-300"
        >
          {formError}
        </p>
      ) : null}
      {saved ? (
        <p
          role="status"
          className="rounded-md border border-tide-500/30 bg-tide-500/10 px-4 py-3 text-sm text-tide-300"
        >
          Your privacy settings were saved.
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="submit"
          loading={mutation.isPending}
          leftIcon={<ShieldCheck className="size-4" aria-hidden="true" />}
        >
          Save privacy settings
        </Button>
        <span className="text-xs text-cream-500">Takes effect immediately.</span>
      </div>
    </form>
  );
}
