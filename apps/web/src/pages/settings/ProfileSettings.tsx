import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Camera, Link2, Plus, Trash2, Upload } from 'lucide-react';
import type { InterestOption, MeResponse, SocialLink } from '@kismet/shared';
import { Avatar, Badge, Button, Input, LoadingState, Panel, Textarea, useToast } from '@kismet/ui';
import { apiRequest, assetUrl, fieldErrors, isApiError } from '../../lib/api';
import { useAuth } from '../../lib/auth';

const MAX_INTERESTS = 12;
const MAX_LANGUAGES = 8;
const MAX_SOCIAL_LINKS = 5;
const BIO_MAX = 280;
const AVATAR_MAX_BYTES = 2 * 1024 * 1024;

const COMMON_LANGUAGES: Array<{ code: string; name: string }> = [
  { code: 'en', name: 'English' },
  { code: 'pt', name: 'Portuguese' },
  { code: 'es', name: 'Spanish' },
  { code: 'fr', name: 'French' },
  { code: 'de', name: 'German' },
  { code: 'it', name: 'Italian' },
  { code: 'nl', name: 'Dutch' },
  { code: 'ja', name: 'Japanese' },
  { code: 'ko', name: 'Korean' },
  { code: 'zh', name: 'Chinese' },
];

function languageName(code: string): string {
  return COMMON_LANGUAGES.find((language) => language.code === code)?.name ?? code.toUpperCase();
}

