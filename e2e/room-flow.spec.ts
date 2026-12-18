import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';

/**
 * Phase 6 room flow against the local stack, without a LiveKit server:
 * create a public room, second member discovers and joins, realtime room chat,
 * kick and close with realtime notices, private room hidden from discovery,
 * invite-only room joined through a real invite link, and the honest
 * "group video not configured" state (plus token endpoint refusal).
 */
const DEMO_PASSWORD = 'kismet-demo-password';

async function logIn(page: Page, email: string): Promise<void> {
  await page.goto('/login');
  await page.locator('#login-email').fill(email);
  await page.locator('#login-password').fill(DEMO_PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();
  await page.waitForURL(/\/(onboarding)?$/);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await page.waitForLoadState('networkidle');
    if (new URL(page.url()).pathname === '/onboarding') {
      await page.getByRole('button', { name: 'Finish setup' }).click();
      await page.waitForURL(/\/u\//);
    }
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    if (new URL(page.url()).pathname !== '/onboarding') break;
  }
  await expect(page.getByRole('button', { name: 'Log out' })).toBeVisible();
}

async function openContext(browser: Browser): Promise<BrowserContext> {
  return browser.newContext({ baseURL: 'http://localhost:3000' });
}

async function createRoom(
  page: Page,
  input: { name: string; description?: string; visibility?: 'public' | 'private' | 'invite_only' },
): Promise<string> {
  await page.goto('/rooms');
  await expect(page.getByRole('heading', { name: 'Rooms', exact: true })).toBeVisible();
  await page.getByTestId('rooms-create-toggle').click();
  await expect(page.getByTestId('create-room-form')).toBeVisible();
  await page.getByTestId('room-name').fill(input.name);
  if (input.description) await page.getByTestId('room-description').fill(input.description);
  if (input.visibility && input.visibility !== 'public') {
    await page.getByTestId('room-visibility').selectOption(input.visibility);
  }
  await page.getByTestId('room-submit').click();
  await expect(page.getByTestId('room-detail')).toBeVisible();
  await expect(page.getByRole('heading', { name: input.name })).toBeVisible();
  const url = page.url();
  const id = url.split('/rooms/')[1]?.split(/[?#]/)[0] ?? '';
  expect(id.length).toBeGreaterThan(10);
  return id;
}

test('public room: create, discover, join, realtime chat, kick and close', async ({ browser }) => {
  const suffix = Date.now().toString(36).slice(-6);
  const roomName = `Room Flow ${suffix}`;
  const noahContext = await openContext(browser);
  const kaiContext = await openContext(browser);
  const noah = await noahContext.newPage();
  const kai = await kaiContext.newPage();
  await logIn(noah, 'noah@kismet.local');
  await logIn(kai, 'kai@kismet.local');

  const roomId = await createRoom(noah, {
    name: roomName,
    description: 'A room created by the Playwright flow.',
    visibility: 'public',
  });

  // Honest group video boundary: unconfigured panel and token endpoint refusal.
  await expect(noah.getByTestId('group-video-unconfigured')).toContainText(
    'Group video is not configured on this server yet.',
  );
  await expect(noah.getByTestId('group-video-join')).toHaveCount(0);
  const tokenResult = await noah.evaluate(async (id) => {
    const csrf = document.cookie
      .split('; ')
      .find((row) => row.startsWith('kismet_csrf='))
      ?.split('=')[1];
    const response = await fetch(`/api/v1/rooms/${id}/livekit-token`, {
      method: 'POST',
      credentials: 'include',
      headers: { ...(csrf ? { 'x-csrf-token': decodeURIComponent(csrf) } : {}) },
    });
    return {
      status: response.status,
      body: (await response.json()) as { error?: { code: string; message: string } },
    };
  }, roomId);
  expect(tokenResult.status).toBe(503);
  expect(tokenResult.body.error?.code).toBe('SERVICE_UNAVAILABLE');
  expect(tokenResult.body.error?.message).toBe('Group video is not configured on this server yet.');

  // Second member discovers the room in the public list and joins it.
  await kai.goto('/rooms');
  await kai.getByTestId('rooms-search').fill(roomName);
  const card = kai.getByTestId('room-card').filter({ hasText: roomName });
  await expect(card).toBeVisible();
  await card.click();
  await expect(kai.getByTestId('room-detail')).toBeVisible();
  await expect(kai.getByTestId('group-video-unconfigured')).toContainText(
    'Group video is not configured on this server yet.',
  );
  await kai.getByTestId('room-join').click();
  await expect(kai.getByTestId('room-leave')).toBeVisible();
  await expect(kai.getByTestId('room-capacity-indicator')).toContainText('2 / 12');

  // Both pages have joined the Socket.IO room channel before sending chat.
  await expect(noah.getByTestId('room-chat')).toContainText('Live');
  await expect(kai.getByTestId('room-chat')).toContainText('Live');
  await expect(noah.getByTestId('room-chat-input')).toBeVisible();

  // Room text chat works in real time in both directions.
  await kai.getByTestId('room-chat-input').fill('Hello room from Kai');
  await kai.getByTestId('room-chat-send').click();
  await expect(noah.getByTestId('room-chat-messages')).toContainText('Hello room from Kai');
  await noah.getByTestId('room-chat-input').fill('Welcome Kai');
  await noah.getByTestId('room-chat-send').click();
  await expect(kai.getByTestId('room-chat-messages')).toContainText('Welcome Kai');

  // Host kicks Kai; Kai sees the realtime removal and leaves the room view.
  await noah.getByTestId('member-kick-kai').click();
  await expect(kai).toHaveURL(/\/rooms$/);
  await expect(kai.getByText('You were removed from the room')).toBeVisible();
  await expect(noah.getByTestId('room-capacity-indicator')).toContainText('1 / 12');

  // Kai can rejoin an open room after a kick (not banned), then the host closes the room.
  await kai.getByTestId('rooms-search').fill(roomName);
  await kai.getByTestId('room-card').filter({ hasText: roomName }).click();
  await kai.getByTestId('room-join').click();
  await expect(kai.getByTestId('room-leave')).toBeVisible();
  await expect(kai.getByTestId('room-chat')).toContainText('Live');
  await noah.getByTestId('room-end').click();
  await expect(kai).toHaveURL(/\/rooms$/);
  await expect(noah).toHaveURL(/\/rooms$/);
  await expect(kai.getByText('Room closed')).toBeVisible();
  await expect(noah.getByText('Room closed')).toBeVisible();

  // Ended rooms disappear from discovery.
  await kai.getByTestId('rooms-search').fill(roomName);
  await expect(kai.getByTestId('room-card').filter({ hasText: roomName })).toHaveCount(0);
});

test('private room stays hidden and invite-only room works through an invite link', async ({
  browser,
}) => {
  const suffix = Date.now().toString(36).slice(-6);
  const privateName = `Private Nook ${suffix}`;
  const inviteName = `Invite Cinema ${suffix}`;
  const noahContext = await openContext(browser);
  const kaiContext = await openContext(browser);
  const noah = await noahContext.newPage();
  const kai = await kaiContext.newPage();
  await logIn(noah, 'noah@kismet.local');
  await logIn(kai, 'kai@kismet.local');

  // Private room: never listed in discovery and not viewable directly by non-members.
  const privateId = await createRoom(noah, { name: privateName, visibility: 'private' });
  await kai.goto('/rooms');
  await kai.getByTestId('rooms-search').fill(privateName);
  await expect(kai.getByTestId('room-card').filter({ hasText: privateName })).toHaveCount(0);
  await kai.goto(`/rooms/${privateId}`);
  await expect(kai.getByRole('heading', { name: 'Room not available' })).toBeVisible();

  // Invite-only room: hidden until the invite link is accepted.
  await noah.goto('/rooms');
  const inviteRoomId = await createRoom(noah, { name: inviteName, visibility: 'invite_only' });
  await expect(noah.getByTestId('room-detail')).toBeVisible();
  await kai.goto('/rooms');
  await kai.getByTestId('rooms-search').fill(inviteName);
  await expect(kai.getByTestId('room-card').filter({ hasText: inviteName })).toHaveCount(0);

  // Host creates a real link invite; outsider cannot view the room yet.
  await noah.getByTestId('room-invite-create-link').click();
  const linkInput = noah.getByTestId('invite-link-output');
  await expect(linkInput).toBeVisible();
  const inviteUrl = await linkInput.inputValue();
  expect(inviteUrl).toContain('/rooms/join/');
  await kai.goto(`/rooms/${inviteRoomId}`);
  await expect(kai.getByRole('heading', { name: 'Room not available' })).toBeVisible();

  // Kai opens the invite link, accepts it and becomes a member.
  const path = new URL(inviteUrl).pathname;
  await kai.goto(path);
  await expect(kai.getByTestId('room-invite-page')).toBeVisible();
  await expect(kai.getByRole('heading', { name: inviteName })).toBeVisible();
  await kai.getByTestId('invite-accept').click();
  await expect(kai).toHaveURL(new RegExp(`/rooms/${inviteRoomId}$`));
  await expect(kai.getByTestId('room-detail')).toBeVisible();
  await expect(kai.getByRole('heading', { name: inviteName })).toBeVisible();
  await expect(kai.getByTestId('room-leave')).toBeVisible();
  await expect(kai.getByTestId('room-chat')).toBeVisible();
  await expect(kai.getByTestId('group-video-unconfigured')).toContainText(
    'Group video is not configured on this server yet.',
  );
  await expect(noah.getByTestId('room-capacity-indicator')).toContainText('2 / 12');
});
