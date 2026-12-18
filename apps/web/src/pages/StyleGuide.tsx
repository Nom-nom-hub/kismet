import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Flag, MoreHorizontal, Search, UserPlus } from 'lucide-react';
import {
  Avatar,
  Badge,
  Button,
  ChatPanel,
  Dialog,
  EmptyState,
  ErrorState,
  Input,
  KismetLogo,
  KismetMark,
  KismetWordmark,
  LoadingState,
  Menu,
  NavBar,
  Panel,
  PresenceDot,
  ProfileCard,
  Select,
  Skeleton,
  Spinner,
  Textarea,
  ToastProvider,
  VideoTile,
  useToast,
  type ChatMessageData,
} from '@kismet/ui';

function Section({
  id,
  eyebrow,
  title,
  description,
  children,
}: {
  id: string;
  eyebrow: string;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-24 border-t border-white/10 py-14">
      <p className="text-xs font-medium tracking-[0.12em] text-ember-400 uppercase">{eyebrow}</p>
      <h2 className="mt-2 text-3xl text-cream-50 sm:text-4xl">{title}</h2>
      {description ? (
        <p className="mt-3 max-w-2xl text-base text-cream-400">{description}</p>
      ) : null}
      <div className="mt-8">{children}</div>
    </section>
  );
}

function Subheading({ children }: { children: ReactNode }) {
  return (
    <h3 className="mb-4 font-sans text-xs font-semibold tracking-[0.1em] text-cream-400 uppercase">
      {children}
    </h3>
  );
}

const COLOR_GROUPS: Array<{ name: string; role: string; swatches: Array<[string, string]> }> = [
  {
    name: 'Ink',
    role: 'Canvas and surfaces',
    swatches: [
      ['ink-950', '#09080f'],
      ['ink-900', '#0f0d18'],
      ['ink-850', '#13101f'],
      ['ink-800', '#191524'],
      ['ink-700', '#221c31'],
      ['ink-600', '#2e2740'],
    ],
  },
  {
    name: 'Cream',
    role: 'Text hierarchy',
    swatches: [
      ['cream-50', '#f7f4fd'],
      ['cream-100', '#f1edfa'],
      ['cream-200', '#d9d3ea'],
      ['cream-300', '#b9b1d0'],
      ['cream-400', '#9a93b3'],
      ['cream-500', '#77708f'],
    ],
  },
  {
    name: 'Ember',
    role: 'Primary accent: action, presence of others, warmth',
    swatches: [
      ['ember-200', '#ffd6c8'],
      ['ember-300', '#ffb199'],
      ['ember-400', '#ff8a68'],
      ['ember-500', '#ff6b4a'],
      ['ember-600', '#e9532f'],
      ['ember-700', '#c23f1f'],
    ],
  },
  {
    name: 'Tide',
    role: 'Secondary accent: live, online, success',
    swatches: [
      ['tide-200', '#c5f7ee'],
      ['tide-300', '#9af2e0'],
      ['tide-400', '#6fe9d3'],
      ['tide-500', '#57e2c6'],
      ['tide-600', '#2fbfa4'],
      ['tide-700', '#1f8f7c'],
    ],
  },
  {
    name: 'Iris',
    role: 'Focus rings, links, special states',
    swatches: [
      ['iris-200', '#e4daff'],
      ['iris-300', '#d3c2ff'],
      ['iris-400', '#bda4ff'],
      ['iris-500', '#a385ff'],
      ['iris-600', '#8763f0'],
    ],
  },
  {
    name: 'Semantic',
    role: 'Danger, warning, info',
    swatches: [
      ['danger-500', '#ff5c6c'],
      ['danger-400', '#ff8b96'],
      ['warning-500', '#ffc24b'],
      ['info-500', '#77b7ff'],
    ],
  },
];

