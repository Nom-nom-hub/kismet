import {
  CALL_CLIENT_EVENTS,
  CALL_SERVER_EVENTS,
  type CallEndReason,
  type SignalingAck,
} from '@kismet/realtime';

/**
 * Call state and WebRTC engine for 1:1 calls.
 *
 * The engine is deliberately free of React and of the global browser objects where
 * practical: the transport (Socket.IO), the media devices and the RTCPeerConnection factory
 * are injected, so state handling and negotiation can be tested with fakes.
 *
 * Privacy: media is only sent peer to peer (or through the configured TURN relay when ICE
 * needs it). Nothing is recorded or stored: this module never creates a MediaRecorder and
 * never sends media to the API.
 */
export type CallPhase =
  | 'idle'
  | 'requesting-media'
  | 'incoming'
  | 'ringing'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'ended'
  | 'media-denied'
  | 'failed';

export interface CallPeer {
  id?: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
}

export interface CallState {
  phase: CallPhase;
  callId: string | null;
  role: 'caller' | 'callee' | null;
  peer: CallPeer | null;
  micOn: boolean;
  cameraOn: boolean;
  notice: string | null;
  error: string | null;
  endReason: string | null;
}

export type CallAction =
  | { type: 'reset' }
  | { type: 'media/requesting'; peer: CallPeer; role: 'caller' | 'callee' }
  | { type: 'media/denied'; message: string }
  | { type: 'outgoing'; callId: string; peer: CallPeer }
  | { type: 'incoming'; callId: string; peer: CallPeer }
  | { type: 'accepting'; callId: string; peer: CallPeer }
  | { type: 'restore'; callId: string; peer: CallPeer; role: 'caller' | 'callee' }
  | { type: 'connecting' }
  | { type: 'connected' }
  | { type: 'reconnecting'; notice?: string }
  | { type: 'ended'; reason: string }
  | { type: 'failed'; message: string }
  | { type: 'local/mic'; on: boolean }
  | { type: 'local/camera'; on: boolean }
  | { type: 'local/notice'; notice: string | null };

export const initialCallState: CallState = {
  phase: 'idle',
  callId: null,
  role: null,
  peer: null,
  micOn: true,
  cameraOn: true,
  notice: null,
  error: null,
  endReason: null,
};

/** Pure state transitions for the call UI. */
export function callReducer(state: CallState, action: CallAction): CallState {
  switch (action.type) {
    case 'reset':
      return { ...initialCallState };
    case 'media/requesting':
      return {
        ...initialCallState,
        phase: 'requesting-media',
        role: action.role,
        peer: action.peer,
      };
    case 'media/denied':
      return {
        ...state,
        phase: 'media-denied',
        error: action.message,
        notice: null,
      };
    case 'outgoing':
      return {
        ...initialCallState,
        phase: 'ringing',
        role: 'caller',
        callId: action.callId,
        peer: action.peer,
      };
    case 'incoming':
      return {
        ...initialCallState,
        phase: 'incoming',
        role: 'callee',
        callId: action.callId,
        peer: action.peer,
      };
    case 'accepting':
      return {
        ...state,
        phase: 'connecting',
        role: 'callee',
        callId: action.callId,
        peer: action.peer,
        notice: null,
        error: null,
      };
    case 'restore':
      return {
        ...initialCallState,
        phase: 'reconnecting',
        callId: action.callId,
        role: action.role,
        peer: action.peer,
        notice: 'Restoring your call…',
      };
    case 'connecting':
      return { ...state, phase: 'connecting', notice: null };
    case 'connected':
      return {
        ...state,
        phase: 'connected',
        notice: null,
        error: null,
      };
    case 'reconnecting':
      return {
        ...state,
        phase: 'reconnecting',
        notice: action.notice ?? 'Connection lost. Reconnecting…',
      };
    case 'ended':
      return {
        ...state,
        phase: 'ended',
        endReason: action.reason,
        notice: null,
      };
    case 'failed':
      return {
        ...state,
        phase: 'failed',
        error: action.message,
        notice: null,
      };
    case 'local/mic':
      return { ...state, micOn: action.on };
    case 'local/camera':
      return { ...state, cameraOn: action.on };
    case 'local/notice':
      return { ...state, notice: action.notice };
    default:
      return state;
  }
}

