import { readIdentity, sameOrigin } from '@/lib/server/ion-auth';
import { leaderboardConfigured, parseSubmission, submitRun } from '@/lib/server/leaderboard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
});

export async function POST(request: Request) {
  if (!sameOrigin(request)) return json({ error: 'forbidden' }, 403);
  const identity = readIdentity(request);
  if (!identity) return json({ error: 'login required' }, 401);
  if (!leaderboardConfigured()) return json({ configured: false, improved: false, rank: null, total: 0, best: null });
  const text = await request.text();
  if (text.length > 2000) return json({ error: 'too large' }, 413);
  let body: unknown;
  try { body = JSON.parse(text); } catch { return json({ error: 'invalid json' }, 400); }
  const run = parseSubmission(body);
  if (!run) return json({ error: 'invalid run' }, 400);
  try {
    return json(await submitRun(identity, run));
  } catch (error) {
    console.warn(error instanceof Error ? error.message : 'Leaderboard submit failed');
    return json({ error: 'unavailable' }, 503);
  }
}
