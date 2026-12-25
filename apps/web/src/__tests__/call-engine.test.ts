import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SignalingAck } from '@kismet/realtime';
import {
  CallEngine,
  callReducer,
  initialCallState,
  type CallEngineOptions,
  type CallPeer,
  type CallState,
  type MediaDevicesLike,
  type PeerConnectionLike,
} from '../lib/call-engine';

const CALL_ID = '11111111-1111-4111-8111-111111111111';

class FakeTrack {
  readonly kind: 'audio' | 'video';
  enabled = true;
  stopped = false;
  readyState: 'live' | 'ended' = 'live';
  private listeners = new Set<() => void>();

  constructor(kind: 'audio' | 'video') {
    this.kind = kind;
  }

  stop(): void {
    this.stopped = true;
    this.readyState = 'ended';
  }

  addEventListener(type: string, listener: () => void): void {
    if (type === 'ended') this.listeners.add(listener);
  }

  removeEventListener(type: string, listener: () => void): void {
    if (type === 'ended') this.listeners.delete(listener);
  }

  emitEnded(): void {
    this.readyState = 'ended';
    for (const listener of [...this.listeners]) listener();
  }
}

class FakeStream {
  private tracks: FakeTrack[];
  constructor(tracks: FakeTrack[] = []) {
    this.tracks = [...tracks];
  }
  getTracks(): FakeTrack[] {
    return [...this.tracks];
  }
  getAudioTracks(): FakeTrack[] {
    return this.tracks.filter((track) => track.kind === 'audio');
  }
  getVideoTracks(): FakeTrack[] {
    return this.tracks.filter((track) => track.kind === 'video');
  }
  addTrack(track: FakeTrack): void {
    this.tracks.push(track);
  }
  removeTrack(track: FakeTrack): void {
    this.tracks = this.tracks.filter((item) => item !== track);
  }
}

class FakeSender {
  track: FakeTrack | null;
  replaceTrackCalls: Array<FakeTrack | null> = [];
  constructor(track: FakeTrack) {
    this.track = track;
  }
  async replaceTrack(track: FakeTrack | null): Promise<void> {
    this.track = track;
    this.replaceTrackCalls.push(track);
  }
}

class FakePeerConnection {
  static instances: FakePeerConnection[] = [];
  readonly config: RTCConfiguration;
  localDescription: RTCSessionDescriptionInit | null = null;
  remoteDescription: RTCSessionDescriptionInit | null = null;
  iceConnectionState: RTCIceConnectionState = 'new';
  onicecandidate: ((event: { candidate: RTCIceCandidate | null }) => void) | null = null;
  ontrack: ((event: { streams: MediaStream[]; track: MediaStreamTrack }) => void) | null = null;
  oniceconnectionstatechange: (() => void) | null = null;
  senders: FakeSender[] = [];
  addedCandidates: RTCIceCandidateInit[] = [];
  closed = false;
  restartIceCalls = 0;

  constructor(config: RTCConfiguration) {
    this.config = config;
  }
  addTrack(track: FakeTrack): void {
    this.senders.push(new FakeSender(track));
  }
  getSenders(): FakeSender[] {
    return this.senders;
  }
  async createOffer(): Promise<RTCSessionDescriptionInit> {
    return { type: 'offer', sdp: 'offer-sdp' };
  }
  async createAnswer(): Promise<RTCSessionDescriptionInit> {
    return { type: 'answer', sdp: 'answer-sdp' };
  }
  async setLocalDescription(description: RTCSessionDescriptionInit): Promise<void> {
    this.localDescription = description;
  }
  async setRemoteDescription(description: RTCSessionDescriptionInit): Promise<void> {
    this.remoteDescription = description;
  }
  async addIceCandidate(candidate: RTCIceCandidateInit): Promise<void> {
    this.addedCandidates.push(candidate);
  }
  restartIce(): void {
    this.restartIceCalls += 1;
  }
  close(): void {
    this.closed = true;
  }
  setIce(state: RTCIceConnectionState): void {
    this.iceConnectionState = state;
    this.oniceconnectionstatechange?.();
  }
}