export interface IceConfig {
  iceServers: RTCIceServer[];
  iceTransportPolicy: RTCIceTransportPolicy;
}

export interface CallTransport {
  emit(event: string, payload: unknown): Promise<SignalingAck>;
}

export interface MediaDevicesLike {
  getUserMedia(constraints: MediaStreamConstraints): Promise<MediaStream>;
  enumerateDevices?(): Promise<MediaDeviceInfo[]>;
}

export interface PeerConnectionLike {
  localDescription: RTCSessionDescriptionInit | null;
  remoteDescription: RTCSessionDescriptionInit | null;
  iceConnectionState: RTCIceConnectionState;
  onicecandidate: ((event: { candidate: RTCIceCandidate | null }) => void) | null;
  ontrack: ((event: { streams: MediaStream[]; track: MediaStreamTrack }) => void) | null;
  oniceconnectionstatechange: (() => void) | null;
  addTrack(track: MediaStreamTrack, ...streams: MediaStream[]): unknown;
  getSenders(): Array<{
    track: MediaStreamTrack | null;
    replaceTrack(track: MediaStreamTrack | null): Promise<void>;
  }>;
  createOffer(): Promise<RTCSessionDescriptionInit>;
  createAnswer(): Promise<RTCSessionDescriptionInit>;
  setLocalDescription(description: RTCSessionDescriptionInit): Promise<void>;
  setRemoteDescription(description: RTCSessionDescriptionInit): Promise<void>;
  addIceCandidate(candidate: RTCIceCandidateInit): Promise<void>;
  restartIce?(): void;
  close(): void;
}

export interface CallEngineOptions {
  transport: CallTransport;
  fetchIceConfig: () => Promise<IceConfig>;
  onChange: (state: CallState) => void;
  onLocalStream: (stream: MediaStream | null) => void;
  onRemoteStream: (stream: MediaStream | null) => void;
  onDevicesChanged?: () => void;
  mediaDevices?: MediaDevicesLike;
  createPeer?: (config: RTCConfiguration) => PeerConnectionLike;
  iceRestartDelayMs?: number;
}

interface IncomingPayload {
  callId: string;
  from?: CallPeer;
  peer?: CallPeer;
  role?: 'caller' | 'callee';
  status?: 'ringing' | 'accepted';
  sdp?: { type: 'offer' | 'answer'; sdp: string };
  candidate?: RTCIceCandidateInit;
  reason?: string;
}

const MAX_RESTART_ATTEMPTS = 3;

/** 720p/30 ideal video with echo cancellation, noise suppression and auto gain. */
const MEDIA_CONSTRAINTS: MediaStreamConstraints = {
  audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  video: {
    width: { ideal: 1280 },
    height: { ideal: 720 },
    frameRate: { ideal: 30, max: 30 },
    facingMode: 'user',
  },
};

function toRtcIceServers(servers: RTCIceServer[]): RTCIceServer[] {
  return servers.map((server) => ({
    urls: server.urls,
    ...(server.username ? { username: server.username } : {}),
    ...(server.credential ? { credential: server.credential } : {}),
  }));
}

export class CallEngine {
  private readonly opts: CallEngineOptions;
  private state: CallState = initialCallState;
  private localStream: MediaStream | null = null;
  private peer: PeerConnectionLike | null = null;
  private iceConfig: IceConfig | null = null;
  private pendingCandidates: RTCIceCandidateInit[] = [];
  private restartAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private trackEndedHandlers = new Map<MediaStreamTrack, () => void>();

