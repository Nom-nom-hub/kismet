import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Camera,
  Download,
  Mail,
  ShieldCheck,
  Smartphone,
  Sparkles,
  UserRound,
  Users,
  Video,
} from 'lucide-react';
import { Avatar, Badge, Button, Panel } from '@kismet/ui';
import { useAuth } from '../lib/auth';
import { assetUrl } from '../lib/api';

function firstName(displayName: string): string {
  return displayName.trim().split(/\s+/)[0] || displayName;
}

const UPCOMING = [
  {
    icon: <Users className="size-4" aria-hidden="true" />,
    title: 'Friends and messages',
    body: 'Keep the people you click with, send messages and stay in touch. Arrives in a later phase.',
  },
  {
    icon: <Sparkles className="size-4" aria-hidden="true" />,
    title: 'Rooms and communities',
    body: 'Small rooms with a reason to be there, plus scheduled events. Arrives in a later phase.',
  },
];

/** Member home inside AppShell. Shows real account state and shortcuts; no invented stats. */
export function Home() {
  const { me } = useAuth();
  if (!me) return null;

  const { user, profile } = me;
  const profileUrl = `/u/${user.username}`;
  const missing: string[] = [];
  if (!profile.avatarUrl) missing.push('a profile photo');
  if (!profile.bio.trim()) missing.push('a short bio');
  if (profile.interests.length === 0) missing.push('at least one interest');
  if (profile.languages.length === 0) missing.push('at least one language');

  const shortcutClass =
    'group flex items-start gap-3 rounded-lg border border-white/10 bg-ink-850 p-4 transition-colors hover:border-white/20 hover:bg-ink-800';

  return (
    <>
      <div className="animate-fade-up">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <Avatar name={profile.displayName} src={assetUrl(profile.avatarUrl)} size="xl" />
            <div className="min-w-0">
              <p className="text-xs font-medium tracking-[0.12em] text-ember-400 uppercase">
                Your Kismet
              </p>
              <h1 className="mt-1 text-3xl text-cream-50 sm:text-4xl">
                Welcome, {firstName(profile.displayName)}
              </h1>
              <p className="mt-1 text-sm text-cream-400">
                @{user.username}
                {profile.city ? ` · ${profile.city}` : ''}
                {profile.countryCode ? `${profile.city ? ', ' : ' · '}${profile.countryCode}` : ''}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link to={profileUrl}>
              <Button
                variant="secondary"
                leftIcon={<UserRound className="size-4" aria-hidden="true" />}
              >
                View my profile
              </Button>
            </Link>
            <Link to="/settings/profile">
              <Button leftIcon={<Camera className="size-4" aria-hidden="true" />}>
                Edit profile
              </Button>
            </Link>
          </div>
        </div>

        <Panel className="mt-6 overflow-hidden p-5 sm:p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-4">
              <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-full border border-ember-400/40 bg-ember-500/15 text-ember-300">
                <Video className="size-5" aria-hidden="true" />
              </span>
              <div>
                <p className="text-xs font-medium tracking-[0.12em] text-ember-400 uppercase">
                  Meet someone new
                </p>
                <h2 className="mt-1 text-2xl text-cream-50">Spontaneous video matching</h2>
                <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-cream-400">
                  Start matching for a live 1:1 video call with another member. Choose filters by
                  interests, language, topic or region, or leave them open to meet anyone.
                </p>
              </div>
            </div>
            <Link to="/match" className="shrink-0" data-testid="home-start-matching">
              <Button leftIcon={<Sparkles className="size-4" aria-hidden="true" />}>
                Start matching
              </Button>
            </Link>
          </div>
        </Panel>

        {!user.emailVerified ? (
          <div className="mt-6 flex flex-col gap-3 rounded-lg border border-warning-500/30 bg-warning-500/10 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <Mail className="mt-0.5 size-4 shrink-0 text-warning-300" aria-hidden="true" />
              <div>
                <p className="text-sm font-medium text-warning-200">Verify your email address</p>
                <p className="mt-0.5 text-xs text-cream-300">
                  Confirm {user.email} so you can recover your account and sign in securely.
                </p>
              </div>
            </div>
            <Link to={`/verify-email?email=${encodeURIComponent(user.email)}`}>
              <Button variant="secondary" size="sm">
                Verify email
              </Button>
            </Link>
          </div>
        ) : null}

        <div className="mt-8 grid gap-4 lg:grid-cols-[1.2fr_0.8fr]">
          <Panel className="p-5 sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-xl text-cream-50">Profile check</h2>
              {missing.length === 0 ? (
                <Badge tone="tide">Complete</Badge>
              ) : (
                <Badge tone="warning">
                  {missing.length} {missing.length === 1 ? 'item' : 'items'} left
                </Badge>
              )}
            </div>
            {missing.length === 0 ? (
              <p className="mt-3 text-sm leading-relaxed text-cream-400">
                Your profile is complete. It is visible according to your{' '}
                <Link
                  to="/settings/privacy"
                  className="text-ember-400 underline-offset-2 hover:underline"
                >
                  privacy settings
                </Link>
                .
              </p>
            ) : (
              <>
                <p className="mt-3 text-sm leading-relaxed text-cream-400">
                  A fuller profile helps people find something to talk about. Still missing:
                </p>
                <ul className="mt-3 flex flex-wrap gap-2">
                  {missing.map((item) => (
                    <li
                      key={item}
                      className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-cream-300"
                    >
                      {item}
                    </li>
                  ))}
                </ul>
              </>
            )}
            <div className="mt-5 flex flex-wrap gap-2">
              <Link to="/settings/profile">
                <Button
                  variant="secondary"
                  size="sm"
                  rightIcon={<ArrowRight className="size-3.5" aria-hidden="true" />}
                >
                  Edit profile
                </Button>
              </Link>
              <Link to="/settings/privacy">
                <Button
                  variant="ghost"
                  size="sm"
                  leftIcon={<ShieldCheck className="size-3.5" aria-hidden="true" />}
                >
                  Privacy settings
                </Button>
              </Link>
            </div>
          </Panel>

          <Panel tone="outline" className="p-5 sm:p-6">
            <h2 className="text-lg text-cream-50">Account at a glance</h2>
            <dl className="mt-4 space-y-3 text-sm">
              <div className="flex items-center justify-between gap-3">
                <dt className="text-cream-400">Email</dt>
                <dd className="min-w-0 truncate text-cream-200">{user.email}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-cream-400">Email status</dt>
                <dd>
                  {user.emailVerified ? (
                    <Badge tone="tide">Verified</Badge>
                  ) : (
                    <Badge tone="warning">Not verified</Badge>
                  )}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-cream-400">Visibility</dt>
                <dd className="capitalize text-cream-200">{profile.visibility}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-cream-400">Interests</dt>
                <dd className="text-cream-200">{profile.interests.length}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-cream-400">Languages</dt>
                <dd className="text-cream-200">{profile.languages.length}</dd>
              </div>
            </dl>
          </Panel>
        </div>

        <section className="mt-10" aria-labelledby="settings-shortcuts">
          <h2 id="settings-shortcuts" className="text-xl text-cream-50">
            Settings
          </h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Link to="/settings/account" className={shortcutClass}>
              <span className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-white/10 bg-ink-800 text-ember-400">
                <UserRound className="size-4" aria-hidden="true" />
              </span>
              <span>
                <span className="block text-sm font-medium text-cream-100">Account</span>
                <span className="mt-0.5 block text-xs text-cream-400">
                  Email, password, security
                </span>
              </span>
            </Link>
            <Link to="/settings/privacy" className={shortcutClass}>
              <span className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-white/10 bg-ink-800 text-tide-300">
                <ShieldCheck className="size-4" aria-hidden="true" />
              </span>
              <span>
                <span className="block text-sm font-medium text-cream-100">Privacy</span>
                <span className="mt-0.5 block text-xs text-cream-400">
                  Visibility, who can reach you
                </span>
              </span>
            </Link>
            <Link to="/settings/sessions" className={shortcutClass}>
              <span className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-white/10 bg-ink-800 text-iris-300">
                <Smartphone className="size-4" aria-hidden="true" />
              </span>
              <span>
                <span className="block text-sm font-medium text-cream-100">Sessions</span>
                <span className="mt-0.5 block text-xs text-cream-400">
                  Devices signed in to your account
                </span>
              </span>
            </Link>
            <Link to="/settings/data" className={shortcutClass}>
              <span className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-white/10 bg-ink-800 text-cream-300">
                <Download className="size-4" aria-hidden="true" />
              </span>
              <span>
                <span className="block text-sm font-medium text-cream-100">Your data</span>
                <span className="mt-0.5 block text-xs text-cream-400">
                  Export or delete your account
                </span>
              </span>
            </Link>
          </div>
        </section>

        <section className="mt-10" aria-labelledby="coming-next">
          <div className="flex items-end justify-between gap-4">
            <div>
              <p className="text-xs font-medium tracking-[0.12em] text-iris-300 uppercase">
                On the roadmap
              </p>
              <h2 id="coming-next" className="mt-2 text-2xl text-cream-50">
                Coming in later phases
              </h2>
            </div>
          </div>
          <ul className="mt-5 grid gap-4 sm:grid-cols-2">
            {UPCOMING.map((item) => (
              <li key={item.title} className="rounded-lg border border-white/10 bg-ink-900/60 p-5">
                <span className="inline-flex size-8 items-center justify-center rounded-full border border-white/10 bg-ink-800 text-ember-400">
                  {item.icon}
                </span>
                <h3 className="mt-4 font-sans text-sm font-semibold tracking-normal text-cream-100">
                  {item.title}
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-cream-400">{item.body}</p>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-xs text-cream-500">
            Nothing here is a live feature yet. When messages and rooms open, they will appear on
            this page.
          </p>
        </section>
      </div>
    </>
  );
}
