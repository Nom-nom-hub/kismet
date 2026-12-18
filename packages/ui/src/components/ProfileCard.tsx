import type { ReactNode } from 'react';
import { Flag, Globe2, ShieldOff } from 'lucide-react';
import { cn } from '../lib/cn';
import { Avatar } from './Avatar';
import { Badge, PresenceDot, type PresenceStatus } from './Badge';
import { Button } from './Button';
import { Panel } from './Panel';

export type FriendshipState = 'none' | 'friend' | 'pending' | 'incoming' | 'blocked';

const FRIENDSHIP_LABELS: Record<
  FriendshipState,
  { label: string; tone: 'neutral' | 'tide' | 'ember' | 'iris' | 'danger' }
> = {
  none: { label: 'Not connected', tone: 'neutral' },
  friend: { label: 'Friends', tone: 'tide' },
  pending: { label: 'Request sent', tone: 'iris' },
  incoming: { label: 'Request received', tone: 'ember' },
  blocked: { label: 'Blocked', tone: 'danger' },
};

export interface ProfileCardProps {
  displayName: string;
  username: string;
  avatarUrl?: string | null;
  bio?: string;
  presence?: PresenceStatus;
  country?: string;
  languages?: string[];
  interests?: string[];
  joinedLabel?: string;
  friendship?: FriendshipState;
  /** Primary actions such as "Add friend" or "Message". */
  actions?: ReactNode;
  onReport?: () => void;
  onBlock?: () => void;
  className?: string;
}

export function ProfileCard({
  displayName,
  username,
  avatarUrl,
  bio,
  presence,
  country,
  languages = [],
  interests = [],
  joinedLabel,
  friendship = 'none',
  actions,
  onReport,
  onBlock,
  className,
}: ProfileCardProps) {
  const friendshipBadge = FRIENDSHIP_LABELS[friendship];
  return (
    <Panel className={cn('overflow-hidden', className)}>
      <div className="h-20 bg-aurora" aria-hidden="true" />
      <div className="px-5 pb-5">
        <div className="-mt-9 flex items-end justify-between gap-3">
          <Avatar
            name={displayName}
            src={avatarUrl}
            size="xl"
            presence={presence}
            className="rounded-full ring-4 ring-ink-850"
          />
          {presence ? <PresenceDot status={presence} withLabel className="mb-1" /> : null}
        </div>

        <div className="mt-3 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="truncate text-2xl text-cream-50">{displayName}</h3>
            <p className="text-sm text-cream-500">@{username}</p>
          </div>
          <Badge tone={friendshipBadge.tone}>{friendshipBadge.label}</Badge>
        </div>

        {bio ? <p className="mt-3 text-sm leading-relaxed text-cream-300">{bio}</p> : null}

        <dl className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-cream-400">
          {country ? (
            <div className="inline-flex items-center gap-1.5">
              <Globe2 className="size-3.5" aria-hidden="true" />
              <dt className="sr-only">Country</dt>
              <dd>{country}</dd>
            </div>
          ) : null}
          {joinedLabel ? (
            <div>
              <dt className="sr-only">Joined</dt>
              <dd>{joinedLabel}</dd>
            </div>
          ) : null}
        </dl>

        {languages.length > 0 ? (
          <div className="mt-4">
            <p className="mb-1.5 text-2xs font-medium tracking-[0.08em] text-cream-500 uppercase">
              Languages
            </p>
            <div className="flex flex-wrap gap-1.5">
              {languages.map((language) => (
                <Badge key={language} tone="iris">
                  {language}
                </Badge>
              ))}
            </div>
          </div>
        ) : null}

        {interests.length > 0 ? (
          <div className="mt-4">
            <p className="mb-1.5 text-2xs font-medium tracking-[0.08em] text-cream-500 uppercase">
              Interests
            </p>
            <ul className="flex flex-wrap gap-1.5" aria-label="Interests">
              {interests.map((interest) => (
                <li key={interest}>
                  <Badge tone="ember">{interest}</Badge>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {actions || onReport || onBlock ? (
          <div className="mt-5 flex flex-wrap items-center gap-2">
            {actions}
            <span className="flex-1" />
            {onReport ? (
              <Button
                variant="ghost"
                size="sm"
                leftIcon={<Flag className="size-3.5" aria-hidden="true" />}
                onClick={onReport}
                aria-label={`Report ${displayName}`}
              >
                Report
              </Button>
            ) : null}
            {onBlock ? (
              <Button
                variant="ghost"
                size="sm"
                leftIcon={<ShieldOff className="size-3.5" aria-hidden="true" />}
                onClick={onBlock}
                aria-label={`Block ${displayName}`}
              >
                Block
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
    </Panel>
  );
}
