import { eq } from 'drizzle-orm';
import type { Database } from '@kismet/database';
import { profiles, users } from '@kismet/database';
import type { CallPeerSummary } from '@kismet/realtime';

/** Minimal public member card used by matchmaking and call events: no email or private fields. */
export async function callServicePeer(
  db: Database,
  userId: string,
): Promise<CallPeerSummary | null> {
  const [row] = await db
    .select({
      id: users.id,
      username: users.username,
      displayName: profiles.displayName,
      avatarUrl: profiles.avatarUrl,
    })
    .from(users)
    .innerJoin(profiles, eq(profiles.userId, users.id))
    .where(eq(users.id, userId))
    .limit(1);
  return row ?? null;
}
