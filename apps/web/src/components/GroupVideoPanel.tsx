import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ConnectionQuality,
  Room,
  ParticipantEvent,
  RoomEvent,
  Track,
  type ConnectionState,
  type Participant,
  type RemoteTrack,
} from 'livekit-client';
import {
  Camera,
  CameraOff,
  Mic,
  MicOff,
  PhoneOff,
  Radio,
  RefreshCw,
  Video,
  Volume2,
} from 'lucide-react';
import type { LiveKitTokenResponse, RoomDetail, RoomRole } from '@kismet/shared';
import { Badge, Button, Panel, useToast } from '@kismet/ui';
import { apiRequest, isApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useSocialEvents } from '../lib/social';

interface TileParticipant {
  identity: string;
  name: string;
  isLocal: boolean;
  isSpeaking: boolean;
  hasVideo: boolean;
  hasAudio: boolean;
  micEnabled: boolean;
  camEnabled: boolean;
  quality: ConnectionQuality;
  participant: Participant;
  audioTracks: RemoteTrack[];
}

function qualityLabel(quality: ConnectionQuality): string {
  switch (quality) {
    case ConnectionQuality.Excellent:
      return 'Excellent';
    case ConnectionQuality.Good:
      return 'Good';
    case ConnectionQuality.Poor:
      return 'Poor';
    case ConnectionQuality.Lost:
      return 'Lost';
    default:
      return 'Unknown';
  }
}

function VideoAttachment({
  participant,
  isLocal,
  version,
}: {
  participant: Participant;
  isLocal: boolean;
  version: string;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [hasVideo, setHasVideo] = useState(false);

  useEffect(() => {
    const attach = () => {
      const video = videoRef.current;
      const publication = participant.getTrackPublication(Track.Source.Camera);
      const track = publication?.track;
      if (!video || !track || publication?.isMuted) {
        setHasVideo(false);
        if (video) track?.detach(video);
        return;
      }
      track.attach(video);
      setHasVideo(true);
    };
    attach();
    const events = [
      ParticipantEvent.TrackSubscribed,
      ParticipantEvent.TrackUnsubscribed,
      ParticipantEvent.TrackMuted,
      ParticipantEvent.TrackUnmuted,
    ];
    const emitter = participant as unknown as {
      on: (event: string, callback: () => void) => void;
      off: (event: string, callback: () => void) => void;
    };
    for (const event of events) emitter.on(event, attach);
    return () => {
      for (const event of events) emitter.off(event, attach);
      const video = videoRef.current;
      if (video) participant.getTrackPublication(Track.Source.Camera)?.track?.detach(video);
    };
  }, [participant, version]);

  return (
    <div className="relative aspect-video w-full overflow-hidden rounded-lg bg-ink-900">
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted={isLocal}
        className={`h-full w-full object-cover ${hasVideo ? '' : 'hidden'}`}
      />
      {!hasVideo ? (
        <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-cream-400">
          <CameraOff className="size-6" aria-hidden="true" />
          <span className="text-xs">Camera off</span>
        </div>
      ) : null}
    </div>
  );
}

function AudioAttachment({ track }: { track: RemoteTrack }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    const element = audioRef.current;
    if (!element) return;
    track.attach(element);
    return () => {
      track.detach(element);
    };
  }, [track]);
  return <audio ref={audioRef} autoPlay className="hidden" />;
}

