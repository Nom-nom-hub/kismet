import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import {
  Flag,
  Mic,
  MicOff,
  MoreVertical,
  PhoneOff,
  ShieldBan,
  SkipForward,
  Video,
  VideoOff,
} from 'lucide-react';
import { Avatar, Button, Dialog, Spinner, useToast } from '@kismet/ui';
import { apiRequest, assetUrl, isApiError } from '../lib/api';
import { SafetyReportDialog } from './SafetyReportDialog';
import { PromptDeck } from './PromptDeck';
import { useCall } from '../lib/call';
import { useMatch } from '../lib/match-context';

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

function VideoSurface({
  stream,
  muted = false,
  mirrored = false,
  label,
}: {
  stream: MediaStream | null;
  muted?: boolean;
  mirrored?: boolean;
  label: string;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const element = videoRef.current;
    if (!element) return;
    element.srcObject = stream;
    return () => {
      element.srcObject = null;
    };
  }, [stream]);
  return (
    <video
      ref={videoRef}
      autoPlay
      playsInline
      muted={muted}
      aria-label={label}
      className={`size-full object-cover ${mirrored ? '-scale-x-100' : ''}`}
    />
  );
}

function CallControl({
  label,
  ariaLabel,
  onClick,
  active = false,
  danger = false,
  disabled = false,
  children,
}: {
  label: string;
  ariaLabel: string;
  onClick: () => void;
  active?: boolean;
  danger?: boolean;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="flex shrink-0 flex-col items-center gap-1">
      <button
        type="button"
        onClick={onClick}
        aria-label={ariaLabel}
        aria-pressed={active || undefined}
        disabled={disabled}
        className={`inline-flex size-12 items-center justify-center rounded-full border backdrop-blur-md transition-colors active:scale-95 disabled:opacity-50 ${
          danger
            ? 'border-danger-400/40 bg-danger-500 text-ink-950 hover:bg-danger-400'
            : active
              ? 'border-ember-400/50 bg-ember-500/20 text-ember-200 hover:bg-ember-500/30'
              : 'border-white/15 bg-ink-950/65 text-cream-50 hover:bg-ink-800'
        }`}
      >
        {children}
      </button>
      <span className="text-[11px] leading-none font-medium text-cream-100 drop-shadow-[0_1px_2px_rgb(0_0_0_/_0.8)]">
        {label}
      </span>
    </div>
  );
}

