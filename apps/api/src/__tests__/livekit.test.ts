import { describe, expect, it } from 'vitest';
import { createLiveKitAdapter, namespacedRoomName } from '../services/livekit.js';

const ROOM_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const SECRET = 'super_secret_livekit_key_at_least_32_chars_long';

describe('LiveKit adapter', () => {
  it('reports an honest unconfigured state and refuses to mint tokens', async () => {
    const adapter = createLiveKitAdapter({
      enabled: false,
      url: 'ws://localhost:7880',
      apiKey: 'devkey',
      apiSecret: SECRET,
    });
    expect(adapter.configured).toBe(false);
    expect(adapter.getPublicConfig()).toEqual({ configured: false, url: null });
    await expect(
      adapter.mintToken({ roomId: ROOM_ID, userId: USER_ID, displayName: 'Mira', role: 'host' }),
    ).resolves.toBeNull();
    expect(await adapter.endRoom(namespacedRoomName(ROOM_ID))).toBe(false);
  });

  it('mints a room-scoped host token with identity = user id and admin grant', async () => {
    const adapter = createLiveKitAdapter({
      enabled: true,
      url: 'ws://localhost:7880',
      apiKey: 'test-key',
      apiSecret: SECRET,
    });
    expect(adapter.getPublicConfig()).toEqual({ configured: true, url: 'ws://localhost:7880' });
    const result = await adapter.mintToken({
      roomId: ROOM_ID,
      userId: USER_ID,
      displayName: 'Mira',
      role: 'host',
    });
    expect(result).not.toBeNull();
    const token = result!;
    expect(token.identity).toBe(USER_ID);
    expect(token.roomName).toBe(namespacedRoomName(ROOM_ID));
    expect(token.roomName).toBe('kismet_room_11111111111141118111111111111111');
    expect(token.url).toBe('ws://localhost:7880');
    // Secret never leaks into the response, the token string or the public config.
    expect(JSON.stringify(token)).not.toContain(SECRET);
    expect(token.token).not.toContain(SECRET);
    expect(JSON.stringify(adapter.getPublicConfig())).not.toContain(SECRET);
    const claims = await adapter.verifyToken!(token.token);
    expect(claims['sub']).toBe(USER_ID);
    expect(claims['name']).toBe('Mira');
    const video = claims['video'] as Record<string, unknown>;
    expect(video['room']).toBe(namespacedRoomName(ROOM_ID));
    expect(video['roomJoin']).toBe(true);
    expect(video['roomAdmin']).toBe(true);
    expect(video['canPublish']).toBe(true);
    expect(video['canSubscribe']).toBe(true);
    expect(video['canPublishData']).toBe(false);
    expect(video['roomList']).toBeUndefined();
    expect(video['roomCreate']).toBeUndefined();
    const metadata = JSON.parse(String(claims['metadata'])) as Record<string, unknown>;
    expect(metadata).toEqual({ role: 'host', roomId: ROOM_ID });
  });

  it('limits participant grants to that room without admin rights', async () => {
    const adapter = createLiveKitAdapter({
      enabled: true,
      url: 'wss://livekit.example.test',
      apiKey: 'test-key',
      apiSecret: SECRET,
    });
    const result = await adapter.mintToken({
      roomId: ROOM_ID,
      userId: USER_ID,
      displayName: 'Noah',
      role: 'participant',
    });
    const claims = await adapter.verifyToken!(result!.token);
    const video = claims['video'] as Record<string, unknown>;
    expect(video['room']).toBe(namespacedRoomName(ROOM_ID));
    expect(video['roomJoin']).toBe(true);
    expect(video['roomAdmin']).toBeUndefined();
    expect(video['canPublish']).toBe(true);
    expect(video['canSubscribe']).toBe(true);
    const payload = JSON.parse(
      Buffer.from(result!.token.split('.')[1] ?? '', 'base64url').toString('utf8'),
    ) as { exp: number; nbf: number };
    expect(payload.exp - payload.nbf).toBe(2 * 60 * 60);
  });

  it('treats missing URL or keys as unconfigured even when enabled', async () => {
    const adapter = createLiveKitAdapter({
      enabled: true,
      url: 'ws://localhost:7880',
      apiKey: 'key',
    });
    expect(adapter.configured).toBe(false);
    expect(adapter.getPublicConfig()).toEqual({ configured: false, url: null });
    expect(
      await adapter.mintToken({ roomId: ROOM_ID, userId: USER_ID, displayName: 'X', role: 'host' }),
    ).toBeNull();
  });
});