/** Profile editor: display name, bio, avatar, interests, languages and social links. */
export function ProfileSettings() {
  const { me, setMe } = useAuth();
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [displayName, setDisplayName] = useState(me?.profile.displayName ?? '');
  const [bio, setBio] = useState(me?.profile.bio ?? '');
  const [city, setCity] = useState(me?.profile.city ?? '');
  const [countryCode, setCountryCode] = useState(me?.profile.countryCode ?? '');
  const [timezone, setTimezone] = useState(me?.profile.timezone ?? '');
  const [socialLinks, setSocialLinks] = useState<SocialLink[]>(
    me?.profile.socialLinks.length ? me.profile.socialLinks : [],
  );
  const [selectedInterests, setSelectedInterests] = useState<string[]>(
    me?.profile.interests.map((interest) => interest.id) ?? [],
  );
  const [selectedLanguages, setSelectedLanguages] = useState<string[]>(me?.profile.languages ?? []);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const interestsQuery = useQuery({
    queryKey: ['interests'],
    queryFn: () => apiRequest<{ interests: InterestOption[] }>('/api/v1/interests'),
    staleTime: 5 * 60_000,
  });

  const applyServerMe = (updated: MeResponse) => {
    setMe(updated);
    setDisplayName(updated.profile.displayName);
    setBio(updated.profile.bio);
    setCity(updated.profile.city ?? '');
    setCountryCode(updated.profile.countryCode ?? '');
    setTimezone(updated.profile.timezone ?? '');
    setSocialLinks(updated.profile.socialLinks);
    setSelectedInterests(updated.profile.interests.map((interest) => interest.id));
    setSelectedLanguages(updated.profile.languages);
  };

  const saveMutation = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      apiRequest<MeResponse>('/api/v1/me/profile', { method: 'PATCH', body: payload }),
    onSuccess: (updated) => {
      applyServerMe(updated);
      setErrors({});
      setFormError(null);
      setSaved(true);
      toast({ title: 'Profile saved', variant: 'success' });
    },
    onError: (error) => {
      const fields = fieldErrors(error);
      setErrors(fields);
      setSaved(false);
      setFormError(
        isApiError(error) && Object.keys(fields).length === 0
          ? error.message
          : 'Check the highlighted fields and try again.',
      );
    },
  });

  const avatarMutation = useMutation({
    mutationFn: (input: { mode: 'upload'; formData: FormData } | { mode: 'remove' }) =>
      input.mode === 'upload'
        ? apiRequest<MeResponse>('/api/v1/me/avatar', { method: 'POST', formData: input.formData })
        : apiRequest<MeResponse>('/api/v1/me/avatar', { method: 'DELETE' }),
    onSuccess: (updated, input) => {
      setMe(updated);
      setErrors((current) => ({ ...current, avatar: '' }));
      setFormError(null);
      toast({
        title: input.mode === 'upload' ? 'Photo updated' : 'Photo removed',
        variant: 'success',
      });
    },
    onError: (error) => {
      const fields = fieldErrors(error);
      const message =
        fields.avatar ?? (isApiError(error) ? error.message : 'Could not update photo.');
      setFormError(message);
      setErrors((current) => ({ ...current, avatar: message }));
    },
  });

  if (!me) return null;

  const onPickAvatar = () => fileInputRef.current?.click();

  const onAvatarChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setErrors((current) => ({
        ...current,
        avatar: 'Choose an image file (JPEG, PNG, WebP or GIF).',
      }));
      return;
    }
    if (file.size > AVATAR_MAX_BYTES) {
      setErrors((current) => ({ ...current, avatar: 'Images must be 2 MB or smaller.' }));
      return;
    }
    const formData = new FormData();
    formData.append('avatar', file);
    avatarMutation.mutate({ mode: 'upload', formData });
  };

  const toggleInterest = (id: string) => {
    setSaved(false);
    setSelectedInterests((current) => {
      if (current.includes(id)) return current.filter((item) => item !== id);
      if (current.length >= MAX_INTERESTS) return current;
      return [...current, id];
    });
  };

  const toggleLanguage = (code: string) => {
    setSaved(false);
    setSelectedLanguages((current) => {
      if (current.includes(code)) return current.filter((item) => item !== code);
      if (current.length >= MAX_LANGUAGES) return current;
      return [...current, code];
    });
  };

  const updateLink = (index: number, field: keyof SocialLink, value: string) => {
    setSaved(false);
    setSocialLinks((current) =>
      current.map((link, i) => (i === index ? { ...link, [field]: value } : link)),
    );
  };

  const addLink = () => {
    if (socialLinks.length >= MAX_SOCIAL_LINKS) return;
    setSocialLinks((current) => [...current, { label: '', url: '' }]);
  };

  const removeLink = (index: number) => {
    setSocialLinks((current) => current.filter((_, i) => i !== index));
  };

  const extraLanguages = selectedLanguages.filter(
    (code) => !COMMON_LANGUAGES.some((language) => language.code === code),
  );

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaved(false);
    const nextErrors: Record<string, string> = {};
    const trimmedName = displayName.replace(/\s+/g, ' ').trim();
    if (trimmedName.length < 2)
      nextErrors.displayName = 'Display name must be at least 2 characters';
    if (trimmedName.length > 40)
      nextErrors.displayName = 'Display name must be at most 40 characters';
    if (bio.trim().length > BIO_MAX) nextErrors.bio = `Bio must be at most ${BIO_MAX} characters`;
    const country = countryCode.trim().toUpperCase();
    if (country && !/^[A-Z]{2}$/.test(country)) {
      nextErrors.countryCode = 'Use a two-letter country code such as PT';
    }
    if (city.trim().length > 80) nextErrors.city = 'City must be at most 80 characters';
    if (timezone.trim().length > 64) nextErrors.timezone = 'Timezone must be at most 64 characters';
    const cleanedLinks: SocialLink[] = [];
    for (const link of socialLinks) {
      const label = link.label.trim();
      const url = link.url.trim();
      if (!label && !url) continue;
      if (!label) {
        nextErrors.socialLinks = 'Every link needs a label';
        break;
      }
      if (!url || !/^https?:\/\/\S+$/i.test(url)) {
        nextErrors.socialLinks = 'Links must start with http:// or https://';
        break;
      }
      cleanedLinks.push({ label, url });
    }
    if (cleanedLinks.length > MAX_SOCIAL_LINKS) {
      nextErrors.socialLinks = `Add up to ${MAX_SOCIAL_LINKS} links`;
    }
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      setFormError(null);
      return;
    }
    setErrors({});
    setFormError(null);
    saveMutation.mutate({
      displayName: trimmedName,
      bio: bio.trim(),
      city: city.trim() || null,
      countryCode: country || null,
      timezone: timezone.trim() || null,
      socialLinks: cleanedLinks,
      languages: selectedLanguages,
      interests: selectedInterests,
    });
  };

  const avatarBusy = avatarMutation.isPending;

  return (
    <form className="space-y-6" onSubmit={handleSubmit} noValidate>
      <Panel className="p-5 sm:p-6">
        <div className="flex items-center gap-2">
          <Camera className="size-4 text-ember-400" aria-hidden="true" />
          <h2 className="text-xl text-cream-50">Photo</h2>
        </div>
        <div className="mt-5 flex flex-col gap-5 sm:flex-row sm:items-center">
          <Avatar
            name={displayName || me.profile.displayName}
            src={assetUrl(me.profile.avatarUrl)}
            size="xl"
          />
          <div className="min-w-0">
            <div className="flex flex-wrap gap-2">
              <input
                ref={fileInputRef}
                id="avatar-file"
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
                className="sr-only"
                onChange={onAvatarChange}
                aria-label="Upload profile photo"
              />
              <Button
                variant="secondary"
                size="sm"
                onClick={onPickAvatar}
                loading={avatarBusy}
                leftIcon={<Upload className="size-3.5" aria-hidden="true" />}
              >
                {me.profile.avatarUrl ? 'Change photo' : 'Upload photo'}
              </Button>
              {me.profile.avatarUrl ? (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={avatarBusy}
                  onClick={() => avatarMutation.mutate({ mode: 'remove' })}
                  leftIcon={<Trash2 className="size-3.5" aria-hidden="true" />}
                >
                  Remove photo
                </Button>
              ) : null}
            </div>
            <p className="mt-2 text-xs text-cream-500">
              JPEG, PNG, WebP, GIF or AVIF. At least 64×64 px, up to 2 MB. Kismet re-encodes the
              image to a 512×512 WebP and strips metadata.
            </p>
            {errors.avatar ? (
              <p role="alert" className="mt-2 text-xs font-medium text-danger-400">
                {errors.avatar}
              </p>
            ) : null}
          </div>
        </div>
      </Panel>

      <Panel className="p-5 sm:p-6">
        <h2 className="text-xl text-cream-50">About you</h2>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <Input
            id="profile-display-name"
            label="Display name"
            value={displayName}
            onChange={(event) => {
              setDisplayName(event.target.value);
              setSaved(false);
            }}
            error={errors.displayName}
            hint="Shown on your profile. 2–40 characters."
            required
            containerClassName="sm:col-span-2"
          />
          <Textarea
            id="profile-bio"
            label="Bio"
            value={bio}
            onChange={(event) => {
              setBio(event.target.value);
              setSaved(false);
            }}
            rows={3}
            maxLength={BIO_MAX}
            error={errors.bio}
            hint={`${bio.trim().length}/${BIO_MAX} characters`}
            containerClassName="sm:col-span-2"
          />
          <Input
            id="profile-city"
            label="City"
            value={city}
            onChange={(event) => {
              setCity(event.target.value);
              setSaved(false);
            }}
            error={errors.city}
            hint="Optional. Shown on your profile when you fill it in."
          />
          <Input
            id="profile-country"
            label="Country code"
            value={countryCode}
            onChange={(event) => {
              setCountryCode(event.target.value.toUpperCase());
              setSaved(false);
            }}
            error={errors.countryCode}
            hint="Optional. Two letters, for example PT or JP."
            maxLength={2}
          />
          <Input
            id="profile-timezone"
            label="Timezone"
            value={timezone}
            onChange={(event) => {
              setTimezone(event.target.value);
              setSaved(false);
            }}
            error={errors.timezone}
            hint="Optional. For example Europe/Lisbon. Used later for event times."
            containerClassName="sm:col-span-2"
          />
        </div>
      </Panel>

      <Panel className="p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xl text-cream-50">Interests</h2>
          <Badge tone={selectedInterests.length > 0 ? 'ember' : 'neutral'}>
            {selectedInterests.length}/{MAX_INTERESTS} selected
          </Badge>
        </div>
        <p className="mt-1.5 text-sm text-cream-400">
          Pick what you like talking about. These help matching and discovery later.
        </p>
        {interestsQuery.isPending ? (
          <LoadingState label="Loading interests…" className="py-6" />
        ) : interestsQuery.isError ? (
          <p role="alert" className="mt-4 text-sm text-danger-300">
            Could not load the interest list.{' '}
            <button
              type="button"
              className="underline underline-offset-2 hover:text-danger-200"
              onClick={() => void interestsQuery.refetch()}
            >
              Try again
            </button>
          </p>
        ) : (
          <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Interests">
            {(interestsQuery.data?.interests ?? []).map((interest) => {
              const active = selectedInterests.includes(interest.id);
              const disabled = !active && selectedInterests.length >= MAX_INTERESTS;
              return (
                <button
                  key={interest.id}
                  type="button"
                  aria-pressed={active}
                  disabled={disabled}
                  title={interest.description}
                  onClick={() => toggleInterest(interest.id)}
                  className={
                    active
                      ? 'inline-flex h-8 items-center rounded-full border border-ember-500/50 bg-ember-500/15 px-3.5 text-xs font-medium text-ember-200 transition-colors'
                      : 'inline-flex h-8 items-center rounded-full border border-white/10 bg-white/5 px-3.5 text-xs text-cream-300 transition-colors hover:border-white/20 hover:text-cream-100 disabled:cursor-not-allowed disabled:opacity-40'
                  }
                >
                  {interest.name}
                </button>
              );
            })}
          </div>
        )}
        {errors.interests ? (
          <p role="alert" className="mt-2 text-xs font-medium text-danger-400">
            {errors.interests}
          </p>
        ) : null}
      </Panel>

      <Panel className="p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xl text-cream-50">Languages</h2>
          <Badge tone={selectedLanguages.length > 0 ? 'tide' : 'neutral'}>
            {selectedLanguages.length}/{MAX_LANGUAGES} selected
          </Badge>
        </div>
        <p className="mt-1.5 text-sm text-cream-400">Languages you speak or want to practise.</p>
        <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Languages">
          {[
            ...COMMON_LANGUAGES,
            ...extraLanguages.map((code) => ({ code, name: languageName(code) })),
          ].map((language) => {
            const active = selectedLanguages.includes(language.code);
            const disabled = !active && selectedLanguages.length >= MAX_LANGUAGES;
            return (
              <button
                key={language.code}
                type="button"
                aria-pressed={active}
                disabled={disabled}
                onClick={() => toggleLanguage(language.code)}
                className={
                  active
                    ? 'inline-flex h-8 items-center rounded-full border border-tide-500/50 bg-tide-500/15 px-3.5 text-xs font-medium text-tide-200 transition-colors'
                    : 'inline-flex h-8 items-center rounded-full border border-white/10 bg-white/5 px-3.5 text-xs text-cream-300 transition-colors hover:border-white/20 hover:text-cream-100 disabled:cursor-not-allowed disabled:opacity-40'
                }
              >
                {language.name}
              </button>
            );
          })}
        </div>
        {errors.languages ? (
          <p role="alert" className="mt-2 text-xs font-medium text-danger-400">
            {errors.languages}
          </p>
        ) : null}
      </Panel>

      <Panel className="p-5 sm:p-6">
        <div className="flex items-center gap-2">
          <Link2 className="size-4 text-iris-300" aria-hidden="true" />
          <h2 className="text-xl text-cream-50">Social links</h2>
        </div>
        <p className="mt-1.5 text-sm text-cream-400">
          Optional. Up to {MAX_SOCIAL_LINKS} links shown on your public profile.
        </p>
        <div className="mt-4 space-y-3">
          {socialLinks.map((link, index) => (
            <div key={index} className="grid gap-3 sm:grid-cols-[0.8fr_1.4fr_auto] sm:items-end">
              <Input
                id={`social-label-${index}`}
                label="Label"
                placeholder="Website"
                value={link.label}
                onChange={(event) => updateLink(index, 'label', event.target.value)}
                maxLength={30}
              />
              <Input
                id={`social-url-${index}`}
                label="URL"
                placeholder="https://example.com"
                value={link.url}
                onChange={(event) => updateLink(index, 'url', event.target.value)}
                maxLength={200}
              />
              <Button
                variant="ghost"
                size="sm"
                className="h-11"
                onClick={() => removeLink(index)}
                leftIcon={<Trash2 className="size-3.5" aria-hidden="true" />}
                aria-label={`Remove link ${index + 1}`}
              >
                Remove
              </Button>
            </div>
          ))}
          {socialLinks.length < MAX_SOCIAL_LINKS ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={addLink}
              leftIcon={<Plus className="size-3.5" aria-hidden="true" />}
            >
              Add link
            </Button>
          ) : null}
        </div>
        {errors.socialLinks ? (
          <p role="alert" className="mt-2 text-xs font-medium text-danger-400">
            {errors.socialLinks}
          </p>
        ) : null}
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
          Your profile was saved.
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" loading={saveMutation.isPending}>
          Save profile
        </Button>
        <span className="text-xs text-cream-500">
          Changes are visible on your public profile as soon as you save.
        </span>
      </div>
    </form>
  );
}