/**
 * Full-screen 1:1 call UI. The remote video fills the screen; one big Next button skips to a
 * new person, with mute, camera and End beside it. Everything else (devices, prompts, report,
 * block) lives in Call options. Calls are never recorded.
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
  const matchPhase = match.state.phase;
  const matchedCallId = match.state.matched?.callId;
  const setMatchNotice = match.setNotice;
  const navigate = useNavigate();
  const { toast } = useToast();
  const [reportOpen, setReportOpen] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [skipping, setSkipping] = useState(false);
  const skippedByMeRef = useRef(false);
  const active = state.phase !== 'idle';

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

  useEffect(() => {
    if (!active) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [active]);

  // After Next requeues the member, close the old call and return to the searching screen.
  useEffect(() => {
    const requeued = matchPhase === 'queued';
    const matchedSomeoneNew = matchPhase === 'matched' && matchedCallId !== state.callId;
    if (
      skippedByMeRef.current &&
      state.phase === 'ended' &&
      state.endReason === 'skipped' &&
      (requeued || matchedSomeoneNew)
    ) {
      skippedByMeRef.current = false;
      setMatchNotice(null);
      dismiss();
      navigate('/match');
    }
  }, [
    state.phase,
    state.endReason,
    state.callId,
    matchPhase,
    matchedCallId,
    setMatchNotice,
    dismiss,
    navigate,
  ]);

  if (state.phase === 'idle') return null;
  const isMatchCall = Boolean(match.state.matched && match.state.matched.callId === state.callId);

  const peerName = state.peer?.displayName ?? 'Kismet member';
  const peerUsername = state.peer?.username;
  const peerId = state.peer?.id;
  const inCall =
    state.phase === 'connecting' || state.phase === 'connected' || state.phase === 'reconnecting';

  const handleNext = async () => {
    if (skipping) return;
    skippedByMeRef.current = true;
    setSkipping(true);
    await match.skip();
    setSkipping(false);
  };

  return (
    <div
      className="fixed inset-x-0 top-0 z-50 flex h-app w-full flex-col overflow-hidden bg-ink-950 text-cream-50"
      role="dialog"
      aria-modal="true"
      aria-label="Video call"
      data-testid="call-phase"
      data-phase={state.phase}
      data-call-id={state.callId ?? ''}
    >
      {state.phase === 'incoming' ? (
        <div className="flex h-full flex-col bg-aurora px-5 pt-[max(1.25rem,env(safe-area-inset-top,0px))] pb-[max(1rem,env(safe-area-inset-bottom,0px))]">
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 overflow-y-auto py-4 text-center">
            <Avatar
              name={peerName}
              src={state.peer?.avatarUrl ? assetUrl(state.peer.avatarUrl) : undefined}
              size="xl"
            />
            <div>
              <p className="text-xs font-medium tracking-[0.12em] text-tide-300 uppercase">
                Incoming video call
              </p>
              <h2 className="mt-1 text-2xl text-cream-50 sm:text-3xl">{peerName}</h2>
              {peerUsername ? <p className="mt-1 text-sm text-cream-400">@{peerUsername}</p> : null}
            </div>
            <p className="max-w-xs text-sm leading-relaxed text-cream-400">
              Your camera and microphone turn on when you accept. Nothing is recorded.
            </p>
          </div>
          <div className="mx-auto flex w-full max-w-xs flex-col gap-2.5">
            <Button
              size="lg"
              className="h-14 w-full text-base"
              onClick={() => void accept()}
              leftIcon={<Video className="size-5" aria-hidden="true" />}
            >
              Accept call
            </Button>
            <Button
              variant="secondary"
              size="lg"
              className="h-14 w-full text-base"
              onClick={() => void reject()}
              leftIcon={<PhoneOff className="size-5" aria-hidden="true" />}
            >
              Decline call
            </Button>
          </div>
        </div>
      ) : null}

      {state.phase === 'requesting-media' ? (
        <div className="flex h-full flex-col items-center justify-center gap-4 px-6 pt-[max(1rem,env(safe-area-inset-top,0px))] pb-[max(1rem,env(safe-area-inset-bottom,0px))] text-center">
          <Spinner size="md" />
          <h2 className="max-w-xs text-2xl text-cream-50">
            Waiting for camera and microphone permission…
          </h2>
          <p className="max-w-xs text-sm leading-relaxed text-cream-400">
            Choose Allow in your browser to continue.
          </p>
        </div>
      ) : null}

      {state.phase === 'ringing' ? (
        <div className="relative h-full w-full overflow-hidden bg-ink-950">
          {localStream ? (
            <VideoSurface stream={localStream} muted mirrored label="Your camera preview" />
          ) : (
            <div className="size-full bg-aurora" />
          )}
          <div className="absolute inset-0 bg-gradient-to-b from-ink-950/65 via-ink-950/10 to-ink-950/90" />
          <div className="absolute inset-x-0 top-0 flex flex-col items-center px-5 pt-[max(1.5rem,env(safe-area-inset-top,0px))] text-center">
            <span className="rounded-full bg-ink-950/60 px-3 py-1 text-xs font-medium tracking-[0.12em] text-ember-300 uppercase backdrop-blur-md">
              Calling
            </span>
            <h2 className="mt-3 max-w-[85vw] truncate text-2xl text-cream-50 sm:text-3xl">
              {peerName}
            </h2>
            <p className="mt-1 text-sm text-cream-300">Waiting for {peerName} to answer…</p>
          </div>
          <div className="absolute inset-x-0 bottom-0 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))] pt-14">
            <div className="mx-auto flex w-full max-w-xs flex-col gap-2.5">
              {isMatchCall ? (
                <Button
                  size="lg"
                  className="h-14 w-full text-base shadow-ember"
                  onClick={() => void handleNext()}
                  loading={skipping}
                  data-testid="call-skip"
                  leftIcon={<SkipForward className="size-5" aria-hidden="true" />}
                >
                  Next
                </Button>
              ) : null}
              <Button
                variant={isMatchCall ? 'secondary' : 'primary'}
                size="lg"
                className="h-14 w-full text-base"
                onClick={() => void cancel()}
                leftIcon={<PhoneOff className="size-5" aria-hidden="true" />}
              >
                {isMatchCall ? 'Cancel match' : 'Cancel call'}
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {inCall ? (
        <div className="relative h-full w-full overflow-hidden bg-ink-950">
          <div className="absolute inset-0" data-testid="call-remote">
            {state.phase === 'connected' && remoteStream ? (
              <VideoSurface stream={remoteStream} label={`${peerName}'s video`} />
            ) : (
              <div className="flex size-full flex-col items-center justify-center gap-3 bg-aurora px-6 text-center">
                <Avatar name={peerName} size="xl" />
                <p className="text-lg text-cream-50">{peerName}</p>
                <p className="flex items-center gap-2 text-sm text-cream-300" role="status">
                  <Spinner size="sm" />
                  {state.phase === 'reconnecting' ? 'Reconnecting…' : 'Connecting…'}
                </p>
              </div>
            )}
          </div>

          <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-start justify-between gap-2 px-3 pt-[max(0.75rem,env(safe-area-inset-top,0px))]">
            <div className="pointer-events-auto flex min-w-0 items-center gap-2 rounded-full border border-white/10 bg-ink-950/55 px-3 py-1.5 backdrop-blur-md">
              <span
                className={`size-2 shrink-0 rounded-full ${
                  state.phase === 'connected' ? 'bg-tide-400' : 'animate-pulse bg-warning-400'
                }`}
                aria-hidden="true"
              />
              <span className="max-w-[40vw] truncate text-sm font-medium text-cream-50">
                {peerName}
              </span>
              {state.phase === 'reconnecting' ? (
                <span className="text-xs text-warning-200">Reconnecting</span>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => setOptionsOpen(true)}
              aria-label="Call options"
              className="pointer-events-auto inline-flex size-11 shrink-0 items-center justify-center rounded-full border border-white/10 bg-ink-950/55 text-cream-100 backdrop-blur-md transition-colors hover:bg-ink-800"
            >
              <MoreVertical className="size-5" aria-hidden="true" />
            </button>
          </div>

          <div
            className="absolute top-[calc(env(safe-area-inset-top,0px)+4.5rem)] right-3 z-10 w-20 overflow-hidden rounded-xl border border-white/15 bg-ink-900 shadow-pop [@media(max-height:420px)]:w-16 sm:w-32"
            data-testid="call-local"
          >
            <div className="aspect-[3/4] w-full sm:aspect-video">
              {localStream ? (
                <VideoSurface stream={localStream} muted mirrored label="Your video" />
              ) : (
                <div className="flex size-full items-center justify-center bg-aurora">
                  <Avatar name="You" size="md" />
                </div>
              )}
            </div>
            {!state.cameraOn ? (
              <span className="absolute inset-x-0 bottom-0 bg-ink-950/70 px-1 py-0.5 text-center text-[10px] text-cream-200">
                Camera off
              </span>
            ) : null}
          </div>

          <div className="absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-ink-950 via-ink-950/75 to-transparent px-3 pt-16 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))]">
            {state.notice || (match.state.notice && isMatchCall) ? (
              <p
                className="mx-auto mb-3 max-w-md rounded-lg border border-warning-500/30 bg-ink-950/80 px-3 py-2 text-center text-xs text-warning-100"
                role="status"
              >
                {state.notice ?? match.state.notice}
              </p>
            ) : null}
            <div
              className={`mx-auto flex w-full items-center justify-center ${
                isMatchCall ? 'max-w-md gap-2 sm:gap-3' : 'max-w-xs gap-6'
              }`}
            >
              <CallControl
                label={state.micOn ? 'Mute' : 'Unmute'}
                ariaLabel={state.micOn ? 'Mute microphone' : 'Unmute microphone'}
                active={!state.micOn}
                onClick={toggleMic}
              >
                {state.micOn ? (
                  <Mic className="size-5" aria-hidden="true" />
                ) : (
                  <MicOff className="size-5" aria-hidden="true" />
                )}
              </CallControl>

              {isMatchCall ? (
                <Button
                  size="lg"
                  onClick={() => void handleNext()}
                  loading={skipping}
                  data-testid="call-skip"
                  className="h-14 min-w-0 flex-1 basis-28 rounded-full px-4 text-base shadow-ember"
                  leftIcon={<SkipForward className="size-5" aria-hidden="true" />}
                >
                  Next
                </Button>
              ) : null}

              <CallControl
                label={state.cameraOn ? 'Camera' : 'Camera off'}
                ariaLabel={state.cameraOn ? 'Turn camera off' : 'Turn camera on'}
                active={!state.cameraOn}
                onClick={toggleCamera}
              >
                {state.cameraOn ? (
                  <Video className="size-5" aria-hidden="true" />
                ) : (
                  <VideoOff className="size-5" aria-hidden="true" />
                )}
              </CallControl>

              <CallControl label="End" ariaLabel="End call" danger onClick={() => void hangup()}>
                <PhoneOff className="size-5" aria-hidden="true" />
              </CallControl>
            </div>
          </div>
        </div>
      ) : null}

      {state.phase === 'media-denied' || state.phase === 'failed' ? (
        <div className="flex h-full flex-col items-center justify-center gap-3 px-6 pt-[max(1rem,env(safe-area-inset-top,0px))] pb-[max(1rem,env(safe-area-inset-bottom,0px))] text-center">
          <span className="flex size-14 items-center justify-center rounded-full bg-danger-500/15 text-danger-300">
            <PhoneOff className="size-6" aria-hidden="true" />
          </span>
          <h2 className="max-w-xs text-2xl text-cream-50">
            {state.phase === 'media-denied'
              ? 'Camera and microphone access is blocked'
              : 'Call failed'}
          </h2>
          <p className="max-w-xs text-sm leading-relaxed text-cream-400">{state.error}</p>
          <Button size="lg" className="mt-2 h-14 w-full max-w-xs text-base" onClick={dismiss}>
            Close
          </Button>
        </div>
      ) : null}

      {state.phase === 'ended' ? (
        <div className="flex h-full flex-col items-center justify-center gap-3 px-6 pt-[max(1rem,env(safe-area-inset-top,0px))] pb-[max(1rem,env(safe-area-inset-bottom,0px))] text-center">
          <span className="flex size-14 items-center justify-center rounded-full bg-white/5 text-cream-300">
            <PhoneOff className="size-6" aria-hidden="true" />
          </span>
          <h2 className="text-2xl text-cream-50">Call ended</h2>
          <p className="max-w-xs text-sm leading-relaxed text-cream-400">
            {END_MESSAGES[state.endReason ?? ''] ?? 'The call ended.'}
          </p>
          <Button size="lg" className="mt-2 h-14 w-full max-w-xs text-base" onClick={dismiss}>
            Close
          </Button>
        </div>
      ) : null}

      <Dialog
        open={optionsOpen}
        onOpenChange={setOptionsOpen}
        title="Call options"
        description={`${peerName} · calls are never recorded`}
      >
        <div className="space-y-4">
          <div className="grid gap-3">
            <label className="flex flex-col gap-1 text-xs text-cream-400">
              Camera
              <select
                className="h-11 w-full rounded-md border border-white/10 bg-ink-900 px-3 text-base text-cream-100 sm:text-sm"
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
                className="h-11 w-full rounded-md border border-white/10 bg-ink-900 px-3 text-base text-cream-100 sm:text-sm"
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

          <PromptDeck deckSlug="call-icebreakers" title="Need a prompt?" compact />

          {peerId ? (
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                onClick={() => {
                  setOptionsOpen(false);
                  setReportOpen(true);
                }}
                leftIcon={<Flag className="size-4" aria-hidden="true" />}
                data-testid="call-report"
              >
                Report
              </Button>
              <Button
                variant="ghost"
                loading={blockPeer.isPending}
                onClick={() => blockPeer.mutate(peerId)}
                leftIcon={<ShieldBan className="size-4" aria-hidden="true" />}
                data-testid="call-block"
              >
                Block
              </Button>
            </div>
          ) : null}

          <p className="text-xs leading-relaxed text-cream-500">
            Video and audio go directly between the two people, or through a relay server when the
            network needs one. Nothing is recorded.
          </p>
        </div>
      </Dialog>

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