  constructor(options: CallEngineOptions) {
    this.opts = options;
  }

  getState(): CallState {
    return this.state;
  }

  getLocalStream(): MediaStream | null {
    return this.localStream;
  }

  /**
   * Turns on camera and microphone before matchmaking so the browser permission prompt is
   * triggered directly by the Start tap. The stream is reused when the call rings.
   */
  async prepareMedia(): Promise<boolean> {
    if (this.localStream) return true;
    if (!['idle', 'ended', 'failed', 'media-denied'].includes(this.state.phase)) return false;
    if (this.state.phase !== 'idle') this.dispatch({ type: 'reset' });
    return this.acquireMedia();
  }

  /** Releases preview media while no call is active (for example after leaving the queue). */
  stopPreview(): void {
    if (this.state.phase === 'idle') this.resetMedia();
  }

  private dispatch(action: CallAction): void {
    this.state = callReducer(this.state, action);
    this.opts.onChange(this.state);
  }

  private get media(): MediaDevicesLike {
    const devices =
      this.opts.mediaDevices ?? (globalThis.navigator?.mediaDevices as MediaDevicesLike);
    if (!devices) throw new Error('Media devices are not available in this browser.');
    return devices;
  }

  private get transport(): CallTransport {
    return this.opts.transport;
  }

  // --- Local media ---------------------------------------------------------

  private attachTrackListeners(stream: MediaStream): void {
    for (const track of stream.getTracks()) {
      if (this.trackEndedHandlers.has(track)) continue;
      const handler = () => void this.handleTrackEnded(track.kind);
      this.trackEndedHandlers.set(track, handler);
      track.addEventListener?.('ended', handler);
    }
  }

  private detachTrackListeners(): void {
    for (const [track, handler] of this.trackEndedHandlers) {
      track.removeEventListener?.('ended', handler);
    }
    this.trackEndedHandlers.clear();
  }

  private setLocalStream(stream: MediaStream | null): void {
    this.localStream = stream;
    if (stream) this.attachTrackListeners(stream);
    this.opts.onLocalStream(stream);
  }

  private async acquireMedia(): Promise<boolean> {
    try {
      const stream = await this.media.getUserMedia(MEDIA_CONSTRAINTS);
      if (this.localStream) {
        for (const track of this.localStream.getTracks()) track.stop();
      }
      this.setLocalStream(stream);
      this.opts.onDevicesChanged?.();
      return true;
    } catch (error) {
      const name = (error as { name?: string }).name ?? '';
      if (
        name === 'NotAllowedError' ||
        name === 'PermissionDeniedError' ||
        name === 'SecurityError'
      ) {
        this.dispatch({
          type: 'media/denied',
          message:
            'Camera or microphone access is blocked. Allow access in your browser settings to make a call.',
        });
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        this.dispatch({
          type: 'failed',
          message: 'No camera or microphone was found. Connect a device and try again.',
        });
      } else {
        this.dispatch({
          type: 'failed',
          message:
            'Could not start your camera or microphone. Close other apps that use them and try again.',
        });
      }
      return false;
    }
  }

  private async ensureIceConfig(): Promise<IceConfig> {
    if (!this.iceConfig) {
      const config = await this.opts.fetchIceConfig();
      this.iceConfig = {
        iceServers: toRtcIceServers(config.iceServers ?? []),
        iceTransportPolicy: config.iceTransportPolicy === 'all' ? 'all' : 'relay',
      };
    }
    return this.iceConfig;
  }