class FakeTransport {
  emitted: Array<{ event: string; payload: unknown }> = [];
  responder: (event: string, payload: unknown) => SignalingAck = (event) =>
    event === 'call.invite' ? { ok: true, callId: CALL_ID } : { ok: true };

  async emit(event: string, payload: unknown): Promise<SignalingAck> {
    this.emitted.push({ event, payload });
    return this.responder(event, payload);
  }
  last(event: string): { event: string; payload: unknown } | undefined {
    return [...this.emitted].reverse().find((item) => item.event === event);
  }
  count(event: string): number {
    return this.emitted.filter((item) => item.event === event).length;
  }
}

function peer(overrides: Partial<CallPeer> = {}): CallPeer {
  return { username: 'noah', displayName: 'Noah Kim', avatarUrl: null, ...overrides };
}

function setup(mediaOverride?: Partial<MediaDevicesLike>) {
  const transport = new FakeTransport();
  const states: CallState[] = [];
  let local: FakeStream | null = null;
  let remote: FakeStream | null = null;
  const getUserMedia = vi.fn(async (constraints: MediaStreamConstraints) => {
    if (constraints.audio && !constraints.video) {
      return new FakeStream([new FakeTrack('audio')]);
    }
    if (constraints.video && !constraints.audio) {
      return new FakeStream([new FakeTrack('video')]);
    }
    return new FakeStream([new FakeTrack('audio'), new FakeTrack('video')]);
  });
  FakePeerConnection.instances = [];
  const options: CallEngineOptions = {
    transport,
    fetchIceConfig: async () => ({
      iceServers: [{ urls: 'turn:turn.example.test:3478', username: 'user', credential: 'pass' }],
      iceTransportPolicy: 'relay',
    }),
    mediaDevices: {
      getUserMedia: getUserMedia as unknown as MediaDevicesLike['getUserMedia'],
      ...mediaOverride,
    },
    createPeer: (config) => {
      const pc = new FakePeerConnection(config);
      FakePeerConnection.instances.push(pc);
      return pc as unknown as PeerConnectionLike;
    },
    onChange: (state) => states.push(state),
    onLocalStream: (stream) => {
      local = stream as unknown as FakeStream | null;
    },
    onRemoteStream: (stream) => {
      remote = stream as unknown as FakeStream | null;
    },
  };
  const engine = new CallEngine(options);
  return {
    engine,
    transport,
    states,
    getUserMedia,
    pcs: FakePeerConnection.instances,
    local: () => local,
    remote: () => remote,
  };
}

async function startConnectedCall() {
  const ctx = setup();
  await ctx.engine.startCall(peer());
  await ctx.engine.handleServerEvent('call.accepted', { callId: CALL_ID });
  await ctx.engine.handleServerEvent('call.answer', {
    callId: CALL_ID,
    sdp: { type: 'answer', sdp: 'answer-sdp' },
  });
  const pc = ctx.pcs[0];
  if (!pc) throw new Error('Expected a peer connection');
  pc.setIce('connected');
  return { ...ctx, pc };
}

beforeEach(() => {
  vi.stubGlobal('MediaStream', FakeStream);
});

describe('callReducer', () => {
  it('handles the incoming to accepted to ended path', () => {
    let state = callReducer(initialCallState, {
      type: 'incoming',
      callId: CALL_ID,
      peer: peer({ username: 'mira', displayName: 'Mira Lane' }),
    });
    expect(state.phase).toBe('incoming');
    expect(state.role).toBe('callee');

    state = callReducer(state, {
      type: 'accepting',
      callId: CALL_ID,
      peer: peer({ username: 'mira', displayName: 'Mira Lane' }),
    });
    expect(state.phase).toBe('connecting');

    state = callReducer(state, { type: 'connected' });
    expect(state.phase).toBe('connected');

    state = callReducer(state, { type: 'reconnecting', notice: 'Connection lost. Reconnecting…' });
    expect(state.phase).toBe('reconnecting');
    expect(state.notice).toMatch(/Reconnecting/);

    state = callReducer(state, { type: 'ended', reason: 'peer_left' });
    expect(state.phase).toBe('ended');
    expect(state.endReason).toBe('peer_left');
    expect(state.notice).toBeNull();
  });

  it('tracks local controls, notices and terminal error phases', () => {
    let state = callReducer(initialCallState, { type: 'outgoing', callId: CALL_ID, peer: peer() });
    state = callReducer(state, { type: 'local/mic', on: false });
    state = callReducer(state, { type: 'local/camera', on: false });
    state = callReducer(state, { type: 'local/notice', notice: 'Camera changed.' });
    expect(state.phase).toBe('ringing');
    expect(state.micOn).toBe(false);
    expect(state.cameraOn).toBe(false);
    expect(state.notice).toBe('Camera changed.');

    const denied = callReducer(state, { type: 'media/denied', message: 'Blocked' });
    expect(denied.phase).toBe('media-denied');
    expect(denied.error).toBe('Blocked');

    const failed = callReducer(state, { type: 'failed', message: 'Connection failed' });
    expect(failed.phase).toBe('failed');
    expect(callReducer(failed, { type: 'reset' })).toEqual(initialCallState);
  });
});

