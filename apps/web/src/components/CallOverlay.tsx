import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import {
  Flag,
  Mic,
  MicOff,
  ShieldBan,
  PhoneIncoming,
  PhoneOff,
  SkipForward,
  Video,
  VideoOff,
  X,
} from 'lucide-react';
import { Button, Panel, VideoTile, useToast, type VideoTileState } from '@kismet/ui';
import { apiRequest, isApiError } from '../lib/api';
import { SafetyReportDialog } from './SafetyReportDialog';
import { PromptDeck } from './PromptDeck';
import { useCall } from '../lib/call';
import { useMatch } from '../lib/match-context';
import type { CallPhase } from '../lib/call-engine';

const END_MESSAGES: Record<string, string> = {
  hangup: 'The call ended.',
  rejected: 'The call was declined.',
  cancelled: 'The call was cancelled.',
  no_answer: 'No answer. The call ended.',
  peer_left: 'The other person left the call.',
  session_ended: 'The call ended because a session signed out.',
  session_expired: 'The call ended because a session expired.',
  replaced: 'The call ended.',
  skipped: 'The other person skipped to a new match.',
  expired: 'The match expired and the call ended.',
};

const TILE_STATE: Record<CallPhase, VideoTileState> = {
  idle: 'idle',
  'requesting-media': 'idle',
  incoming: 'idle',
  ringing: 'connecting',
  connecting: 'connecting',
  connected: 'live',
  reconnecting: 'reconnecting',
  ended: 'ended',
  'media-denied': 'error',
  failed: 'error',
};

/**
 * Call UI for 1:1 video calls: incoming ring, waiting, connecting, connected, reconnecting,
 * ended and permission or connection error states. Calls are never recorded.
 */