  private createPeerConnection(): PeerConnectionLike {
    const config = this.iceConfig ?? { iceServers: [], iceTransportPolicy: 'relay' as const };
    const peer = this.opts.createPeer
      ? this.opts.createPeer({
          iceServers: config.iceServers,
          iceTransportPolicy: config.iceTransportPolicy,
        })
      : (new RTCPeerConnection({
          iceServers: config.iceServers,
          iceTransportPolicy: config.iceTransportPolicy,
        }) as unknown as PeerConnectionLike);
    peer.onicecandidate = (event) => {
      if (!event.candidate || !this.state.callId) return;
      void this.transport
        .emit(CALL_CLIENT_EVENTS.ice, {
          callId: this.state.callId,
          candidate: event.candidate.toJSON(),
        })
        .catch(() => undefined);
    };
    peer.ontrack = (event) => {
      const stream = event.streams[0] ?? new MediaStream([event.track]);
      this.opts.onRemoteStream(stream);
    };
    peer.oniceconnectionstatechange = () => {
      void this.handleIceState(peer.iceConnectionState);
    };
    if (this.localStream) {
      for (const track of this.localStream.getTracks()) peer.addTrack(track, this.localStream);
    }
    return peer;
  }

  private ensurePeer(): PeerConnectionLike {
    if (!this.peer) this.peer = this.createPeerConnection();
    return this.peer;
  }

  private rebuildPeer(): PeerConnectionLike {
    this.closePeer();
    this.pendingCandidates = [];
    return this.ensurePeer();
  }

  private closePeer(): void {
    if (this.peer) {
      this.peer.onicecandidate = null;
      this.peer.ontrack = null;
      this.peer.oniceconnectionstatechange = null;
      try {
        this.peer.close();
      } catch {
        // The connection may already be closed.
      }
      this.peer = null;
    }
  }

  // --- Timers ---------------------------------------------------------------

  private clearReconnectTimer(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private scheduleRestart(delayMs: number): void {
    if (this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.tryRestart();
    }, delayMs);
  }

  // --- Signaling ------------------------------------------------------------

  private async emit(event: string, payload: unknown): Promise<SignalingAck> {
    try {
      const ack = await this.transport.emit(event, payload);
      return (
        ack ?? {
          ok: false,
          error: { code: 'TIMEOUT', message: 'No answer from the call service.' },
        }
      );
    } catch {
      return {
        ok: false,
        error: { code: 'UNAVAILABLE', message: 'Not connected to the call service.' },
      };
    }
  }

  async startCall(peer: CallPeer): Promise<void> {
    if (
      this.state.phase !== 'idle' &&
      this.state.phase !== 'ended' &&
      this.state.phase !== 'failed' &&
      this.state.phase !== 'media-denied'
    ) {
      return;
    }
    this.resetMedia();
    this.dispatch({ type: 'media/requesting', peer, role: 'caller' });
    if (!(await this.acquireMedia())) return;
    try {
      await this.ensureIceConfig();
    } catch {
      this.dispatch({
        type: 'failed',
        message: 'Could not load the call configuration. Try again.',
      });
      this.resetMedia();
      return;
    }
    const ack = await this.emit(CALL_CLIENT_EVENTS.invite, { calleeUsername: peer.username });
    if (!ack.ok) {
      this.dispatch({ type: 'failed', message: ack.error.message });
      this.resetMedia();
      return;
    }
    const callId = ack.callId;
    if (!callId) {
      this.dispatch({ type: 'failed', message: 'The call service returned no call id.' });
      this.resetMedia();
      return;
    }
    this.dispatch({ type: 'outgoing', callId, peer });
  }

  async accept(): Promise<void> {
    const { callId, peer, phase } = this.state;
    if (phase !== 'incoming' || !callId || !peer) return;
    this.dispatch({ type: 'accepting', callId, peer });
    if (!(await this.acquireMedia())) {
      await this.emit(CALL_CLIENT_EVENTS.reject, { callId });
      this.resetMedia();
      return;
    }
    try {
      await this.ensureIceConfig();
    } catch {
      await this.emit(CALL_CLIENT_EVENTS.reject, { callId });
      this.dispatch({ type: 'failed', message: 'Could not load the call configuration.' });
      this.resetMedia();
      return;
    }
    const ack = await this.emit(CALL_CLIENT_EVENTS.accept, { callId });
    if (!ack.ok) {
      this.dispatch({ type: 'failed', message: ack.error.message });
      this.resetMedia();
    }
  }

