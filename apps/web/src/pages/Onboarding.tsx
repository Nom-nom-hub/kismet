import { useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Camera,
  Globe,
  ImageOff,
  LoaderCircle,
  ShieldCheck,
  Sparkles,
  Trash2,
  User,
} from 'lucide-react';
import {
  LIMITS,
  type ContactPolicy,
  type DmPolicy,
  type InterestOption,
  type MeResponse,
  type ProfileVisibility,
} from '@kismet/shared';
import {
  Avatar,
  Badge,
  Button,
  ErrorState,
  Field,
  Panel,
  Select,
  Skeleton,
  Textarea,
  Input,
} from '@kismet/ui';
import { apiRequest, assetUrl, fieldErrors, isApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { FormAlert } from './auth/AuthLayout';

const VISIBILITY_OPTIONS: Array<{ value: ProfileVisibility; label: string; hint: string }> = [
  {
    value: 'public',
    label: 'Public',
    hint: 'Anyone, including signed-out visitors, can see your profile.',
  },
  {
    value: 'members',
    label: 'Members only',
    hint: 'Only signed-in Kismet members can see your profile. This is the default.',
  },
  {
    value: 'friends',
    label: 'Friends only',
    hint: 'Only your accepted friends can see your profile.',
  },
  {
    value: 'private',
    label: 'Private',
    hint: 'Only you can see your profile. Other members get a not-found page.',
  },
];

const DM_OPTIONS: Array<{ value: DmPolicy; label: string }> = [
  { value: 'everyone', label: 'Everyone' },
  { value: 'friends', label: 'Friends only' },
  { value: 'nobody', label: 'Nobody' },
];

const FRIEND_REQUEST_OPTIONS: Array<{ value: ContactPolicy; label: string }> = [
  { value: 'everyone', label: 'Everyone' },
  { value: 'mutual_friends', label: 'Friends of friends only' },
  { value: 'nobody', label: 'Nobody' },
];

const BASE_LANGUAGES: Array<{ code: string; label: string }> = [
  { code: 'en', label: 'English' },
  { code: 'pt', label: 'Português' },
  { code: 'es', label: 'Español' },
  { code: 'fr', label: 'Français' },
  { code: 'de', label: 'Deutsch' },
  { code: 'it', label: 'Italiano' },
  { code: 'nl', label: 'Nederlands' },
  { code: 'ja', label: '日本語' },
  { code: 'ko', label: '한국어' },
  { code: 'zh', label: '中文' },
];

function SectionCard({
  icon,
  title,
  description,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <Panel className="p-5 sm:p-6">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-white/10 bg-ink-800 text-ember-400">
          {icon}
        </span>
        <div className="min-w-0">
          <h2 className="font-sans text-lg font-semibold tracking-normal text-cream-50">{title}</h2>
          <p className="mt-1 text-sm leading-relaxed text-cream-400">{description}</p>
        </div>
      </div>
      <div className="mt-5">{children}</div>
    </Panel>
  );
}

export function Onboarding() {
  const navigate = useNavigate();
  const { me, setMe, refresh } = useAuth();

  const [displayName, setDisplayName] = useState(me?.profile.displayName ?? '');
  const [bio, setBio] = useState(me?.profile.bio ?? '');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(me?.profile.avatarUrl ?? null);
  const [selectedInterests, setSelectedInterests] = useState<string[]>(
    me?.profile.interests.map((interest) => interest.id) ?? [],
  );
  const [selectedLanguages, setSelectedLanguages] = useState<string[]>(me?.profile.languages ?? []);
  const [visibility, setVisibility] = useState<ProfileVisibility>(
    me?.profile.visibility ?? 'members',
  );
  const [discoverable, setDiscoverable] = useState(me?.profile.discoverable ?? true);
  const [showOnlineStatus, setShowOnlineStatus] = useState(me?.profile.showOnlineStatus ?? true);
  const [dmPolicy, setDmPolicy] = useState<DmPolicy>(me?.preferences.dmPolicy ?? 'everyone');
  const [friendRequestPolicy, setFriendRequestPolicy] = useState<ContactPolicy>(
    me?.preferences.friendRequestPolicy ?? 'everyone',
  );
  const [allowDiscovery, setAllowDiscovery] = useState(me?.preferences.allowDiscovery ?? true);

  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const interestsQuery = useQuery({
    queryKey: ['interests'],
    queryFn: () => apiRequest<{ interests: InterestOption[] }>('/api/v1/interests'),
    staleTime: 60_000,
  });

  if (!me) {
    return (
      <ErrorState title="You are not signed in" description="Log in to finish your profile." />
    );
  }

  const extraLanguageCodes = selectedLanguages.filter(
    (code) => !BASE_LANGUAGES.some((option) => option.code === code),
  );
  const languageOptions = [
    ...BASE_LANGUAGES,
    ...extraLanguageCodes.map((code) => ({ code, label: code })),
  ];

  const toggleInterest = (id: string) => {
    setSelectedInterests((current) => {
      if (current.includes(id)) return current.filter((item) => item !== id);
      if (current.length >= LIMITS.interestsMax) return current;
      return [...current, id];
    });
  };

  const toggleLanguage = (code: string) => {
    setSelectedLanguages((current) => {
      if (current.includes(code)) return current.filter((item) => item !== code);
      if (current.length >= LIMITS.languagesMax) return current;
      return [...current, code];
    });
  };

  const handleAvatarChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setAvatarError(null);
    if (file.size > LIMITS.avatarMaxBytes) {
      setAvatarError('Images must be 2 MB or smaller.');
      return;
    }
    setAvatarBusy(true);
    try {
      const formData = new FormData();
      formData.append('avatar', file);
      const updated = await apiRequest<MeResponse>('/api/v1/me/avatar', {
        method: 'POST',
        formData,
      });
      setAvatarUrl(updated.profile.avatarUrl);
      setMe(updated);
    } catch (error) {
      const fields = fieldErrors(error);
      setAvatarError(
        fields.avatar ?? (isApiError(error) ? error.message : 'Could not upload the image.'),
      );
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleAvatarRemove = async () => {
    setAvatarError(null);
    setAvatarBusy(true);
    try {
      const updated = await apiRequest<MeResponse>('/api/v1/me/avatar', { method: 'DELETE' });
      setAvatarUrl(updated.profile.avatarUrl);
      setMe(updated);
    } catch (error) {
      setAvatarError(isApiError(error) ? error.message : 'Could not remove the image.');
    } finally {
      setAvatarBusy(false);
    }
  };

  const canSubmit =
    displayName.trim().length >= LIMITS.displayNameMin &&
    selectedInterests.length >= 1 &&
    selectedLanguages.length >= 1 &&
    !submitting;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    setErrors({});
    const nextErrors: Record<string, string> = {};
    if (displayName.trim().length < LIMITS.displayNameMin) {
      nextErrors.displayName = `Display name must be at least ${LIMITS.displayNameMin} characters`;
    }
    if (selectedInterests.length === 0) nextErrors.interests = 'Choose at least one interest';
    if (selectedLanguages.length === 0) nextErrors.languages = 'Choose at least one language';
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }
    setSubmitting(true);
    try {
      const profileUpdated = await apiRequest<MeResponse>('/api/v1/me/profile', {
        method: 'PATCH',
        body: {
          displayName: displayName.trim(),
          bio,
          interests: selectedInterests,
          languages: selectedLanguages,
        },
      });
      const privacyUpdated = await apiRequest<MeResponse>('/api/v1/me/privacy', {
        method: 'PATCH',
        body: {
          visibility,
          discoverable,
          showOnlineStatus,
          dmPolicy,
          friendRequestPolicy,
          allowDiscovery,
        },
      });
      setMe(privacyUpdated);
      await refresh();
      navigate(`/u/${profileUpdated.user.username}`, { replace: true });
    } catch (error) {
      const fields = fieldErrors(error);
      setErrors(fields);
      if (Object.keys(fields).length === 0) {
        setFormError(
          isApiError(error) ? error.message : 'Could not save your profile. Please try again.',
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
      <header>
        <Badge tone="ember" icon={<Sparkles className="size-3" aria-hidden="true" />}>
          Finish your profile
        </Badge>
        <h1 className="mt-3 text-3xl text-cream-50 sm:text-4xl">Make it easy to find you</h1>
        <p className="mt-2 text-sm leading-relaxed text-cream-300">
          Add a few details so people know who they are talking to. Your email address is never
          shown on your profile. Onboarding is complete once you have a display name, one interest
          and one language.
        </p>
      </header>

      {formError ? <FormAlert tone="error">{formError}</FormAlert> : null}

      <form
        className="flex flex-col gap-5"
        onSubmit={(event) => void handleSubmit(event)}
        noValidate
      >
        <SectionCard
          icon={<User className="size-4" aria-hidden="true" />}
          title="Photo, name and bio"
          description="A clear photo and a short bio help people feel comfortable saying hello."
        >
          <div className="flex flex-col gap-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <Avatar
                name={displayName.trim() || `@${me.user.username}`}
                src={assetUrl(avatarUrl)}
                size="xl"
              />
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-white/10 bg-ink-700 px-4 py-2 text-sm text-cream-100 transition-colors hover:border-white/20 hover:bg-ink-600">
                  {avatarBusy ? (
                    <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Camera className="size-4" aria-hidden="true" />
                  )}
                  {avatarUrl ? 'Change photo' : 'Upload photo'}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                    className="sr-only"
                    onChange={(event) => void handleAvatarChange(event)}
                    disabled={avatarBusy}
                  />
                </label>
                {avatarUrl ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => void handleAvatarRemove()}
                    disabled={avatarBusy}
                    leftIcon={<Trash2 className="size-3.5" aria-hidden="true" />}
                  >
                    Remove
                  </Button>
                ) : null}
                <p className="w-full text-xs text-cream-500">
                  JPEG, PNG, WebP, GIF or AVIF. Up to 2 MB. We re-encode photos to a square WebP.
                </p>
              </div>
            </div>
            {avatarError ? <FormAlert tone="error">{avatarError}</FormAlert> : null}

            <Input
              id="onboarding-display-name"
              label="Display name"
              required
              value={displayName}
              onChange={(event) => setDisplayName(event.target.value)}
              error={errors.displayName}
              hint={`${LIMITS.displayNameMin}–${LIMITS.displayNameMax} characters. Shown on your profile.`}
            />
            <Textarea
              id="onboarding-bio"
              label="Bio"
              value={bio}
              onChange={(event) => setBio(event.target.value)}
              error={errors.bio}
              hint={`${bio.length}/${LIMITS.bioMax} characters. Optional but recommended.`}
              rows={3}
            />
          </div>
        </SectionCard>

        <SectionCard
          icon={<Sparkles className="size-4" aria-hidden="true" />}
          title="Interests"
          description={`Pick the things you would happily talk about. Choose at least one (up to ${LIMITS.interestsMax}).`}
        >
          {interestsQuery.isPending ? (
            <div className="flex flex-wrap gap-2" aria-label="Loading interests">
              {Array.from({ length: 10 }).map((_, index) => (
                <Skeleton key={index} className="h-9 w-24 rounded-full" />
              ))}
            </div>
          ) : interestsQuery.isError ? (
            <ErrorState
              title="Could not load interests"
              description="Check your connection and try again."
              onRetry={() => void interestsQuery.refetch()}
              className="py-8"
            />
          ) : (
            <>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Interests">
                {interestsQuery.data.interests.map((interest) => {
                  const selected = selectedInterests.includes(interest.id);
                  const full = !selected && selectedInterests.length >= LIMITS.interestsMax;
                  return (
                    <button
                      key={interest.id}
                      type="button"
                      aria-pressed={selected}
                      disabled={full}
                      title={interest.description}
                      onClick={() => toggleInterest(interest.id)}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                        selected
                          ? 'border-ember-500/50 bg-ember-500/15 text-ember-300'
                          : 'border-white/10 bg-ink-900/60 text-cream-300 hover:border-white/20 hover:text-cream-100'
                      }`}
                    >
                      {interest.name}
                    </button>
                  );
                })}
              </div>
              <p className="mt-3 text-xs text-cream-500">
                {selectedInterests.length} of {LIMITS.interestsMax} selected
              </p>
              {errors.interests ? (
                <p role="alert" className="mt-2 text-xs font-medium text-danger-400">
                  {errors.interests}
                </p>
              ) : null}
            </>
          )}
        </SectionCard>

        <SectionCard
          icon={<Globe className="size-4" aria-hidden="true" />}
          title="Languages"
          description={`Choose the languages you can hold a conversation in (up to ${LIMITS.languagesMax}).`}
        >
          <div className="flex flex-wrap gap-2" role="group" aria-label="Languages">
            {languageOptions.map((language) => {
              const selected = selectedLanguages.includes(language.code);
              const full = !selected && selectedLanguages.length >= LIMITS.languagesMax;
              return (
                <button
                  key={language.code}
                  type="button"
                  aria-pressed={selected}
                  disabled={full}
                  onClick={() => toggleLanguage(language.code)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                    selected
                      ? 'border-tide-500/50 bg-tide-500/15 text-tide-300'
                      : 'border-white/10 bg-ink-900/60 text-cream-300 hover:border-white/20 hover:text-cream-100'
                  }`}
                >
                  {language.label}
                  <span className="font-mono text-2xs text-cream-500">{language.code}</span>
                </button>
              );
            })}
          </div>
          <p className="mt-3 text-xs text-cream-500">
            {selectedLanguages.length} of {LIMITS.languagesMax} selected
          </p>
          {errors.languages ? (
            <p role="alert" className="mt-2 text-xs font-medium text-danger-400">
              {errors.languages}
            </p>
          ) : null}
        </SectionCard>

        <SectionCard
          icon={<ShieldCheck className="size-4" aria-hidden="true" />}
          title="Privacy"
          description="You can change any of these later in Settings → Privacy."
        >
          <div className="flex flex-col gap-4">
            <Field
              id="onboarding-visibility"
              label="Who can see your profile?"
              hint={VISIBILITY_OPTIONS.find((option) => option.value === visibility)?.hint}
            >
              <Select
                id="onboarding-visibility"
                value={visibility}
                onChange={(event) => setVisibility(event.target.value as ProfileVisibility)}
                error={errors.visibility}
              >
                {VISIBILITY_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </Field>

            <Select
              id="onboarding-dm"
              label="Who can message you?"
              value={dmPolicy}
              onChange={(event) => setDmPolicy(event.target.value as DmPolicy)}
            >
              {DM_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>

            <Select
              id="onboarding-friend-requests"
              label="Who can send you friend requests?"
              value={friendRequestPolicy}
              onChange={(event) => setFriendRequestPolicy(event.target.value as ContactPolicy)}
            >
              {FRIEND_REQUEST_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>

            <div className="flex flex-col gap-3 rounded-md border border-white/10 bg-ink-900/60 p-4">
              <label className="flex cursor-pointer items-start gap-3 text-sm text-cream-300">
                <input
                  type="checkbox"
                  checked={discoverable}
                  onChange={(event) => setDiscoverable(event.target.checked)}
                  className="mt-0.5 size-4 shrink-0 accent-ember-500"
                />
                <span>
                  Let other members find me in discovery
                  <span className="mt-0.5 block text-xs text-cream-500">
                    Turn this off to stay out of member search and suggestions.
                  </span>
                </span>
              </label>
              <label className="flex cursor-pointer items-start gap-3 text-sm text-cream-300">
                <input
                  type="checkbox"
                  checked={allowDiscovery}
                  onChange={(event) => setAllowDiscovery(event.target.checked)}
                  className="mt-0.5 size-4 shrink-0 accent-ember-500"
                />
                <span>
                  Include me in matching
                  <span className="mt-0.5 block text-xs text-cream-500">
                    Applies to random and interest matching when video launches.
                  </span>
                </span>
              </label>
              <label className="flex cursor-pointer items-start gap-3 text-sm text-cream-300">
                <input
                  type="checkbox"
                  checked={showOnlineStatus}
                  onChange={(event) => setShowOnlineStatus(event.target.checked)}
                  className="mt-0.5 size-4 shrink-0 accent-ember-500"
                />
                <span>
                  Show my online status on my profile
                  <span className="mt-0.5 block text-xs text-cream-500">
                    When off, your profile never shows whether you are online.
                  </span>
                </span>
              </label>
            </div>
          </div>
        </SectionCard>

        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
          <Link
            to={`/u/${me.user.username}`}
            className="inline-flex h-10 items-center justify-center rounded-full px-4 text-sm text-cream-400 transition-colors hover:bg-white/5 hover:text-cream-100"
          >
            <ImageOff className="mr-2 size-4" aria-hidden="true" />
            Skip for now — view my profile
          </Link>
          <Button type="submit" size="lg" loading={submitting} disabled={!canSubmit}>
            Finish setup
          </Button>
        </div>
        {!canSubmit && !submitting ? (
          <p className="text-right text-xs text-cream-500">
            Add a display name, at least one interest and at least one language to finish setup.
          </p>
        ) : null}
      </form>
    </div>
  );
}