function GroupVideoActive({
  roomId,
  meRole,
  onLeave,
}: {
  roomId: string;
  meRole: RoomRole | null;
  onLeave: () => void;
}) {
  const { me } = useAuth();
  const { toast } = useToast();
  const [connectionState, setConnectionState] = useState<string>('connecting');
  const [tiles, setTiles] = useState<TileParticipant[]>([]);
  const [micEnabled, setMicEnabled] = useState(true);
  const [camEnabled, setCamEnabled] = useState(true);
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [audioDeviceId, setAudioDeviceId] = useState('');
  const [videoDeviceId, setVideoDeviceId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const roomRef = useRef<Room | null>(null);

  const refresh = useCallback(() => {
    const lkRoom = roomRef.current;
    if (!lkRoom) return;
    const active = new Set(lkRoom.activeSpeakers.map((p) => p.identity));
    const all: Participant[] = [
      lkRoom.localParticipant,
      ...Array.from(lkRoom.remoteParticipants.values()),
    ];
    const localParticipant = lkRoom.localParticipant;
    setTiles(
      all.map((participant) => {
        const micPub = participant.getTrackPublication(Track.Source.Microphone);
        const camPub = participant.getTrackPublication(Track.Source.Camera);
        const audioTracks: RemoteTrack[] = [];
        participant.audioTrackPublications.forEach((pub) => {
          if (pub.track && !pub.isMuted) audioTracks.push(pub.track as RemoteTrack);
        });
        return {
          identity: participant.identity,
          name: participant.name || participant.identity,
          isLocal: participant === localParticipant,
          isSpeaking: active.has(participant.identity),
          hasVideo: Boolean(camPub?.track && !camPub.isMuted),
          hasAudio: Boolean(micPub?.track && !micPub.isMuted),
          micEnabled: Boolean(micPub && !micPub.isMuted),
          camEnabled: Boolean(camPub && !camPub.isMuted),
          quality: participant.connectionQuality,
          participant,
          audioTracks,
        };
      }),
    );
    setMicEnabled(localParticipant.isMicrophoneEnabled);
    setCamEnabled(localParticipant.isCameraEnabled);
  }, []);

  useEffect(() => {
    const lkRoom = roomRef.current;
    if (!lkRoom) return;
    const onState = (state: ConnectionState) => setConnectionState(String(state));
    const onDisconnected = () => {
      setError('The group video connection ended.');
      onLeave();
    };
    const events: Array<[RoomEvent, (...args: never[]) => void]> = [
      [RoomEvent.ParticipantConnected, refresh],
      [RoomEvent.ParticipantDisconnected, refresh],
      [RoomEvent.TrackSubscribed, refresh],
      [RoomEvent.TrackUnsubscribed, refresh],
      [RoomEvent.TrackMuted, refresh],
      [RoomEvent.TrackUnmuted, refresh],
      [RoomEvent.LocalTrackPublished, refresh],
      [RoomEvent.LocalTrackUnpublished, refresh],
      [RoomEvent.ActiveSpeakersChanged, refresh],
      [RoomEvent.ConnectionQualityChanged, refresh],
      [RoomEvent.ParticipantMetadataChanged, refresh],
      [RoomEvent.Reconnecting, () => setConnectionState('reconnecting')],
      [RoomEvent.Reconnected, () => setConnectionState('connected')],
    ];
    lkRoom.on(RoomEvent.ConnectionStateChanged, onState);
    lkRoom.on(RoomEvent.Disconnected, onDisconnected);
    for (const [event, handler] of events) lkRoom.on(event, handler as never);
    void (async () => {
      try {
        setAudioDevices(await Room.getLocalDevices('audioinput'));
        setVideoDevices(await Room.getLocalDevices('videoinput'));
        setAudioDeviceId(lkRoom.getActiveDevice('audioinput') ?? '');
        setVideoDeviceId(lkRoom.getActiveDevice('videoinput') ?? '');
      } catch {
        // Device enumeration is optional; toggles still work with defaults.
      }
      refresh();
    })();
    return () => {
      lkRoom.off(RoomEvent.ConnectionStateChanged, onState);
      lkRoom.off(RoomEvent.Disconnected, onDisconnected);
      for (const [event, handler] of events) lkRoom.off(event, handler as never);
    };
  }, [refresh, onLeave]);

  useSocialEvents((event, payload) => {
    if (event !== 'room:action' || !payload || typeof payload !== 'object') return;
    const data = payload as { roomId?: string; action?: string; targetUserId?: string };
    if (data.roomId !== roomId || data.action !== 'mute_request') return;
    if (data.targetUserId !== me?.user.id) return;
    const lkRoom = roomRef.current;
    if (lkRoom) void lkRoom.localParticipant.setMicrophoneEnabled(false);
    toast({
      title: 'A host asked you to mute',
      description: 'Your microphone was turned off.',
      variant: 'warning',
    });
  });

  const toggleMic = async () => {
    const lkRoom = roomRef.current;
    if (!lkRoom) return;
    try {
      await lkRoom.localParticipant.setMicrophoneEnabled(!micEnabled);
      refresh();
    } catch {
      setError('Microphone access was blocked by your browser or device.');
    }
  };

  const toggleCam = async () => {
    const lkRoom = roomRef.current;
    if (!lkRoom) return;
    try {
      await lkRoom.localParticipant.setCameraEnabled(!camEnabled);
      refresh();
    } catch {
      setError('Camera access was blocked by your browser or device.');
    }
  };

  const pickAudio = async (deviceId: string) => {
    setAudioDeviceId(deviceId);
    await roomRef.current?.switchActiveDevice('audioinput', deviceId);
  };

  const pickVideo = async (deviceId: string) => {
    setVideoDeviceId(deviceId);
    await roomRef.current?.switchActiveDevice('videoinput', deviceId);
  };

  const stateTone =
    connectionState === 'connected'
      ? 'tide'
      : connectionState === 'reconnecting' || connectionState === 'connecting'
        ? 'warning'
        : 'danger';

  return (
    <div data-testid="group-video-connected">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={stateTone} icon={<Radio className="size-3" aria-hidden="true" />}>
          {connectionState}
        </Badge>
        <span className="text-xs text-cream-400">
          {tiles.length} in call · {meRole ? meRole.replace('_', '-') : 'participant'}
        </span>
      </div>
      {error ? <p className="mt-2 text-xs text-danger-300">{error}</p> : null}
      <div
        className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
        data-testid="group-video-tiles"
      >
        {tiles.map((tile) => (
          <div
            key={tile.identity}
            data-testid="group-video-tile"
            data-speaking={tile.isSpeaking ? 'true' : 'false'}
            className={`rounded-xl border p-2 transition-colors ${
              tile.isSpeaking ? 'border-ember-400 bg-ember-500/10' : 'border-white/10 bg-ink-900/60'
            }`}
          >
            <div className="relative">
              <VideoAttachment
                participant={tile.participant}
                isLocal={tile.isLocal}
                version={`${tile.camEnabled}-${tile.hasVideo}`}
              />
              {tile.audioTracks.map((track, index) => (
                <AudioAttachment key={`${track.sid ?? index}`} track={track} />
              ))}
            </div>
            <div className="mt-2 flex items-center justify-between gap-2 px-1">
              <span className="truncate text-sm text-cream-100">
                {tile.name}
                {tile.isLocal ? ' (you)' : ''}
              </span>
              <span className="flex shrink-0 items-center gap-1.5 text-cream-400">
                {tile.micEnabled ? (
                  <Mic className="size-3.5 text-tide-300" aria-label="Microphone on" />
                ) : (
                  <MicOff className="size-3.5 text-cream-500" aria-label="Microphone off" />
                )}
                {tile.camEnabled ? (
                  <Camera className="size-3.5 text-tide-300" aria-label="Camera on" />
                ) : (
                  <CameraOff className="size-3.5 text-cream-500" aria-label="Camera off" />
                )}
              </span>
            </div>
            <p className="mt-1 px-1 text-2xs text-cream-500">
              {tile.isSpeaking ? 'Speaking · ' : ''}
              Connection: {qualityLabel(tile.quality)}
            </p>
          </div>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant={micEnabled ? 'secondary' : 'primary'}
          leftIcon={
            micEnabled ? (
              <Mic className="size-4" aria-hidden="true" />
            ) : (
              <MicOff className="size-4" aria-hidden="true" />
            )
          }
          onClick={() => void toggleMic()}
          data-testid="group-video-mic"
        >
          {micEnabled ? 'Mute' : 'Unmute'}
        </Button>
        <Button
          size="sm"
          variant={camEnabled ? 'secondary' : 'primary'}
          leftIcon={
            camEnabled ? (
              <Camera className="size-4" aria-hidden="true" />
            ) : (
              <CameraOff className="size-4" aria-hidden="true" />
            )
          }
          onClick={() => void toggleCam()}
          data-testid="group-video-cam"
        >
          {camEnabled ? 'Camera off' : 'Camera on'}
        </Button>
        <Button
          size="sm"
          variant="secondary"
          leftIcon={<PhoneOff className="size-4" aria-hidden="true" />}
          onClick={onLeave}
          data-testid="group-video-leave"
        >
          Leave video
        </Button>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="flex items-center gap-2 text-xs text-cream-400">
          <Volume2 className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="sr-only">Microphone device</span>
          <select
            aria-label="Microphone device"
            value={audioDeviceId}
            onChange={(event) => void pickAudio(event.target.value)}
            className="w-full rounded-md border border-white/10 bg-ink-900 px-2 py-1.5 text-xs text-cream-100"
          >
            <option value="">Default microphone</option>
            {audioDevices.map((device) => (
              <option key={device.deviceId} value={device.deviceId}>
                {device.label || 'Microphone'}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2 text-xs text-cream-400">
          <Video className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="sr-only">Camera device</span>
          <select
            aria-label="Camera device"
            value={videoDeviceId}
            onChange={(event) => void pickVideo(event.target.value)}
            className="w-full rounded-md border border-white/10 bg-ink-900 px-2 py-1.5 text-xs text-cream-100"
          >
            <option value="">Default camera</option>
            {videoDevices.map((device) => (
              <option key={device.deviceId} value={device.deviceId}>
                {device.label || 'Camera'}
              </option>
            ))}
          </select>
        </label>
      </div>
    </div>
  );
}

/**
 * Group video panel. Uses a real LiveKit SFU connection when the server is
 * configured. There is no fake participant grid and no P2P fallback: when
 * LiveKit is not configured the panel states that plainly and offers no join.
 */
export function GroupVideoPanel({ room }: { room: RoomDetail }) {
  const { toast } = useToast();
  const [joining, setJoining] = useState(false);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const roomRef = useRef<Room | null>(null);

  const [expired, setExpired] = useState(false);

  useEffect(() => {
    const check = () => {
      const endsAt = room.expiresAt ? new Date(room.expiresAt).getTime() : null;
      setExpired(endsAt !== null && endsAt <= Date.now());
    };
    check();
    const timer = setInterval(check, 30_000);
    return () => clearInterval(timer);
  }, [room.expiresAt]);

  const ended = ['ended', 'archived', 'cancelled'].includes(room.status) || expired;

  const leave = useCallback(() => {
    const lkRoom = roomRef.current;
    roomRef.current = null;
    setConnected(false);
    if (lkRoom) void lkRoom.disconnect();
  }, []);

  useEffect(() => () => leave(), [leave]);

  const join = async () => {
    setError(null);
    setJoining(true);
    try {
      const token = await apiRequest<LiveKitTokenResponse>(
        `/api/v1/rooms/${room.id}/livekit-token`,
        { method: 'POST' },
      );
      const lkRoom = new Room({ adaptiveStream: true, dynacast: true });
      roomRef.current = lkRoom;
      await lkRoom.connect(token.url, token.token);
      setConnected(true);
      try {
        await lkRoom.localParticipant.setMicrophoneEnabled(true);
        await lkRoom.localParticipant.setCameraEnabled(true);
      } catch {
        // Device permissions can be denied; the call still connects and the
        // user can retry from the in-call controls.
        toast({
          title: 'Camera or microphone unavailable',
          description: 'You joined with devices off. Use the buttons to try again.',
          variant: 'warning',
        });
      }
    } catch (err) {
      const lkRoom = roomRef.current;
      roomRef.current = null;
      if (lkRoom) void lkRoom.disconnect();
      setConnected(false);
      if (isApiError(err) && err.code === 'SERVICE_UNAVAILABLE') {
        setError('Group video is not configured on this server yet.');
      } else if (isApiError(err)) {
        setError(err.message);
      } else {
        setError(
          'Could not reach the group video server. Check your connection and that LiveKit is running.',
        );
      }
    } finally {
      setJoining(false);
    }
  };

  return (
    <Panel className="p-5" data-testid="group-video-panel">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-full border border-iris-500/30 bg-iris-500/10 text-iris-300">
            <Video className="size-5" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-lg text-cream-50">Group video</h2>
            <p className="mt-0.5 text-sm text-cream-400">
              {room.memberCount} / {room.capacity} members in this room
            </p>
          </div>
        </div>
        <Badge tone={room.groupVideo.configured ? 'tide' : 'neutral'}>
          {room.groupVideo.configured ? 'LiveKit SFU ready' : 'Video not configured'}
        </Badge>
      </div>

      <div className="mt-4">
        {!room.groupVideo.configured ? (
          <div
            className="rounded-lg border border-white/10 bg-ink-900/60 p-4"
            data-testid="group-video-unconfigured"
          >
            <p className="text-sm font-medium text-cream-100">
              Group video is not configured on this server yet.
            </p>
            <p className="mt-1 text-sm leading-relaxed text-cream-400">
              Room chat and events still work. To enable group video, set LIVEKIT_URL,
              LIVEKIT_API_KEY and LIVEKIT_API_SECRET with LIVEKIT_ENABLED=true and start the LiveKit
              service (see docs/GROUP_VIDEO.md).
            </p>
          </div>
        ) : ended ? (
          <p className="text-sm text-cream-400" data-testid="group-video-ended">
            This room has ended. Group video is closed.
          </p>
        ) : !room.isMember ? (
          <p className="text-sm text-cream-400" data-testid="group-video-join-first">
            Join this room to use group video and room chat.
          </p>
        ) : connected ? (
          <GroupVideoActive roomId={room.id} meRole={room.myRole} onLeave={leave} />
        ) : (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm leading-relaxed text-cream-400">
              Video runs over a LiveKit SFU server. Your camera and microphone stay off until you
              choose to join.
            </p>
            <Button
              leftIcon={<Video className="size-4" aria-hidden="true" />}
              loading={joining}
              onClick={() => void join()}
              data-testid="group-video-join"
            >
              Join group video
            </Button>
          </div>
        )}
        {error ? (
          <p
            role="alert"
            data-testid="group-video-error"
            className="mt-3 rounded-md border border-danger-500/30 bg-danger-500/10 px-3 py-2 text-sm text-danger-200"
          >
            {error}
            {room.groupVideo.configured ? (
              <button
                type="button"
                className="ml-2 inline-flex items-center gap-1 text-ember-300 underline-offset-2 hover:underline"
                onClick={() => void join()}
              >
                <RefreshCw className="size-3" aria-hidden="true" /> Retry
              </button>
            ) : null}
          </p>
        ) : null}
      </div>
    </Panel>
  );
}