  async reject(): Promise<void> {
    const { callId, phase, role } = this.state;
    if (phase !== 'incoming' || !callId || role !== 'callee') return;
    await this.emit(CALL_CLIENT_EVENTS.reject, { callId });
    // The callee declined: close the incoming dialog instead of showing an ended state.
    this.resetMedia();
    this.dispatch({ type: 'reset' });
  }

  async cancel(): Promise<void> {
    const { callId, phase, role } = this.state;
    if (phase !== 'ringing' || !callId || role !== 'caller') return;
    await this.emit(CALL_CLIENT_EVENTS.cancel, { callId });
    // The caller cancelled: close the waiting dialog instead of showing an ended state.
    this.resetMedia();
    this.dispatch({ type: 'reset' });
  }

  async hangup(): Promise<void> {
    const { callId, phase, role } = this.state;
    if (
      !callId ||
      phase === 'idle' ||
      phase === 'ended' ||
      phase === 'failed' ||
      phase === 'media-denied'
    ) {
      return;
    }
    if (phase === 'incoming') {
      await this.reject();
      return;
    }
    if (phase === 'ringing' && role === 'caller') {
      await this.cancel();
      return;
    }
    await this.emit(CALL_CLIENT_EVENTS.hangup, { callId });
    this.finish('hangup');
  }

  /** Closes a finished call overlay and returns to idle. */
  dismiss(): void {
    if (['ended', 'failed', 'media-denied', 'idle'].includes(this.state.phase)) {
      this.resetMedia();
      this.dispatch({ type: 'reset' });
    }
  }

  private finish(reason: CallEndReason | string): void {
    this.resetMedia();
    this.dispatch({ type: 'ended', reason });
  }

  private resetMedia(): void {
    this.clearReconnectTimer();
    this.closePeer();
    this.pendingCandidates = [];
    this.restartAttempts = 0;
    this.detachTrackListeners();
    if (this.localStream) {
      for (const track of this.localStream.getTracks()) track.stop();
    }
    this.localStream = null;
    this.opts.onLocalStream(null);
    this.opts.onRemoteStream(null);
  }

  // --- Negotiation ----------------------------------------------------------

  private async sendOffer(): Promise<void> {
    const callId = this.state.callId;
    if (!callId) return;
    const peer = this.ensurePeer();
    const offer = await peer.createOffer();
    await peer.setLocalDescription(offer);
    const ack = await this.emit(CALL_CLIENT_EVENTS.offer, {
      callId,
      sdp: { type: 'offer', sdp: offer.sdp ?? '' },
    });
    if (!ack.ok) this.failWith(ack.error.message);
  }

  private async flushCandidates(): Promise<void> {
    const peer = this.peer;
    if (!peer || !peer.remoteDescription) return;
    const queue = this.pendingCandidates;
    this.pendingCandidates = [];
    for (const candidate of queue) {
      try {
        await peer.addIceCandidate(candidate);
      } catch {
        // A candidate can fail to apply if the remote description changed; the ICE restart
        // will gather fresh candidates.
      }
    }
  }

  private async handleIceState(iceState: RTCIceConnectionState): Promise<void> {
    if (
      this.state.phase === 'ended' ||
      this.state.phase === 'failed' ||
      this.state.phase === 'idle'
    ) {
      return;
    }
    if (iceState === 'connected' || iceState === 'completed') {
      this.clearReconnectTimer();
      this.restartAttempts = 0;
      if (this.state.phase === 'connecting' || this.state.phase === 'reconnecting') {
        this.dispatch({ type: 'connected' });
      }
      return;
    }
    if (iceState === 'disconnected') {
      if (this.state.phase === 'connected' || this.state.phase === 'connecting') {
        this.dispatch({ type: 'reconnecting', notice: 'Connection is unstable. Reconnecting…' });
      }
      this.scheduleRestart(this.opts.iceRestartDelayMs ?? 4000);
      return;
    }
    if (iceState === 'failed') {
      if (this.state.phase === 'connected' || this.state.phase === 'connecting') {
        this.dispatch({ type: 'reconnecting', notice: 'Connection lost. Reconnecting…' });
      }
      await this.tryRestart();
    }
  }

