import { readIdentity } from '@/lib/server/ion-auth';
import { leaderboardConfigured, readBoard } from '@/lib/server/leaderboard';
import { isRanked } from '@/components/sprint/modes';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', Vary: 'Cookie' }
});

export async function GET(request: Request) {
  const mode = new URL(request.url).searchParams.get('mode') || '';
  if (!isRanked(mode)) return json({ error: 'unknown mode' }, 400);
  if (!leaderboardConfigured()) return json({ configured: false, entries: [], me: null, total: 0 });
  try {
    return json(await readBoard(mode, readIdentity(request)));
  } catch (error) {
    console.warn(error instanceof Error ? error.message : 'Leaderboard read failed');
    return json({ error: 'unavailable' }, 503);
  }
}
