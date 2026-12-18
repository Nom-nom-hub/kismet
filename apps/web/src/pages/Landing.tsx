import {
  ArrowRight,
  CalendarClock,
  Compass,
  Globe,
  HeartHandshake,
  Languages,
  MessageCircle,
  MonitorSmartphone,
  ShieldCheck,
  Sparkles,
  Users,
  Video,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { ADULT_AGE_YEARS, BRAND } from '@kismet/shared';
import { Badge, ChatPanel, NavBar, Panel, VideoTile, type ChatMessageData } from '@kismet/ui';
import { SiteFooter } from '../components/SiteFooter';

const PREVIEW_MESSAGES: ChatMessageData[] = [
  {
    id: 'p1',
    author: 'Mira',
    body: 'Your record shop recommendation was perfect.',
    timestamp: '2026-01-10T13:00:00Z',
  },
  {
    id: 'p2',
    author: 'You',
    body: 'Told you! Same time next week?',
    timestamp: '2026-01-10T13:01:00Z',
    isOwn: true,
  },
];

const STEPS = [
  {
    number: '01',
    title: 'Drop in',
    body: 'Open Kismet in a browser tab. Check your camera and mic, pick random, an interest or a language, and go.',
  },
  {
    number: '02',
    title: 'Meet someone',
    body: 'One-to-one video with text chat while you talk. Skip whenever you like, or add the people you click with.',
  },
  {
    number: '03',
    title: 'Stay for the people',
    body: 'Friends, messages, scheduled events and rooms that keep a good conversation going after the first hello.',
  },
];

const ROOM_EXAMPLES = [
  {
    name: 'Sunday Film Club',
    community: 'Slow Mornings',
    when: 'Sunday · 18:00',
    seats: '20 seats',
    tag: 'Film',
  },
  {
    name: 'Language exchange: English × Japanese',
    community: 'Open room',
    when: 'Tonight · 20:30',
    seats: '12 seats',
    tag: 'Languages',
  },
  {
    name: 'Listening bar: new finds',
    community: 'Vinyl & Quiet',
    when: 'Friday · 21:00',
    seats: '30 seats',
    tag: 'Music',
  },
];

export function Landing() {
  return (
    <div className="min-h-dvh bg-ink-950">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>
      <NavBar
        links={[
          { label: 'How it works', href: '#how' },
          { label: 'The call', href: '#call' },
          { label: 'Rooms', href: '#rooms' },
          { label: 'Safety', href: '#safety' },
          { label: 'Style guide', href: '/styleguide' },
        ]}
        actions={
          <Badge tone="ember" className="hidden md:inline-flex">
            Open beta · Built in the open
          </Badge>
        }
      />

      <main id="main-content" tabIndex={-1} className="outline-none">
        {/* ---------------------------------------------------------------- Hero */}
        <section className="bg-aurora relative overflow-hidden">
          <div
            className="bg-grid-faint pointer-events-none absolute inset-0 opacity-60 [mask-image:linear-gradient(to_bottom,black,transparent_85%)]"
            aria-hidden="true"
          />
          <div className="relative mx-auto grid w-full max-w-6xl gap-14 px-4 pt-16 pb-20 sm:px-6 lg:grid-cols-[1.05fr_0.95fr] lg:items-center lg:pt-24 lg:pb-28">
            <div className="animate-fade-up">
              <p className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-cream-300">
                <Sparkles className="size-3.5 text-ember-400" aria-hidden="true" />A social video
                network, built in the open
              </p>
              <h1 className="mt-6 text-5xl text-cream-50 sm:text-6xl lg:text-7xl">
                Meet someone new.
                <span className="mt-1 block font-display font-medium text-ember-400 italic">
                  Stay for the people.
                </span>
              </h1>
              <p className="mt-6 max-w-xl text-lg leading-relaxed text-cream-300">
                Kismet starts with a spontaneous face-to-face conversation in your browser and grows
                into the friends, rooms and communities you keep. No downloads. No silent recording.
                No tricks to keep you scrolling.
              </p>
              <div className="mt-9 flex flex-wrap items-center gap-3">
                <Link
                  to="/styleguide"
                  className="inline-flex h-12 items-center gap-2 rounded-full bg-ember-500 px-6 text-base font-semibold text-ink-950 shadow-ember transition-[transform,background-color] duration-150 ease-standard hover:bg-ember-400 active:scale-[0.97]"
                >
                  Explore the design system
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Link>
                <a
                  href="#how"
                  className="inline-flex h-12 items-center gap-2 rounded-full border border-white/10 bg-ink-700 px-6 text-base text-cream-100 transition-colors hover:border-white/20 hover:bg-ink-600"
                >
                  See how it works
                </a>
              </div>
              <dl className="mt-10 grid max-w-lg grid-cols-3 gap-4 border-t border-white/10 pt-6">
                {[
                  ['1:1 video', 'in the browser'],
                  ['Interest + language', 'matching'],
                  ['18+', 'adult-only launch'],
                ].map(([value, label]) => (
                  <div key={value}>
                    <dt className="font-display text-xl text-cream-50">{value}</dt>
                    <dd className="mt-0.5 text-xs text-cream-400">{label}</dd>
                  </div>
                ))}
              </dl>
            </div>

            <div className="relative animate-fade-up [animation-delay:120ms]">
              <Panel tone="raised" className="p-4 sm:p-5">
                <div className="mb-3 flex items-center justify-between">
                  <p className="text-xs font-medium tracking-[0.08em] text-cream-400 uppercase">
                    Interface preview
                  </p>
                  <Badge tone="tide">Design system</Badge>
                </div>
                <VideoTile
                  name="Mira"
                  state="live"
                  cameraOff
                  quality="good"
                  elapsedLabel="04:12"
                  speaking
                />
                <div className="mt-3 grid grid-cols-[0.8fr_1.2fr] gap-3">
                  <VideoTile name="You" state="live" cameraOff mirrored micMuted={false} />
                  <ChatPanel
                    title="Chat with Mira"
                    messages={PREVIEW_MESSAGES}
                    className="min-w-0"
                  />
                </div>
              </Panel>
              <p className="mt-3 text-center text-xs text-cream-500">
                Live components from <code className="font-mono">@kismet/ui</code>, not a
                screenshot.
              </p>
            </div>
          </div>
        </section>

        {/* ------------------------------------------------------------- How it works */}
        <section id="how" className="mx-auto w-full max-w-6xl scroll-mt-20 px-4 py-20 sm:px-6">
          <div className="max-w-2xl">
            <p className="text-xs font-medium tracking-[0.12em] text-ember-400 uppercase">
              How a Kismet evening works
            </p>
            <h2 className="mt-3 text-3xl text-cream-50 sm:text-4xl">
              One click to a conversation. Real reasons to stay.
            </h2>
          </div>
          <ol className="mt-12 grid gap-px overflow-hidden rounded-xl border border-white/10 bg-white/10 md:grid-cols-3">
            {STEPS.map((step) => (
              <li key={step.number} className="bg-ink-900 p-7">
                <p className="font-mono text-sm text-ember-400">{step.number}</p>
                <h3 className="mt-4 text-2xl text-cream-50">{step.title}</h3>
                <p className="mt-3 text-sm leading-relaxed text-cream-400">{step.body}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* -------------------------------------------------------------- The call */}
        <section id="call" className="scroll-mt-20 border-y border-white/10 bg-ink-900/60">
          <div className="mx-auto grid w-full max-w-6xl gap-12 px-4 py-20 sm:px-6 lg:grid-cols-2 lg:items-center">
            <div>
              <p className="text-xs font-medium tracking-[0.12em] text-tide-400 uppercase">
                Built for the call
              </p>
              <h2 className="mt-3 text-3xl text-cream-50 sm:text-4xl">
                Video that behaves like a good host.
              </h2>
              <p className="mt-4 max-w-lg text-base leading-relaxed text-cream-300">
                Every call starts with a camera and microphone preview. Switch devices mid-call, see
                your connection quality, and recover from a dropped network without losing the room.
              </p>
              <ul className="mt-8 grid gap-5 sm:grid-cols-2">
                {[
                  {
                    icon: <Video className="size-4" aria-hidden="true" />,
                    title: 'Preview before you appear',
                    body: 'Pick the camera and mic you want. Nothing is shared until you press start.',
                  },
                  {
                    icon: <MonitorSmartphone className="size-4" aria-hidden="true" />,
                    title: 'Switch devices mid-call',
                    body: 'Move from laptop to headset without dropping the conversation.',
                  },
                  {
                    icon: <MessageCircle className="size-4" aria-hidden="true" />,
                    title: 'Chat alongside video',
                    body: 'Send links and say the thing you forgot while you keep talking.',
                  },
                  {
                    icon: <Languages className="size-4" aria-hidden="true" />,
                    title: 'Match on what matters',
                    body: 'Choose random, shared interests, a language or your region.',
                  },
                ].map((feature) => (
                  <li key={feature.title} className="flex gap-3">
                    <span className="mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-full border border-white/10 bg-ink-800 text-ember-400">
                      {feature.icon}
                    </span>
                    <div>
                      <h3 className="font-sans text-sm font-semibold tracking-normal text-cream-100">
                        {feature.title}
                      </h3>
                      <p className="mt-1 text-sm leading-relaxed text-cream-400">{feature.body}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <VideoTile
                name="Mira"
                state="live"
                cameraOff
                speaking
                quality="good"
                elapsedLabel="04:12"
                className="sm:col-span-2"
              />
              <VideoTile name="You" state="live" cameraOff mirrored micMuted quality="good" />
              <VideoTile name="Next person" state="connecting" />
            </div>
          </div>
        </section>

        {/* ---------------------------------------------------------------- Rooms */}
        <section id="rooms" className="mx-auto w-full max-w-6xl scroll-mt-20 px-4 py-20 sm:px-6">
          <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
            <div className="max-w-2xl">
              <p className="text-xs font-medium tracking-[0.12em] text-iris-300 uppercase">
                Rooms, events and communities
              </p>
              <h2 className="mt-3 text-3xl text-cream-50 sm:text-4xl">
                Small rooms with a reason to be there.
              </h2>
              <p className="mt-4 text-base leading-relaxed text-cream-300">
                Public, private or invite-only rooms run on a real SFU, not a mesh that melts at
                five people. Communities schedule events, host their own rooms and set the tone.
              </p>
            </div>
            <Badge tone="neutral" icon={<CalendarClock className="size-3" />}>
              Example lineup
            </Badge>
          </div>

          <ul className="mt-10 divide-y divide-white/10 border-y border-white/10">
            {ROOM_EXAMPLES.map((room) => (
              <li
                key={room.name}
                className="grid gap-3 py-5 sm:grid-cols-[1fr_auto] sm:items-center"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-display text-xl tracking-[-0.02em] text-cream-50">
                      {room.name}
                    </h3>
                    <Badge tone="ember">{room.tag}</Badge>
                  </div>
                  <p className="mt-1 text-sm text-cream-400">
                    {room.community} · {room.seats}
                  </p>
                </div>
                <p className="inline-flex items-center gap-2 text-sm text-cream-300">
                  <Users className="size-4 text-tide-400" aria-hidden="true" />
                  {room.when}
                </p>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-xs text-cream-500">
            Illustrative examples of the room format. Room creation and group video arrive in Phase
            6.
          </p>
        </section>

        {/* --------------------------------------------------------------- Safety */}
        <section id="safety" className="scroll-mt-20 border-t border-white/10 bg-ink-900/60">
          <div className="mx-auto grid w-full max-w-6xl gap-10 px-4 py-20 sm:px-6 lg:grid-cols-[0.9fr_1.1fr]">
            <div>
              <p className="text-xs font-medium tracking-[0.12em] text-tide-400 uppercase">
                Trust and safety
              </p>
              <h2 className="mt-3 text-3xl text-cream-50 sm:text-4xl">
                Safety is part of the product, not a policy page.
              </h2>
              <p className="mt-4 max-w-md text-base leading-relaxed text-cream-300">
                Kismet launches for adults only ({ADULT_AGE_YEARS}+). We treat safety as a design
                constraint: every encounter can be ended, blocked and reported in a couple of taps,
                and every report can reach a human.
              </p>
            </div>
            <ul className="grid gap-4 sm:grid-cols-2">
              {[
                {
                  icon: <ShieldCheck className="size-4" aria-hidden="true" />,
                  title: 'No silent recording',
                  body: 'Kismet never records video or audio. Reports carry context and text, not hidden captures.',
                },
                {
                  icon: <HeartHandshake className="size-4" aria-hidden="true" />,
                  title: 'Human moderation',
                  body: 'Automated signals can flag, but people decide. Every action is logged and reviewable.',
                },
                {
                  icon: <Compass className="size-4" aria-hidden="true" />,
                  title: 'Blocks everywhere',
                  body: 'A block follows the person across matching, messages, rooms and discovery.',
                },
                {
                  icon: <Globe className="size-4" aria-hidden="true" />,
                  title: 'Built for stronger age checks',
                  body: 'Self-declared birth dates are not proof of age. The age assurance boundary is ready for a real provider.',
                },
              ].map((item) => (
                <li key={item.title} className="rounded-lg border border-white/10 bg-ink-850 p-5">
                  <span className="inline-flex size-8 items-center justify-center rounded-full border border-tide-500/30 bg-tide-500/10 text-tide-300">
                    {item.icon}
                  </span>
                  <h3 className="mt-4 font-sans text-sm font-semibold tracking-normal text-cream-100">
                    {item.title}
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-cream-400">{item.body}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* ------------------------------------------------------------------ CTA */}
        <section className="bg-aurora">
          <div className="mx-auto w-full max-w-6xl px-4 py-20 text-center sm:px-6">
            <h2 className="mx-auto max-w-3xl text-4xl text-cream-50 sm:text-5xl">
              The next person you meet is one click away.
            </h2>
            <p className="mx-auto mt-4 max-w-xl text-base text-cream-300">
              {BRAND.name} is being built in phases. Start with the foundation: the brand, the
              design system and the API that everything else stands on.
            </p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <Link
                to="/styleguide"
                className="inline-flex h-12 items-center gap-2 rounded-full bg-ember-500 px-6 text-base font-semibold text-ink-950 shadow-ember transition-[transform,background-color] duration-150 ease-standard hover:bg-ember-400 active:scale-[0.97]"
              >
                Open the style guide
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
              <a
                href="https://github.com/Nom-nom-hub/kismet"
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-12 items-center rounded-full border border-white/10 bg-ink-700 px-6 text-base text-cream-100 transition-colors hover:border-white/20 hover:bg-ink-600"
              >
                View the repository
              </a>
            </div>
            <p className="mt-5 text-xs text-cream-500">
              Accounts open in Phase 2. Adult-only ({ADULT_AGE_YEARS}+) at launch.
            </p>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