const TYPE_SPECIMENS: Array<{ label: string; className: string; sample: string }> = [
  {
    label: 'Display 6xl · Fraunces 560',
    className: 'font-display text-6xl text-cream-50',
    sample: 'Hello, stranger.',
  },
  {
    label: 'Display 4xl · Fraunces 560',
    className: 'font-display text-4xl text-cream-50',
    sample: 'Stay for the people.',
  },
  {
    label: 'Heading 2xl · Fraunces 560',
    className: 'font-display text-2xl text-cream-100',
    sample: 'Sunday Film Club',
  },
  {
    label: 'Title xl · Fraunces 560',
    className: 'font-display text-xl text-cream-100',
    sample: 'Rooms you can drop into',
  },
  {
    label: 'Body lg · Instrument Sans 400',
    className: 'font-sans text-lg text-cream-200',
    sample: 'One-to-one video with text chat while you talk.',
  },
  {
    label: 'Body base · Instrument Sans 400',
    className: 'font-sans text-base text-cream-300',
    sample: 'Pick the camera and mic you want before you appear.',
  },
  {
    label: 'Caption sm · Instrument Sans 500',
    className: 'font-sans text-sm font-medium text-cream-400',
    sample: 'Last seen just now',
  },
  {
    label: 'Overline 2xs · Instrument Sans 600',
    className: 'inline-block text-2xs font-semibold tracking-[0.12em] text-ember-400 uppercase',
    sample: 'Interface preview',
  },
  {
    label: 'Mono sm · JetBrains Mono',
    className: 'font-mono text-sm text-cream-300',
    sample: '04:12 · api/v1/health · 200 OK',
  },
];

const SPACING = [1, 2, 3, 4, 5, 6, 8, 10, 12, 16].map((step) => ({ step, px: step * 4 }));
const RADII = [
  ['xs', 'rounded-xs', '6px'],
  ['sm', 'rounded-sm', '10px'],
  ['md', 'rounded-md', '14px'],
  ['lg', 'rounded-lg', '20px'],
  ['xl', 'rounded-xl', '28px'],
  ['full', 'rounded-full', '9999px'],
] as const;

const SAMPLE_MESSAGES_INITIAL: ChatMessageData[] = [
  {
    id: 'm1',
    author: 'Mira',
    body: 'That was a great chat earlier. Sending you the film list!',
    timestamp: '13:00',
  },
  {
    id: 'm2',
    author: 'You',
    body: 'Please do. I still cannot believe you had not seen it.',
    timestamp: '13:02',
    isOwn: true,
  },
  { id: 'm3', author: 'system', body: 'You are now friends.', timestamp: '13:02', kind: 'system' },
];