  private async tryRestart(): Promise<void> {
    if (
      this.state.phase === 'ended' ||
      this.state.phase === 'failed' ||
      this.state.phase === 'idle'
    ) {
      return;
    }
    if (this.restartAttempts >= MAX_RESTART_ATTEMPTS) {
      this.failWith('The connection failed. Check your network and try again.');
      return;
    }
    this.restartAttempts += 1;
    this.dispatch({ type: 'reconnecting', notice: 'Connection lost. Reconnecting…' });
    const callId = this.state.callId;
    if (!callId) return;
    try {
      if (this.state.role === 'caller') {
        await this.ensureIceConfig().catch(() => undefined);
        if (this.peer) this.peer.restartIce?.();
        await this.sendOffer();
      } else {
        const ack = await this.emit(CALL_CLIENT_EVENTS.rejoin, { callId });
        if (!ack.ok) this.failWith(ack.error.message);
      }
    } catch {
      this.failWith('The connection could not be restored.');
    }
  }

  private failWith(message: string): void {
    void this.emit(CALL_CLIENT_EVENTS.hangup, { callId: this.state.callId }).catch(() => undefined);
    this.resetMedia();
    this.dispatch({ type: 'failed', message });
  }

  // --- Incoming server events ----------------------------------------------

  async handleServerEvent(event: string, rawPayload: unknown): Promise<void> {
    const payload = (rawPayload ?? {}) as IncomingPayload;
    const callId = payload.callId;

    switch (event) {
      case CALL_SERVER_EVENTS.incoming: {
        if (!callId || !payload.from) return;
        const busy = !['idle', 'ended', 'failed', 'media-denied'].includes(this.state.phase);
        if (busy) return;
        this.resetMedia();
        this.dispatch({
          type: 'incoming',
          callId,
          peer: payload.from,
        });
        return;
      }
      case CALL_SERVER_EVENTS.ringing: {
        if (!callId || !payload.peer) return;
        const busy = !['idle', 'ended', 'failed', 'media-denied'].includes(this.state.phase);
        if (busy) return;
        if (this.localStream) {
          // Reuse the preview stream started by the Start button instead of asking again.
          this.clearReconnectTimer();
          this.closePeer();
          this.pendingCandidates = [];
          this.restartAttempts = 0;
        } else {
          this.resetMedia();
          if (!(await this.acquireMedia())) return;
        }
        try {
          await this.ensureIceConfig();
        } catch {
          this.dispatch({ type: 'failed', message: 'Could not load the call configuration.' });
          this.resetMedia();
          return;
        }
        this.dispatch({ type: 'outgoing', callId, peer: payload.peer });
        return;
      }
      case CALL_SERVER_EVENTS.active: {
        if (!callId || !payload.peer || !payload.role || !payload.status) return;
        const busyWithOther =
          this.state.callId &&
          this.state.callId !== callId &&
          this.state.phase !== 'ended' &&
          this.state.phase !== 'idle' &&
          this.state.phase !== 'failed';
        if (busyWithOther) return;
        this.dispatch({
          type: 'restore',
          callId,
          peer: payload.peer,
          role: payload.role,
        });
        if (!(await this.acquireMedia())) {
          await this.emit(CALL_CLIENT_EVENTS.hangup, { callId });
          return;
        }
        try {
          await this.ensureIceConfig();
        } catch {
          this.failWith('Could not load the call configuration.');
          return;
        }
        if (payload.status === 'ringing') {
          this.dispatch({ type: 'outgoing', callId, peer: payload.peer });
          return;
        }
        if (payload.role === 'caller') {
          try {
            await this.rebuildAndOffer();
          } catch {
            this.failWith('The call could not be restored.');
          }
        } else {
          const ack = await this.emit(CALL_CLIENT_EVENTS.rejoin, { callId });
          if (!ack.ok) this.failWith(ack.error.message);
        }
        return;
      }
      case CALL_SERVER_EVENTS.accepted: {
        if (!callId || callId !== this.state.callId || this.state.role !== 'caller') return;
        this.dispatch({ type: 'connecting' });
        try {
          this.ensurePeer();
          await this.sendOffer();
        } catch {
          this.failWith('The call could not be started.');
        }
        return;
      }
      case CALL_SERVER_EVENTS.rejected: {
        if (!callId || callId !== this.state.callId) return;
        this.finish('rejected');
        return;
      }
      case CALL_SERVER_EVENTS.cancelled: {
        if (!callId || callId !== this.state.callId) return;
        this.finish('cancelled');
        return;
      }
      case CALL_SERVER_EVENTS.offer: {
        if (!callId || callId !== this.state.callId || !payload.sdp) return;
        try {
          const peer = this.ensurePeer();
          if (this.state.phase !== 'connected' && this.state.phase !== 'reconnecting') {
            this.dispatch({ type: 'connecting' });
          }
          await peer.setRemoteDescription(payload.sdp as RTCSessionDescriptionInit);
          await this.flushCandidates();
          const answer = await peer.createAnswer();
          await peer.setLocalDescription(answer);
          const ack = await this.emit(CALL_CLIENT_EVENTS.answer, {
            callId,
            sdp: { type: 'answer', sdp: answer.sdp ?? '' },
          });
          if (!ack.ok) this.failWith(ack.error.message);
        } catch {
          this.failWith('The call could not be connected.');
        }
        return;
      }
      case CALL_SERVER_EVENTS.answer: {
        if (
          !callId ||
          callId !== this.state.callId ||
          this.state.role !== 'caller' ||
          !payload.sdp
        ) {
          return;
        }
        try {
          const peer = this.ensurePeer();
          await peer.setRemoteDescription(payload.sdp as RTCSessionDescriptionInit);
          await this.flushCandidates();
        } catch {
          this.failWith('The call could not be connected.');
        }
        return;
      }
      case CALL_SERVER_EVENTS.ice: {
        if (!callId || callId !== this.state.callId || !payload.candidate) return;
        if (this.peer && this.peer.remoteDescription) {
          try {
            await this.peer.addIceCandidate(payload.candidate);
          } catch {
            // Ignore stale candidates; ICE restart gathers new ones.
          }
        } else {
          this.pendingCandidates.push(payload.candidate);
        }
        return;
      }
      case CALL_SERVER_EVENTS.peerRejoined: {
        if (!callId || callId !== this.state.callId) return;
        if (this.state.role !== 'caller') return;
        this.dispatch({ type: 'reconnecting', notice: 'Reconnecting…' });
        try {
          await this.rebuildAndOffer();
        } catch {
          this.failWith('The call could not be restored.');
        }
        return;
      }
      case CALL_SERVER_EVENTS.ended: {
        if (!callId || callId !== this.state.callId) return;
        this.resetMedia();
        // A remote `hangup` is the other person leaving; the local user did not end it.
        const reason = payload.reason === 'hangup' ? 'peer_left' : (payload.reason ?? 'hangup');
        this.dispatch({ type: 'ended', reason });
        return;
      }
      default:
        return;
    }
  }

