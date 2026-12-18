import { useEffect, useRef } from 'react';
import { MicOff, PhoneOff, VideoOff, WifiOff } from 'lucide-react';
import { cn } from '../lib/cn';
import { Avatar } from './Avatar';
import { Spinner } from './States';

export type VideoTileState = 'idle' | 'connecting' | 'live' | 'reconnecting' | 'ended' | 'error';
export type ConnectionQuality = 'good' | 'fair' | 'poor';

export interface VideoTileProps {
  /** Participant display name shown in the name plate. */
  name: string;
  state: VideoTileState;
  /** Live MediaStream for this tile. When absent, a placeholder face is shown. */
  stream?: MediaStream | null;
  mirrored?: boolean;
  muted?: boolean;
  micMuted?: boolean;
  cameraOff?: boolean;
  speaking?: boolean;
  quality?: ConnectionQuality | null;
  elapsedLabel?: string;
  className?: string;
}

const QUALITY_STYLES: Record<ConnectionQuality, { dot: string; label: string }> = {
  good: { dot: 'bg-tide-500', label: 'Good' },
  fair: { dot: 'bg-warning-500', label: 'Fair' },
  poor: { dot: 'bg-danger-500', label: 'Poor' },
};

/**
 * One participant tile for 1:1 calls and group rooms. Presentation only:
 * the WebRTC layer (Phase 3) owns streams, peers and connection state.
 */
export function VideoTile({
  name,
  state,
  stream,
  mirrored = false,
  muted = false,
  micMuted = false,
  cameraOff = false,
  speaking = false,
  quality = null,
  elapsedLabel,
  className,
}: VideoTileProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const showVideo = state === 'live' && Boolean(stream) && !cameraOff;

  useEffect(() => {
    const element = videoRef.current;
    if (!element) return;
    element.srcObject = showVideo ? (stream ?? null) : null;
    return () => {
      element.srcObject = null;
    };
  }, [showVideo, stream]);

  const statusLabel =
    state === 'connecting'
      ? 'Connecting…'
      : state === 'reconnecting'
        ? 'Reconnecting…'
        : state === 'ended'
          ? 'Call ended'
          : state === 'error'
            ? 'Connection problem'
            : null;

  const qualityInfo = quality ? QUALITY_STYLES[quality] : null;

  return (
    <div
      className={cn(
        'relative aspect-video w-full overflow-hidden rounded-lg border bg-ink-900 transition-[border-color,box-shadow] duration-200',
        speaking
          ? 'border-tide-500/60 shadow-[0_0_0_2px_rgb(87_226_198_/_0.35)]'
          : 'border-white/10',
        className,
      )}
      data-state={state}
    >
      {showVideo ? (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted={muted}
          aria-label={`${name}'s video`}
          className={cn('size-full object-cover', mirrored && '-scale-x-100')}
        />
      ) : (
        <div className="flex size-full flex-col items-center justify-center gap-3 bg-aurora">
          {state === 'connecting' || state === 'reconnecting' ? (
            <div className="flex flex-col items-center gap-2 text-cream-300">
              <Spinner size="md" />
              <p className="text-sm" role="status">
                {statusLabel}
              </p>
            </div>
          ) : state === 'ended' || state === 'error' ? (
            <div className="flex flex-col items-center gap-2 text-cream-400">
              {state === 'error' ? (
                <WifiOff className="size-6" aria-hidden="true" />
              ) : (
                <PhoneOff className="size-6" aria-hidden="true" />
              )}
              <p className="text-sm" role="status">
                {statusLabel}
              </p>
            </div>
          ) : (
            <>
              <Avatar name={name} size="xl" />
              {cameraOff || state === 'live' ? (
                <p className="inline-flex items-center gap-1.5 text-xs text-cream-400">
                  <VideoOff className="size-3.5" aria-hidden="true" />
                  Camera off
                </p>
              ) : null}
            </>
          )}
        </div>
      )}

      {/* Bottom scrim with name plate + status */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-gradient-to-t from-ink-950/85 to-transparent px-3 pt-8 pb-2.5">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate text-sm font-medium text-cream-50">{name}</span>
          {micMuted ? (
            <span
              className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-ink-950/70 text-danger-400"
              title="Microphone muted"
            >
              <MicOff className="size-3.5" aria-hidden="true" />
              <span className="sr-only">Microphone muted</span>
            </span>
          ) : null}
        </span>
        <span className="flex shrink-0 items-center gap-2 text-2xs text-cream-300">
          {elapsedLabel ? <span className="font-mono">{elapsedLabel}</span> : null}
          {qualityInfo ? (
            <span
              className="inline-flex items-center gap-1"
              aria-label={`Connection quality: ${qualityInfo.label}`}
            >
              <span className={cn('size-1.5 rounded-full', qualityInfo.dot)} aria-hidden="true" />
              <span aria-hidden="true">{qualityInfo.label}</span>
            </span>
          ) : null}
        </span>
      </div>
    </div>
  );
}