export function CallOverlay() {
  const {
    state,
    localStream,
    remoteStream,
    devices,
    accept,
    reject,
    cancel,
    hangup,
    dismiss,
    toggleMic,
    toggleCamera,
    switchDevice,
  } = useCall();
  const match = useMatch();
  const { toast } = useToast();
  const [reportOpen, setReportOpen] = useState(false);
  const blockPeer = useMutation({
    mutationFn: (userId: string) =>
      apiRequest('/api/v1/blocks', { method: 'POST', body: { userId } }),
    onSuccess: () => {
      toast({ title: 'Member blocked', variant: 'success' });
      void hangup();
    },
    onError: (error) => {
      toast({
        title: 'Could not block member',
        description: isApiError(error) ? error.message : 'Try again.',
        variant: 'danger',
      });
    },
  });

  if (state.phase === 'idle') return null;
  const isMatchCall = Boolean(match.state.matched && match.state.matched.callId === state.callId);

  const peerName = state.peer?.displayName ?? 'Kismet member';
  const peerUsername = state.peer?.username;
  const peerId = state.peer?.id;
  const tileState = TILE_STATE[state.phase];
  const inCall =
    state.phase === 'connecting' || state.phase === 'connected' || state.phase === 'reconnecting';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-ink-950/95 p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Video call"
      data-testid="call-phase"
      data-phase={state.phase}
      data-call-id={state.callId ?? ''}
    >
      <Panel className="w-full max-w-3xl p-4 sm:p-6">
        {state.phase === 'incoming' ? (
          <div className="flex flex-col items-center gap-4 py-6 text-center">
            <span className="flex size-12 items-center justify-center rounded-full bg-tide-500/15 text-tide-300">
              <PhoneIncoming className="size-6" aria-hidden="true" />
            </span>
            <div>
              <p className="text-xs font-medium tracking-[0.12em] text-ember-400 uppercase">
                Incoming video call
              </p>
              <h2 className="mt-1 text-2xl text-cream-50">{peerName}</h2>
              {peerUsername ? <p className="mt-1 text-sm text-cream-400">@{peerUsername}</p> : null}
            </div>
            <p className="max-w-sm text-sm text-cream-400">
              Your camera and microphone turn on only after you accept. The call is not recorded.
            </p>
            <div className="flex flex-wrap justify-center gap-3">
              <Button
                onClick={() => void accept()}
                leftIcon={<Video className="size-4" aria-hidden="true" />}
              >
                Accept call
              </Button>
              <Button
                variant="secondary"
                onClick={() => void reject()}
                leftIcon={<PhoneOff className="size-4" aria-hidden="true" />}
              >
                Decline call
              </Button>
            </div>
          </div>
        ) : null}

        {state.phase === 'requesting-media' ? (
          <div className="flex flex-col items-center gap-3 py-10 text-center">
            <h2 className="text-xl text-cream-50">Waiting for camera and microphone permission…</h2>
            <p className="max-w-md text-sm text-cream-400">
              Your browser asks for access to your camera and microphone. Choose Allow to continue.
            </p>
          </div>
        ) : null}

        {state.phase === 'ringing' ? (
          <div className="flex flex-col items-center gap-4 py-6 text-center">
            <div className="w-full max-w-md overflow-hidden rounded-lg">
              <VideoTile
                name="You"
                state={localStream ? 'live' : 'connecting'}
                stream={localStream}
                mirrored
                muted
                cameraOff={!state.cameraOn}
              />
            </div>
            <div>
              <p className="text-xs font-medium tracking-[0.12em] text-ember-400 uppercase">
                Calling
              </p>
              <h2 className="mt-1 text-2xl text-cream-50">{peerName}</h2>
              <p className="mt-1 text-sm text-cream-400">Waiting for {peerName} to answer…</p>
            </div>
            <div className="flex flex-wrap justify-center gap-3">
              <Button
                variant="secondary"
                onClick={() => void cancel()}
                leftIcon={<PhoneOff className="size-4" aria-hidden="true" />}
              >
                {isMatchCall ? 'Cancel match' : 'Cancel call'}
              </Button>
              {isMatchCall ? (
                <Button
                  variant="secondary"
                  onClick={() => void match.skip()}
                  data-testid="call-skip"
                  leftIcon={<SkipForward className="size-4" aria-hidden="true" />}
                >
                  Skip
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}

        {inCall ? (
          <div className="flex flex-col gap-4">
            <div data-testid="call-remote">
              <VideoTile
                name={peerName}
                state={tileState}
                stream={state.phase === 'connected' ? remoteStream : null}
                cameraOff={false}
              />
            </div>
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
              <div className="w-full sm:w-48 sm:shrink-0" data-testid="call-local">
                <VideoTile
                  name="You"
                  state={
                    (state.phase === 'reconnecting' ? 'reconnecting' : 'live') as VideoTileState
                  }
                  stream={localStream}
                  mirrored
                  muted
                  micMuted={!state.micOn}
                  cameraOff={!state.cameraOn}
                />
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-3">
                <div>
                  <p className="text-xs font-medium tracking-[0.12em] text-ember-400 uppercase">
                    {state.phase === 'connected'
                      ? 'Connected'
                      : state.phase === 'reconnecting'
                        ? 'Reconnecting'
                        : 'Connecting'}
                  </p>
                  <h2 className="mt-1 truncate text-xl text-cream-50">{peerName}</h2>
                  {peerUsername ? (
                    <p className="mt-0.5 text-sm text-cream-400">@{peerUsername}</p>
                  ) : null}
                </div>
                <PromptDeck deckSlug="call-icebreakers" title="Need a prompt?" compact />
                {state.notice ? (
                  <p className="rounded-md border border-warning-500/30 bg-warning-500/10 px-3 py-2 text-sm text-warning-200">
                    {state.notice}
                  </p>
                ) : null}
                {match.state.notice && isMatchCall ? (
                  <p
                    className="rounded-md border border-warning-500/30 bg-warning-500/10 px-3 py-2 text-sm text-warning-200"
                    role="status"
                  >
                    {match.state.notice}
                  </p>
                ) : null}
                <div className="grid gap-2 sm:grid-cols-2">
                  <label className="flex flex-col gap-1 text-xs text-cream-400">
                    Camera
                    <select
                      className="rounded-md border border-white/10 bg-ink-900 px-3 py-2 text-sm text-cream-100"
                      aria-label="Camera device"
                      value=""
                      onChange={(event) => {
                        if (event.target.value) void switchDevice('video', event.target.value);
                      }}
                    >
                      <option value="">Default camera</option>
                      {devices.cameras.map((device, index) => (
                        <option key={device.deviceId} value={device.deviceId}>
                          {device.label || `Camera ${index + 1}`}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1 text-xs text-cream-400">
                    Microphone
                    <select
                      className="rounded-md border border-white/10 bg-ink-900 px-3 py-2 text-sm text-cream-100"
                      aria-label="Microphone device"
                      value=""
                      onChange={(event) => {
                        if (event.target.value) void switchDevice('audio', event.target.value);
                      }}
                    >
                      <option value="">Default microphone</option>
                      {devices.microphones.map((device, index) => (
                        <option key={device.deviceId} value={device.deviceId}>
                          {device.label || `Microphone ${index + 1}`}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={toggleMic}
                    aria-label={state.micOn ? 'Mute microphone' : 'Unmute microphone'}
                    leftIcon={
                      state.micOn ? (
                        <Mic className="size-4" aria-hidden="true" />
                      ) : (
                        <MicOff className="size-4" aria-hidden="true" />
                      )
                    }
                  >
                    {state.micOn ? 'Mute' : 'Unmute'}
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={toggleCamera}
                    aria-label={state.cameraOn ? 'Turn camera off' : 'Turn camera on'}
                    leftIcon={
                      state.cameraOn ? (
                        <Video className="size-4" aria-hidden="true" />
                      ) : (
                        <VideoOff className="size-4" aria-hidden="true" />
                      )
                    }
                  >
                    {state.cameraOn ? 'Camera off' : 'Camera on'}
                  </Button>
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => void hangup()}
                    leftIcon={<PhoneOff className="size-4" aria-hidden="true" />}
                  >
                    Hang up
                  </Button>
                  {peerId ? (
                    <>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setReportOpen(true)}
                        leftIcon={<Flag className="size-4" aria-hidden="true" />}
                        data-testid="call-report"
                      >
                        Report
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        loading={blockPeer.isPending}
                        onClick={() => blockPeer.mutate(peerId)}
                        leftIcon={<ShieldBan className="size-4" aria-hidden="true" />}
                        data-testid="call-block"
                      >
                        Block
                      </Button>
                    </>
                  ) : null}
                  {isMatchCall ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void match.skip()}
                      data-testid="call-skip"
                      leftIcon={<SkipForward className="size-4" aria-hidden="true" />}
                    >
                      Skip
                    </Button>
                  ) : null}
                </div>
                <p className="text-xs text-cream-500">
                  Calls are not recorded. Audio and video go directly between the two people, or
                  through a TURN relay when the network needs one.
                </p>
              </div>
            </div>
          </div>
        ) : null}

        {state.phase === 'media-denied' || state.phase === 'failed' ? (
          <div className="flex flex-col items-center gap-3 py-8 text-center">
            <h2 className="text-xl text-cream-50">
              {state.phase === 'media-denied'
                ? 'Camera and microphone access is blocked'
                : 'Call failed'}
            </h2>
            <p className="max-w-md text-sm text-cream-400">{state.error}</p>
            <Button
              variant="secondary"
              onClick={dismiss}
              leftIcon={<X className="size-4" aria-hidden="true" />}
            >
              Close
            </Button>
          </div>
        ) : null}

        {state.phase === 'ended' ? (
          <div className="flex flex-col items-center gap-3 py-8 text-center">
            <h2 className="text-xl text-cream-50">Call ended</h2>
            <p className="max-w-md text-sm text-cream-400">
              {END_MESSAGES[state.endReason ?? ''] ?? 'The call ended.'}
            </p>
            <Button
              variant="secondary"
              onClick={dismiss}
              leftIcon={<X className="size-4" aria-hidden="true" />}
            >
              Close
            </Button>
          </div>
        ) : null}
      </Panel>
      {state.peer?.id ? (
        <SafetyReportDialog
          open={reportOpen}
          onOpenChange={setReportOpen}
          reportedUserId={state.peer.id}
          reportedName={state.peer.displayName}
          contextType="video_match"
          contextId={state.callId ?? undefined}
        />
      ) : null}
    </div>
  );
}