function StyleGuideContent() {
  const { toast } = useToast();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('mira!');
  const [messages, setMessages] = useState<ChatMessageData[]>(SAMPLE_MESSAGES_INITIAL);
  const [email, setEmail] = useState('');
  const [bio, setBio] = useState('');
  const [visibility, setVisibility] = useState('members');
  const [menuValue, setMenuValue] = useState('No action yet');

  const sendMessage = (body: string) => {
    setMessages((current) => [
      ...current,
      {
        id: `local-${current.length + 1}`,
        author: 'You',
        body,
        timestamp: new Date().toISOString(),
        isOwn: true,
      },
    ]);
  };

  return (
    <div className="min-h-dvh bg-ink-950">
      <NavBar
        links={[
          { label: 'Home', href: '/' },
          { label: 'Brand', href: '#brand' },
          { label: 'Color', href: '#color' },
          { label: 'Type', href: '#type' },
          { label: 'Foundations', href: '#foundations' },
          { label: 'Controls', href: '#controls' },
          { label: 'Overlays', href: '#overlays' },
          { label: 'Social', href: '#social' },
          { label: 'States', href: '#states' },
        ]}
        actions={<Badge tone="iris">Nocturne · v0.1</Badge>}
      />

      <main className="mx-auto w-full max-w-6xl px-4 pb-24 sm:px-6">
        <header className="bg-aurora -mx-4 mt-6 rounded-xl px-6 py-12 sm:-mx-6 sm:px-10">
          <p className="text-xs font-medium tracking-[0.12em] text-ember-400 uppercase">
            Style guide
          </p>
          <h1 className="mt-3 max-w-3xl text-4xl text-cream-50 sm:text-5xl">
            The Kismet design system: <span className="text-ember-400 italic">Nocturne</span>
          </h1>
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-cream-300">
            Dark-first, editorial and calm. Fraunces gives warmth to moments that matter; Instrument
            Sans keeps conversation and controls out of the way. Every component on this page is
            live, exported from <code className="font-mono text-cream-200">@kismet/ui</code> and
            covered by tests.
          </p>
          <div className="mt-6 flex flex-wrap gap-2">
            <Badge tone="ember">Ember · action</Badge>
            <Badge tone="tide">Tide · live</Badge>
            <Badge tone="iris">Iris · focus</Badge>
            <Badge>Ink + Cream · surfaces & text</Badge>
          </div>
        </header>

        {/* ------------------------------------------------------------- Brand */}
        <Section
          id="brand"
          eyebrow="01 · Brand"
          title="The Crossing"
          description="The mark is a K whose two arms meet at a spark: two paths crossing, one conversation starting. Ivory stem (the self), Ember arm (warmth), Tide arm (attention). It reads from 16px favicon to billboard."
        >
          <div className="grid gap-4 md:grid-cols-3">
            <Panel className="flex flex-col items-center justify-center gap-4 p-8">
              <KismetLogo size={48} />
              <p className="text-xs text-cream-500">Primary lockup (dark)</p>
            </Panel>
            <Panel className="flex items-center justify-center gap-6 bg-cream-50 p-8">
              <KismetMark size={48} />
              <KismetWordmark className="text-ink-900" />
              <span className="sr-only">Kismet on light background</span>
            </Panel>
            <Panel className="flex items-center justify-center gap-6 p-8">
              {[16, 24, 32, 48].map((size) => (
                <KismetMark key={size} size={size} title="" />
              ))}
            </Panel>
          </div>
          <div className="mt-6 grid gap-4 text-sm text-cream-400 sm:grid-cols-3">
            <p>
              <strong className="font-medium text-cream-200">Voice.</strong> Warm, direct, a little
              playful. Never pushy, never engagement-bait. We say what Kismet does and we do not
              pretend it is magic.
            </p>
            <p>
              <strong className="font-medium text-cream-200">Tagline.</strong> “Meet someone new.
              Stay for the people.” Use it on first contact only; let the product speak after that.
            </p>
            <p>
              <strong className="font-medium text-cream-200">Files.</strong> Logo, wordmark, favicon
              and app icons live in <code className="font-mono">brand/</code>; regenerate PNGs with{' '}
              <code className="font-mono">npm run brand:assets</code>.
            </p>
          </div>
        </Section>

        {/* ------------------------------------------------------------- Color */}
        <Section
          id="color"
          eyebrow="02 · Color"
          title="Ink, Cream, Ember, Tide, Iris"
          description="A near-black aubergine canvas so video is the brightest thing on screen. Ember is reserved for the next action and for people; Tide marks what is live or healthy; Iris owns focus."
        >
          <div className="grid gap-8 md:grid-cols-2">
            {COLOR_GROUPS.map((group) => (
              <div key={group.name}>
                <Subheading>
                  {group.name} — {group.role}
                </Subheading>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {group.swatches.map(([name, hex]) => (
                    <div
                      key={name}
                      className="overflow-hidden rounded-md border border-white/10 bg-ink-900"
                    >
                      <div
                        className="h-14 border-b border-white/5"
                        style={{ backgroundColor: hex }}
                      />
                      <div className="px-3 py-2">
                        <p className="text-xs font-medium text-cream-200">{name}</p>
                        <p className="font-mono text-2xs text-cream-500">{hex}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <div className="mt-8 grid gap-4 md:grid-cols-2">
            <div className="bg-aurora flex h-32 items-end rounded-lg border border-white/10 p-4">
              <p className="text-xs text-cream-300">
                <code className="font-mono">bg-aurora</code> — hero backdrop only, low alpha
              </p>
            </div>
            <div className="flex h-32 items-end justify-between gap-4 rounded-lg border border-white/10 bg-ink-950 p-4">
              <p className="self-center text-sm text-cream-400">
                All text pairs meet WCAG AA on their intended surface.
              </p>
              <Button size="sm">Primary action</Button>
            </div>
          </div>
        </Section>

        {/* -------------------------------------------------------------- Type */}
        <Section
          id="type"
          eyebrow="03 · Typography"
          title="Fraunces × Instrument Sans × JetBrains Mono"
          description="Fraunces (variable, soft serif) for display and names: editorial, human, a little unexpected in a video product. Instrument Sans for UI and chat. JetBrains Mono for timers, codes and timestamps. All self-hosted, no external font requests."
        >
          <div className="divide-y divide-white/10 border-y border-white/10">
            {TYPE_SPECIMENS.map((specimen) => (
              <div
                key={specimen.label}
                className="grid gap-2 py-6 md:grid-cols-[200px_1fr] md:items-baseline"
              >
                <p className="font-mono text-2xs text-cream-500">{specimen.label}</p>
                <p className={specimen.className}>{specimen.sample}</p>
              </div>
            ))}
          </div>
        </Section>

        {/* ------------------------------------------------------- Foundations */}
        <Section
          id="foundations"
          eyebrow="04 · Spacing, shape, motion"
          title="A 4px rhythm and quiet motion"
          description="Spacing steps are multiples of 4px. Corners get rounder as surfaces get bigger. Motion is quick and confident: 150ms for controls, 200–420ms for entrances, and everything respects prefers-reduced-motion."
        >
          <div className="grid gap-10 lg:grid-cols-2">
            <div>
              <Subheading>Spacing scale</Subheading>
              <ul className="space-y-2">
                {SPACING.map(({ step, px }) => (
                  <li key={step} className="flex items-center gap-3 text-xs text-cream-400">
                    <span className="w-16 font-mono text-cream-500">
                      {step} · {px}px
                    </span>
                    <span className="h-2.5 rounded-full bg-ember-500/70" style={{ width: px }} />
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <Subheading>Radius & elevation</Subheading>
              <div className="flex flex-wrap gap-4">
                {RADII.map(([name, className, size]) => (
                  <div key={name} className="text-center">
                    <div className={`size-16 border border-white/10 bg-ink-800 ${className}`} />
                    <p className="mt-2 text-xs text-cream-300">{name}</p>
                    <p className="font-mono text-2xs text-cream-500">{size}</p>
                  </div>
                ))}
              </div>
              <div className="mt-6 grid grid-cols-3 gap-3">
                <div className="rounded-md border border-white/10 bg-ink-850 p-4 text-xs text-cream-300 shadow-lift">
                  shadow-lift
                </div>
                <div className="rounded-md border border-white/10 bg-ink-800 p-4 text-xs text-cream-300 shadow-pop">
                  shadow-pop
                </div>
                <div className="rounded-md bg-ember-500 p-4 text-xs font-semibold text-ink-950 shadow-ember">
                  shadow-ember
                </div>
              </div>
              <Subheading>
                <span className="mt-8 block">Motion</span>
              </Subheading>
              <div className="flex flex-wrap gap-2">
                {['animate-fade-up', 'animate-pop-in', 'animate-slide-in-right'].map((name) => (
                  <span
                    key={name}
                    className={`rounded-full border border-white/10 bg-ink-800 px-3 py-1.5 font-mono text-2xs text-cream-300 ${name}`}
                  >
                    {name}
                  </span>
                ))}
              </div>
              <p className="mt-3 text-xs text-cream-500">
                Easing: <code className="font-mono">standard</code> (0.2, 0, 0, 1),{' '}
                <code className="font-mono">entrance</code> (0.16, 1, 0.3, 1). Breakpoints: xs 480,
                sm 640, md 768, lg 1024, xl 1280.
              </p>
            </div>
          </div>
        </Section>

        {/* ---------------------------------------------------------- Controls */}
        <Section
          id="controls"
          eyebrow="05 · Buttons & inputs"
          title="Controls that stay out of the way"
          description="One primary action per view. Labels are always visible (no placeholder-only fields). Errors sit below the field and are announced to screen readers."
        >
          <div className="grid gap-10 lg:grid-cols-2">
            <div>
              <Subheading>Buttons</Subheading>
              <div className="flex flex-wrap items-center gap-3">
                <Button>Primary</Button>
                <Button variant="secondary">Secondary</Button>
                <Button variant="live">Join room</Button>
                <Button variant="ghost">Ghost</Button>
                <Button variant="danger">End match</Button>
                <Button disabled>Disabled</Button>
                <Button loading>Saving</Button>
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <Button size="sm" leftIcon={<UserPlus className="size-3.5" aria-hidden="true" />}>
                  Add friend
                </Button>
                <Button
                  size="md"
                  variant="secondary"
                  leftIcon={<Flag className="size-4" aria-hidden="true" />}
                >
                  Report
                </Button>
                <Button size="lg">Start matching</Button>
              </div>
            </div>
            <div className="grid gap-5">
              <Subheading>Inputs</Subheading>
              <Input
                label="Display name"
                placeholder="How people will see you"
                hint="2–40 characters. You can change this later."
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                leadingIcon={<Search className="size-4" aria-hidden="true" />}
              />
              <Input
                label="Username"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                error="Use lowercase letters, numbers or underscores only"
                hint="kismet.example/u/username"
              />
              <Input
                label="Email"
                type="email"
                placeholder="you@example.com"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
              <Input label="Disabled field" value="Not editable" disabled readOnly />
              <div className="grid gap-5 sm:grid-cols-2">
                <Select
                  label="Profile visibility"
                  value={visibility}
                  onChange={(event) => setVisibility(event.target.value)}
                >
                  <option value="public">Public</option>
                  <option value="members">Members only</option>
                  <option value="friends">Friends only</option>
                  <option value="private">Only me</option>
                </Select>
                <Textarea
                  label="Bio"
                  placeholder="A line or two about you"
                  hint="Up to 280 characters."
                  value={bio}
                  onChange={(event) => setBio(event.target.value)}
                />
              </div>
            </div>
          </div>
        </Section>

        {/* ---------------------------------------------------------- Overlays */}
        <Section
          id="overlays"
          eyebrow="06 · Overlays"
          title="Dialogs, menus and toasts"
          description="Dialogs trap focus, close on Escape and restore focus to the trigger. Menus support arrow keys. Toasts are polite live regions, stack bottom-right and auto-dismiss."
        >
          <div className="grid gap-8 md:grid-cols-3">
            <Panel className="p-6">
              <Subheading>Dialog</Subheading>
              <p className="mb-4 text-sm text-cream-400">
                Used for confirmations and focused tasks. Never for navigation.
              </p>
              <Button onClick={() => setDialogOpen(true)}>Open dialog</Button>
              <Dialog
                open={dialogOpen}
                onOpenChange={setDialogOpen}
                title="Leave this room?"
                description="You can rejoin from the Rooms page while it is still live."
                footer={
                  <>
                    <Button variant="ghost" onClick={() => setDialogOpen(false)}>
                      Stay
                    </Button>
                    <Button
                      variant="danger"
                      onClick={() => {
                        setDialogOpen(false);
                        toast({ title: 'You left the room', variant: 'info' });
                      }}
                    >
                      Leave room
                    </Button>
                  </>
                }
              >
                <p>Leaving frees your seat for someone on the waitlist.</p>
              </Dialog>
            </Panel>

            <Panel className="p-6">
              <Subheading>Menu</Subheading>
              <p className="mb-4 text-sm text-cream-400">
                Overflow actions on a profile or message. Dangerous actions are marked in red.
              </p>
              <div className="flex items-center gap-3">
                <Menu
                  label="Profile actions"
                  trigger={<MoreHorizontal className="size-4" aria-hidden="true" />}
                  items={[
                    {
                      id: 'profile',
                      label: 'View profile',
                      onSelect: () => setMenuValue('View profile'),
                    },
                    {
                      id: 'mute',
                      label: 'Mute notifications',
                      onSelect: () => setMenuValue('Muted'),
                    },
                    {
                      id: 'block',
                      label: 'Block',
                      danger: true,
                      onSelect: () => setMenuValue('Blocked'),
                    },
                    { id: 'soon', label: 'Coming soon', disabled: true },
                  ]}
                />
                <span className="text-sm text-cream-400" aria-live="polite">
                  {menuValue}
                </span>
              </div>
            </Panel>

            <Panel className="p-6">
              <Subheading>Toasts</Subheading>
              <p className="mb-4 text-sm text-cream-400">
                Short confirmations for actions that already succeeded. Errors stay until dismissed
                or fixed.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    toast({
                      title: 'Friend request sent',
                      description: 'Mira will see it right away.',
                      variant: 'success',
                    })
                  }
                >
                  Success toast
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => toast({ title: 'New message from Noah', variant: 'info' })}
                >
                  Info toast
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    toast({
                      title: 'Connection lost',
                      description: 'Trying to reconnect. Your camera is still off.',
                      variant: 'danger',
                      durationMs: 0,
                    })
                  }
                >
                  Error toast
                </Button>
              </div>
            </Panel>
          </div>
        </Section>

        {/* ------------------------------------------------------ Social + video */}
        <Section
          id="social"
          eyebrow="07 · Social & video"
          title="Profile, video and chat components"
          description="The pieces every Kismet screen is assembled from. VideoTile is presentation only; the WebRTC layer owns streams and peers, so these states are exactly what the call UI renders."
        >
          <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
            <div>
              <Subheading>Profile</Subheading>
              <ProfileCard
                displayName="Mira Lane"
                username="mira"
                bio="Film club regular. Always looking for a new record shop."
                presence="online"
                country="Portugal"
                languages={['English', 'Spanish']}
                interests={['Film', 'Music', 'Cooking']}
                joinedLabel="Joined January 2026"
                friendship="friend"
                actions={<Button size="sm">Message</Button>}
                onReport={() => toast({ title: 'Report flow opens in Phase 7', variant: 'info' })}
                onBlock={() => toast({ title: 'Block flow opens in Phase 7', variant: 'info' })}
              />
            </div>

            <div>
              <Subheading>Video tiles</Subheading>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                <VideoTile name="Idle" state="idle" />
                <VideoTile
                  name="Mira"
                  state="live"
                  cameraOff
                  speaking
                  quality="good"
                  elapsedLabel="04:12"
                />
                <VideoTile name="Noah" state="connecting" />
                <VideoTile name="You" state="live" cameraOff mirrored micMuted quality="fair" />
                <VideoTile name="Kai" state="reconnecting" quality="poor" />
                <VideoTile name="Previous" state="ended" />
                <VideoTile name="Next person" state="error" />
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-4 text-xs text-cream-400">
                <span className="inline-flex items-center gap-2">
                  <PresenceDot status="online" withLabel />
                </span>
                <span className="inline-flex items-center gap-2">
                  <PresenceDot status="away" withLabel />
                </span>
                <span className="inline-flex items-center gap-2">
                  <PresenceDot status="busy" withLabel />
                </span>
                <span className="inline-flex items-center gap-2">
                  <PresenceDot status="offline" withLabel />
                </span>
                <span className="inline-flex items-center gap-3">
                  <Avatar name="Mira Lane" size="sm" />
                  <Avatar name="Noah Kim" size="sm" />
                  <Avatar name="Kai Sato" size="sm" />
                  <Avatar name="Mira Lane" size="lg" presence="online" />
                </span>
              </div>

              <div className="mt-8 max-w-md">
                <Subheading>Chat</Subheading>
                <ChatPanel
                  title="Chat with Mira"
                  messages={messages}
                  typingLabel={
                    messages.length === SAMPLE_MESSAGES_INITIAL.length ? undefined : null
                  }
                  onSend={sendMessage}
                />
                <p className="mt-2 text-xs text-cream-500">
                  Type a message and press Enter. This demo keeps messages in local component state.
                </p>
              </div>
            </div>
          </div>
        </Section>

        {/* ------------------------------------------------------------ States */}
        <Section
          id="states"
          eyebrow="08 · Loading, empty, error"
          title="Every screen has four states"
          description="Design the waiting, the nothing-yet and the broken. These primitives keep those moments consistent and honest."
        >
          <div className="grid gap-6 lg:grid-cols-2">
            <Panel className="p-6">
              <Subheading>Loading</Subheading>
              <div className="flex items-center gap-6">
                <Spinner size="sm" />
                <Spinner />
                <Spinner size="lg" />
                <span className="text-sm text-cream-400">Spinners</span>
              </div>
              <div className="mt-6 space-y-3">
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="h-4 w-1/2" />
                <Skeleton className="h-24 w-full rounded-md" />
              </div>
              <LoadingState label="Finding someone new…" />
            </Panel>
            <div className="grid gap-6">
              <EmptyState
                title="No friends yet"
                description="When you and someone both choose to stay in touch after a match, they will show up here."
                action={<Button size="sm">Start matching</Button>}
              />
              <ErrorState
                title="We could not load your messages"
                description="The messaging service did not answer. Your messages are safe."
                onRetry={() => toast({ title: 'Retrying…', variant: 'info' })}
              />
            </div>
          </div>
        </Section>
      </main>

      <footer className="border-t border-white/10 py-8">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-4 px-4 sm:px-6">
          <KismetLogo size={26} />
          <p className="text-xs text-cream-500">
            Nocturne design system · tokens in{' '}
            <code className="font-mono">packages/ui/src/styles/kismet.css</code>
          </p>
          <Link to="/" className="text-sm text-cream-300 transition-colors hover:text-cream-50">
            ← Back to home
          </Link>
        </div>
      </footer>
    </div>
  );
}

export function StyleGuide() {
  return (
    <ToastProvider>
      <StyleGuideContent />
    </ToastProvider>
  );
}