  private async rebuildAndOffer(): Promise<void> {
    this.rebuildPeer();
    await this.sendOffer();
  }

  /** Called by the provider when the signaling socket drops or comes back. */
  handleSocketEvent(event: 'disconnect' | 'connect'): void {
    if (event === 'disconnect') {
      if (['ringing', 'connecting', 'connected', 'reconnecting'].includes(this.state.phase)) {
        this.dispatch({
          type: 'reconnecting',
          notice: 'Connection to the call service was lost. Reconnecting…',
        });
      }
    }
  }

  // --- Local controls -------------------------------------------------------

  toggleMic(): void {
    const track = this.localStream?.getAudioTracks()[0];
    if (!track) return;
    track.enabled = !track.enabled;
    this.dispatch({ type: 'local/mic', on: track.enabled });
  }

  toggleCamera(): void {
    const track = this.localStream?.getVideoTracks()[0];
    if (!track) return;
    track.enabled = !track.enabled;
    this.dispatch({ type: 'local/camera', on: track.enabled });
  }

  private replaceTrack(kind: 'audio' | 'video', newTrack: MediaStreamTrack): void {
    const oldTracks =
      kind === 'audio' ? this.localStream?.getAudioTracks() : this.localStream?.getVideoTracks();
    const oldTrack = oldTracks?.[0] ?? null;
    if (this.peer) {
      const sender = this.peer.getSenders().find((item) => item.track?.kind === kind);
      if (sender) void sender.replaceTrack(newTrack).catch(() => undefined);
    }
    oldTrack?.stop();
    if (oldTrack) {
      const handler = this.trackEndedHandlers.get(oldTrack);
      if (handler) oldTrack.removeEventListener?.('ended', handler);
      this.trackEndedHandlers.delete(oldTrack);
      this.localStream?.removeTrack(oldTrack);
    }
    this.localStream?.addTrack(newTrack);
    this.attachTrackListeners(new MediaStream([newTrack]));
    const copy = new MediaStream(this.localStream?.getTracks() ?? [newTrack]);
    this.localStream = copy;
    this.opts.onLocalStream(copy);
    if (kind === 'video') this.dispatch({ type: 'local/camera', on: true });
    else this.dispatch({ type: 'local/mic', on: true });
  }