describe('CallEngine', () => {
  it('reports a denied camera permission without sending any signal', async () => {
    const ctx = setup({
      getUserMedia: vi.fn(async () => {
        throw Object.assign(new Error('denied'), { name: 'NotAllowedError' });
      }),
    });
    await ctx.engine.startCall(peer());
    expect(ctx.engine.getState().phase).toBe('media-denied');
    expect(ctx.engine.getState().error).toMatch(/blocked/i);
    expect(ctx.transport.emitted).toHaveLength(0);
  });

  it('calls, negotiates, connects, toggles media and hangs up as the caller', async () => {
    const ctx = await startConnectedCall();
    const { engine, transport, pcs } = ctx;
    const pc = pcs[0]!;

    expect(pc.config.iceTransportPolicy).toBe('relay');
    expect(pc.config.iceServers).toEqual([
      { urls: 'turn:turn.example.test:3478', username: 'user', credential: 'pass' },
    ]);
    expect(transport.last('call.invite')?.payload).toEqual({ calleeUsername: 'noah' });
    expect(transport.last('call.offer')?.payload).toMatchObject({
      callId: CALL_ID,
      sdp: { type: 'offer', sdp: 'offer-sdp' },
    });
    expect(pc.localDescription?.type).toBe('offer');
    expect(pc.remoteDescription?.sdp).toBe('answer-sdp');
    expect(pc.senders.map((sender) => sender.track?.kind).sort()).toEqual(['audio', 'video']);
    expect(engine.getState().phase).toBe('connected');

    // Local ICE candidates are relayed to the other participant.
    pc.onicecandidate?.({
      candidate: { toJSON: () => ({ candidate: 'candidate:local' }) } as unknown as RTCIceCandidate,
    });
    expect(transport.last('call.ice')?.payload).toEqual({
      callId: CALL_ID,
      candidate: { candidate: 'candidate:local' },
    });

    // Remote media arrives through ontrack.
    const remoteStream = new FakeStream([new FakeTrack('video')]) as unknown as MediaStream;
    const remoteTrack = new FakeTrack('video') as unknown as MediaStreamTrack;
    pc.ontrack?.({ streams: [remoteStream], track: remoteTrack });
    expect(ctx.remote()).toBe(remoteStream);

    // Mute and camera toggles only change track.enabled; they do not renegotiate.
    const audioTrack = ctx.local()?.getAudioTracks()[0];
    const videoTrack = ctx.local()?.getVideoTracks()[0];
    engine.toggleMic();
    expect(audioTrack?.enabled).toBe(false);
    expect(engine.getState().micOn).toBe(false);
    engine.toggleCamera();
    expect(videoTrack?.enabled).toBe(false);
    expect(engine.getState().cameraOn).toBe(false);

    await engine.hangup();
    expect(transport.last('call.hangup')?.payload).toEqual({ callId: CALL_ID });
    expect(engine.getState().phase).toBe('ended');
    expect(engine.getState().endReason).toBe('hangup');
    expect(pc.closed).toBe(true);
    expect(audioTrack?.stopped).toBe(true);
    expect(ctx.local()).toBeNull();
  });

  it('prepares camera and mic on Start and reuses that stream when the match rings', async () => {
    const ctx = setup();
    const prepared = await ctx.engine.prepareMedia();
    expect(prepared).toBe(true);
    expect(ctx.getUserMedia).toHaveBeenCalledTimes(1);
    expect(ctx.local()).toBeTruthy();
    const firstStream = ctx.local();

    await ctx.engine.handleServerEvent('call.ringing', {
      callId: CALL_ID,
      peer: peer(),
    });
    expect(ctx.engine.getState().phase).toBe('ringing');
    expect(ctx.getUserMedia).toHaveBeenCalledTimes(1);
    expect(ctx.local()).toBe(firstStream);
  });

  it('stops preview media when the member cancels the queue', async () => {
    const ctx = setup();
    await ctx.engine.prepareMedia();
    const stream = ctx.local();
    ctx.engine.stopPreview();
    expect(stream?.getTracks().every((track) => track.stopped)).toBe(true);
    expect(ctx.local()).toBeNull();
  });

  it('accepts as the callee, answers the offer and applies queued ICE candidates', async () => {
    const ctx = setup();
    const { engine, transport } = ctx;

    await engine.handleServerEvent('call.incoming', {
      callId: CALL_ID,
      from: { id: '22222222-2222-4222-8222-222222222222', ...peer({ username: 'mira' }) },
    });
    expect(engine.getState().phase).toBe('incoming');
    expect(ctx.getUserMedia).not.toHaveBeenCalled();

    await engine.accept();
    expect(transport.last('call.accept')?.payload).toEqual({ callId: CALL_ID });
    expect(engine.getState().phase).toBe('connecting');
    // The callee builds its connection only when the caller's offer arrives.
    expect(ctx.pcs).toHaveLength(0);

    // A candidate that arrives before the offer is queued and applied after it.
    await engine.handleServerEvent('call.ice', {
      callId: CALL_ID,
      candidate: { candidate: 'candidate:early' },
    });
    expect(ctx.pcs).toHaveLength(0);

    await engine.handleServerEvent('call.offer', {
      callId: CALL_ID,
      sdp: { type: 'offer', sdp: 'remote-offer-sdp' },
    });
    const pc = ctx.pcs[0]!;
    expect(pc.remoteDescription?.sdp).toBe('remote-offer-sdp');
    expect(transport.last('call.answer')?.payload).toMatchObject({
      callId: CALL_ID,
      sdp: { type: 'answer', sdp: 'answer-sdp' },
    });
    expect(pc.addedCandidates).toEqual([{ candidate: 'candidate:early' }]);

    pc.setIce('connected');
    expect(engine.getState().phase).toBe('connected');

    // A later candidate is applied directly.
    await engine.handleServerEvent('call.ice', {
      callId: CALL_ID,
      candidate: { candidate: 'candidate:late' },
    });
    expect(pc.addedCandidates).toHaveLength(2);
  });

  it('reports rejection and remote hangup as ended calls', async () => {
    const rejected = setup();
    await rejected.engine.startCall(peer());
    await rejected.engine.handleServerEvent('call.rejected', { callId: CALL_ID });
    expect(rejected.engine.getState().phase).toBe('ended');
    expect(rejected.engine.getState().endReason).toBe('rejected');
    expect(rejected.local()).toBeNull();

    const { engine } = await startConnectedCall();
    await engine.handleServerEvent('call.ended', { callId: CALL_ID, reason: 'peer_left' });
    expect(engine.getState().phase).toBe('ended');
    expect(engine.getState().endReason).toBe('peer_left');

    // The other side hanging up is shown as the other person leaving the call.
    const remote = await startConnectedCall();
    await remote.engine.handleServerEvent('call.ended', { callId: CALL_ID, reason: 'hangup' });
    expect(remote.engine.getState().phase).toBe('ended');
    expect(remote.engine.getState().endReason).toBe('peer_left');

    // Declining an incoming call closes the dialog for the callee.
    const incoming = setup();
    await incoming.engine.handleServerEvent('call.incoming', {
      callId: CALL_ID,
      from: { id: '22222222-2222-4222-8222-222222222222', ...peer({ username: 'mira' }) },
    });
    await incoming.engine.reject();
    expect(incoming.transport.last('call.reject')?.payload).toEqual({ callId: CALL_ID });
    expect(incoming.engine.getState().phase).toBe('idle');
    expect(incoming.engine.getState().callId).toBeNull();
  });

  it('restarts ICE and renegotiates when the connection fails, then gives up after retries', async () => {
    const ctx = await startConnectedCall();
    const { engine, transport, pc } = ctx;

    pc.setIce('failed');
    await vi.waitFor(() => expect(transport.count('call.offer')).toBe(2));
    expect(pc.restartIceCalls).toBe(1);
    expect(engine.getState().phase).toBe('reconnecting');

    pc.setIce('failed');
    await vi.waitFor(() => expect(transport.count('call.offer')).toBe(3));
    pc.setIce('failed');
    await vi.waitFor(() => expect(transport.count('call.offer')).toBe(4));
    pc.setIce('failed');
    await vi.waitFor(() => expect(engine.getState().phase).toBe('failed'));
    expect(engine.getState().error).toMatch(/connection failed/i);
    expect(transport.count('call.hangup')).toBe(1);
  });

  it('restores a call after a refresh: the callee rejoins and answers a fresh offer', async () => {
    const ctx = setup();
    const { engine, transport } = ctx;
    const remotePeer = peer({ id: '22222222-2222-4222-8222-222222222222', username: 'mira' });

    await engine.handleServerEvent('call.active', {
      callId: CALL_ID,
      role: 'callee',
      status: 'accepted',
      peer: remotePeer,
    });
    expect(engine.getState().phase).toBe('reconnecting');
    expect(transport.last('call.rejoin')?.payload).toEqual({ callId: CALL_ID });

    await engine.handleServerEvent('call.offer', {
      callId: CALL_ID,
      sdp: { type: 'offer', sdp: 'after-refresh-offer' },
    });
    const pc = ctx.pcs[0]!;
    expect(pc.remoteDescription?.sdp).toBe('after-refresh-offer');
    expect(transport.last('call.answer')?.payload).toMatchObject({ callId: CALL_ID });
    pc.setIce('connected');
    expect(engine.getState().phase).toBe('connected');
  });

  it('rebuilds the connection and sends a new offer when the caller is told the peer rejoined', async () => {
    const ctx = await startConnectedCall();
    const oldPc = ctx.pcs[0]!;
    await ctx.engine.handleServerEvent('call.peer_rejoined', { callId: CALL_ID });
    expect(oldPc.closed).toBe(true);
    expect(ctx.pcs).toHaveLength(2);
    expect(ctx.transport.last('call.offer')?.payload).toMatchObject({ callId: CALL_ID });
    expect(ctx.engine.getState().phase).toBe('reconnecting');
  });

  it('switches devices mid-call and falls back to the default device when one is unplugged', async () => {
    const ctx = await startConnectedCall();
    const { engine, transport } = ctx;
    const pc = ctx.pcs[0]!;
    const oldVideo = ctx.local()?.getVideoTracks()[0];

    await engine.switchDevice('video', 'camera-two');
    expect(ctx.getUserMedia).toHaveBeenLastCalledWith({
      video: { deviceId: { exact: 'camera-two' } },
    });
    expect(oldVideo?.stopped).toBe(true);
    const videoSender = pc.getSenders().find((sender) => sender.track?.kind === 'video');
    expect(videoSender?.replaceTrackCalls).toHaveLength(1);
    const newVideo = ctx.local()?.getVideoTracks()[0];
    expect(newVideo).not.toBe(oldVideo);

    // Unplug: the ended track triggers a fallback to the default video device.
    newVideo?.emitEnded();
    await vi.waitFor(() => expect(ctx.getUserMedia).toHaveBeenLastCalledWith({ video: true }));
    await vi.waitFor(() => expect(engine.getState().notice).toMatch(/Camera changed/));
    expect(ctx.local()?.getVideoTracks()[0]).not.toBe(newVideo);
    // The call stays up; no hangup was sent.
    expect(transport.count('call.hangup')).toBe(0);
    expect(engine.getState().phase).toBe('connected');
  });

  it('shows a reconnecting state when the signaling socket drops', async () => {
    const ctx = await startConnectedCall();
    ctx.engine.handleSocketEvent('disconnect');
    expect(ctx.engine.getState().phase).toBe('reconnecting');
    expect(ctx.engine.getState().notice).toMatch(/call service was lost/);
  });
});
