import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { io, type Socket } from 'socket.io-client';
import { CALL_SERVER_EVENTS, type SignalingAck } from '@kismet/realtime';
import { apiRequest } from './api';
import { useAuth } from './auth';
import {
  CallEngine,
  initialCallState,
  type CallPeer,
  type CallState,
  type IceConfig,
} from './call-engine';

export interface CallDevices {
  cameras: MediaDeviceInfo[];
  microphones: MediaDeviceInfo[];
}

export interface CallContextValue {
  state: CallState;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  devices: CallDevices;
  startCall(peer: CallPeer): Promise<void>;
  accept(): Promise<void>;
  reject(): Promise<void>;
  cancel(): Promise<void>;
  hangup(): Promise<void>;
  dismiss(): void;
  prepareMedia(): Promise<boolean>;
  stopPreview(): void;
  toggleMic(): void;
  toggleCamera(): void;
  switchDevice(kind: 'audio' | 'video', deviceId: string): Promise<void>;
}

const CallContext = createContext<CallContextValue | null>(null);

const NO_DEVICES: CallDevices = { cameras: [], microphones: [] };

/**
 * Owns the authenticated Socket.IO connection used for call signaling and the call engine.
 * Call UI is shown by CallOverlay; this provider survives route changes, so an incoming
 * call reaches the member on any page.
 */
export function CallProvider({ children }: { children: ReactNode }) {
  const { me } = useAuth();
  const userId = me?.user.id ?? null;
  // Remount per signed-in user so a sign-out or account switch always clears call state.
  return (
    <CallSession key={userId ?? 'signed-out'} userId={userId}>
      {children}
    </CallSession>
  );
}

function CallSession({ children, userId }: { children: ReactNode; userId: string | null }) {
  const [state, setState] = useState<CallState>(initialCallState);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [devices, setDevices] = useState<CallDevices>(NO_DEVICES);
  const engineRef = useRef<CallEngine | null>(null);

  const refreshDevices = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) return;
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      setDevices({
        cameras: list.filter((device) => device.kind === 'videoinput'),
        microphones: list.filter((device) => device.kind === 'audioinput'),
      });
    } catch {
      // The device list is optional; the call still works with the default devices.
    }
  }, []);

  useEffect(() => {
    if (!userId) return;

    const socket: Socket = io({
      path: '/socket.io',
      withCredentials: true,
      transports: ['websocket', 'polling'],
    });

    const emit = (event: string, payload: unknown): Promise<SignalingAck> =>
      new Promise((resolve) => {
        if (!socket.connected) {
          resolve({
            ok: false,
            error: {
              code: 'UNAVAILABLE',
              message: 'Not connected to the call service. Check your connection and try again.',
            },
          });
          return;
        }
        socket
          .timeout(8000)
          .emit(event, payload, (error: Error | null, response: SignalingAck | undefined) => {
            if (error) {
              resolve({
                ok: false,
                error: { code: 'TIMEOUT', message: 'The call service did not answer. Try again.' },
              });
            } else if (!response) {
              resolve({
                ok: false,
                error: {
                  code: 'INVALID_RESPONSE',
                  message: 'Unexpected answer from the call service.',
                },
              });
            } else {
              resolve(response);
            }
          });
      });

    const engine = new CallEngine({
      transport: { emit },
      fetchIceConfig: () => apiRequest<IceConfig>('/api/v1/rtc/ice-servers'),
      onChange: setState,
      onLocalStream: setLocalStream,
      onRemoteStream: setRemoteStream,
      onDevicesChanged: () => void refreshDevices(),
    });
    engineRef.current = engine;

    socket.on('connect', () => {
      document.documentElement.dataset.signaling = 'connected';
      engine.handleSocketEvent('connect');
    });
    socket.on('disconnect', () => {
      document.documentElement.dataset.signaling = 'disconnected';
      engine.handleSocketEvent('disconnect');
    });
    for (const event of Object.values(CALL_SERVER_EVENTS)) {
      socket.on(event, (payload: unknown) => {
        void engine.handleServerEvent(event, payload);
      });
    }
    const onDeviceChange = () => void refreshDevices();
    navigator.mediaDevices?.addEventListener?.('devicechange', onDeviceChange);

    return () => {
      navigator.mediaDevices?.removeEventListener?.('devicechange', onDeviceChange);
      socket.removeAllListeners();
      socket.disconnect();
      delete document.documentElement.dataset.signaling;
      engine.dispose();
      if (engineRef.current === engine) engineRef.current = null;
    };
  }, [userId, refreshDevices]);

  const value = useMemo<CallContextValue>(
    () => ({
      state,
      localStream,
      remoteStream,
      devices,
      startCall: async (peer) => {
        await engineRef.current?.startCall(peer);
      },
      accept: async () => {
        await engineRef.current?.accept();
      },
      reject: async () => {
        await engineRef.current?.reject();
      },
      cancel: async () => {
        await engineRef.current?.cancel();
      },
      hangup: async () => {
        await engineRef.current?.hangup();
      },
      dismiss: () => engineRef.current?.dismiss(),
      prepareMedia: async () => (await engineRef.current?.prepareMedia()) ?? false,
      stopPreview: () => engineRef.current?.stopPreview(),
      toggleMic: () => engineRef.current?.toggleMic(),
      toggleCamera: () => engineRef.current?.toggleCamera(),
      switchDevice: async (kind, deviceId) => {
        try {
          await engineRef.current?.switchDevice(kind, deviceId);
        } catch {
          setState((current) => ({
            ...current,
            notice: 'That device could not be used. Keeping the current one.',
          }));
        }
      },
    }),
    [state, localStream, remoteStream, devices],
  );

  return <CallContext.Provider value={value}>{children}</CallContext.Provider>;
}

export function useCall(): CallContextValue {
  const context = useContext(CallContext);
  if (!context) throw new Error('useCall must be used inside CallProvider');
  return context;
}
