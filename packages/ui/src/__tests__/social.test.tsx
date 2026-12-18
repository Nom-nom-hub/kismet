import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  ChatComposer,
  ChatPanel,
  NavBar,
  ProfileCard,
  VideoTile,
  type ChatMessageData,
} from '../index';

describe('NavBar', () => {
  it('renders brand, links with aria-current and actions', () => {
    render(
      <NavBar
        links={[
          { label: 'Home', href: '#top', active: true },
          { label: 'Style guide', href: '#/styleguide' },
        ]}
        actions={<button type="button">Sign in</button>}
      />,
    );
    expect(screen.getByRole('link', { name: 'Kismet home' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Style guide' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument();
  });
});

describe('ProfileCard', () => {
  it('shows identity, interests, languages and calls action handlers', async () => {
    const user = userEvent.setup();
    const onReport = vi.fn();
    const onBlock = vi.fn();
    render(
      <ProfileCard
        displayName="Mira Lane"
        username="mira"
        bio="Film club regular."
        presence="online"
        country="Portugal"
        languages={['English', 'Spanish']}
        interests={['Film', 'Music']}
        joinedLabel="Joined January 2026"
        friendship="friend"
        onReport={onReport}
        onBlock={onBlock}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Mira Lane' })).toBeInTheDocument();
    expect(screen.getByText('@mira')).toBeInTheDocument();
    expect(screen.getByText('Friends')).toBeInTheDocument();
    expect(screen.getByText('Film club regular.')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Interests' })).toHaveTextContent('FilmMusic');
    expect(screen.getByText('Spanish')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Report Mira Lane' }));
    await user.click(screen.getByRole('button', { name: 'Block Mira Lane' }));
    expect(onReport).toHaveBeenCalledTimes(1);
    expect(onBlock).toHaveBeenCalledTimes(1);
  });
});

describe('VideoTile', () => {
  it('shows connecting and reconnecting states', () => {
    const { rerender } = render(<VideoTile name="Mira" state="connecting" />);
    expect(screen.getByText('Connecting…')).toBeInTheDocument();
    rerender(<VideoTile name="Mira" state="reconnecting" />);
    expect(screen.getByText('Reconnecting…')).toBeInTheDocument();
  });

  it('shows camera-off initials when live without video', () => {
    render(
      <VideoTile
        name="Mira Lane"
        state="live"
        cameraOff
        micMuted
        quality="good"
        elapsedLabel="02:14"
      />,
    );
    expect(screen.getByText('Camera off')).toBeInTheDocument();
    expect(screen.getByText('Microphone muted')).toBeInTheDocument();
    expect(screen.getByLabelText('Connection quality: Good')).toBeInTheDocument();
    expect(screen.getByText('02:14')).toBeInTheDocument();
  });

  it('renders a muted, mirrored video element when a stream is present', () => {
    const fakeStream = { id: 'stream-1' } as unknown as MediaStream;
    render(<VideoTile name="Mira" state="live" stream={fakeStream} mirrored muted />);
    const video = screen.getByLabelText("Mira's video") as HTMLVideoElement;
    expect(video.tagName).toBe('VIDEO');
    expect(video.muted).toBe(true);
    expect(video.className).toContain('-scale-x-100');
  });

  it('shows ended and error states', () => {
    const { rerender } = render(<VideoTile name="Mira" state="ended" />);
    expect(screen.getByText('Call ended')).toBeInTheDocument();
    rerender(<VideoTile name="Mira" state="error" />);
    expect(screen.getByText('Connection problem')).toBeInTheDocument();
  });
});

describe('ChatComposer', () => {
  it('sends trimmed text on submit and clears the input', async () => {
    const user = userEvent.setup();
    const onSend = vi.fn();
    render(<ChatComposer onSend={onSend} />);
    const input = screen.getByLabelText('Message');
    expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled();

    await user.type(input, '  hello there  ');
    await user.click(screen.getByRole('button', { name: 'Send message' }));
    expect(onSend).toHaveBeenCalledWith('hello there');
    expect(input).toHaveValue('');
  });

  it('sends on Enter but inserts a newline on Shift+Enter', async () => {
    const user = userEvent.setup();
    const onSend = vi.fn();
    render(<ChatComposer onSend={onSend} />);
    const input = screen.getByLabelText('Message');
    await user.type(input, 'line one{Shift>}{Enter}{/Shift}line two');
    expect(onSend).not.toHaveBeenCalled();
    expect(input).toHaveValue('line one\nline two');
    await user.keyboard('{Enter}');
    expect(onSend).toHaveBeenCalledWith('line one\nline two');
  });

  it('does not send whitespace-only messages and respects disabled', async () => {
    const user = userEvent.setup();
    const onSend = vi.fn();
    const { rerender } = render(<ChatComposer onSend={onSend} />);
    await user.type(screen.getByLabelText('Message'), '   {Enter}');
    expect(onSend).not.toHaveBeenCalled();

    rerender(<ChatComposer onSend={onSend} disabled />);
    expect(screen.getByLabelText('Message')).toBeDisabled();
  });
});

describe('ChatPanel', () => {
  const messages: ChatMessageData[] = [
    { id: '1', author: 'Mira', body: 'Hello!', timestamp: '2026-01-10T13:00:00Z' },
    { id: '2', author: 'Noah', body: 'Hi back', timestamp: '2026-01-10T13:01:00Z', isOwn: true },
    {
      id: '3',
      author: 'system',
      body: 'You are now friends.',
      timestamp: '2026-01-10T13:02:00Z',
      kind: 'system',
    },
  ];

  it('renders messages in a live log with typing indicator and composer', async () => {
    const user = userEvent.setup();
    const onSend = vi.fn();
    render(
      <ChatPanel
        title="Chat with Mira"
        messages={messages}
        typingLabel="Mira is typing…"
        onSend={onSend}
      />,
    );
    expect(screen.getByRole('log', { name: 'Chat with Mira messages' })).toBeInTheDocument();
    expect(screen.getByText('Hello!')).toBeInTheDocument();
    expect(screen.getByText('Hi back')).toBeInTheDocument();
    expect(screen.getByText('You are now friends.')).toBeInTheDocument();
    expect(screen.getByText('Mira is typing…')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Message'), 'See you Sunday{Enter}');
    expect(onSend).toHaveBeenCalledWith('See you Sunday');
  });

  it('shows the empty label and read-only note without a handler', () => {
    render(<ChatPanel title="Room chat" messages={[]} disabled />);
    expect(screen.getByText('No messages yet. Say hello.')).toBeInTheDocument();
    expect(screen.getByText('Chat is read-only right now.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Message')).not.toBeInTheDocument();
  });
});