  async switchDevice(kind: 'audio' | 'video', deviceId: string): Promise<void> {
    const constraints: MediaStreamConstraints =
      kind === 'audio'
        ? { audio: { deviceId: { exact: deviceId } } }
        : { video: { deviceId: { exact: deviceId } } };
    const stream = await this.media.getUserMedia(constraints);
    const track = stream.getTracks()[0];
    if (!track) return;
    this.replaceTrack(kind, track);
    this.opts.onDevicesChanged?.();
  }

  private async handleTrackEnded(kind: string): Promise<void> {
    if (
      ['idle', 'ended', 'failed', 'media-denied', 'incoming', 'requesting-media'].includes(
        this.state.phase,
      )
    ) {
      return;
    }
    const mediaKind: 'audio' | 'video' = kind === 'audio' ? 'audio' : 'video';
    const label = mediaKind === 'audio' ? 'Microphone' : 'Camera';
    try {
      const stream = await this.media.getUserMedia(
        mediaKind === 'audio' ? { audio: true } : { video: true },
      );
      const fallback = stream.getTracks()[0];
      if (fallback) {
        this.replaceTrack(mediaKind, fallback);
        this.dispatch({
          type: 'local/notice',
          notice: `${label} changed. Using the default device.`,
        });
      }
    } catch {
      if (mediaKind === 'audio') this.dispatch({ type: 'local/mic', on: false });
      else this.dispatch({ type: 'local/camera', on: false });
      this.dispatch({
        type: 'local/notice',
        notice: `${label} was disconnected and no other device is available.`,
      });
    }
    this.opts.onDevicesChanged?.();
  }

  /** Releases media and connections; used when the signed-in member logs out. */
  dispose(): void {
    this.resetMedia();
  }
}
