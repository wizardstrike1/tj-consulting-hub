import { canDebugTetr, readIdentity, sameOrigin } from './ion-auth';
import { tetrCommand, tetrStorageConfigured } from './tetr-store';
import { validateSettings } from '@/components/sprint/settings';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store', Vary: 'Cookie',
    'X-Content-Type-Options': 'nosniff' }
});

async function readBody(request: Request, limit: number) {
  if (!request.headers.get('content-type')?.startsWith('application/json')) throw new Error('Invalid request');
  // Bound the stream before parsing, including requests without Content-Length.
  const reader = request.body?.getReader();
  if (!reader) throw new Error('Invalid request');
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) { await reader.cancel(); throw new Error('Request too large'); }
    chunks.push(value);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
}

export function handleDebugAccess(request: Request) {
  const identity = readIdentity(request);
  return canDebugTetr(identity) ? json({ expiresAt: identity!.expiresAt }) : json({ error: 'forbidden' }, 403);
}

export async function handleSettings(request: Request) {
  const identity = readIdentity(request);
  if (!identity) return json({ error: 'login required' }, 401);
  if (request.method !== 'GET' && request.method !== 'PUT') return json({ error: 'method' }, 405);
  if (request.method === 'PUT' && !sameOrigin(request)) return json({ error: 'forbidden' }, 403);
  if (!tetrStorageConfigured()) return json({ error: 'Account storage is not configured' }, 503);
  // The owner always comes from the encrypted server session, never a supplied ID.
  const key = `tetr:settings:v1:${identity.id}`;
  if (request.method === 'GET') {
    try {
      const stored = await tetrCommand(['GET', key]);
      const settings = typeof stored === 'string' ? validateSettings(JSON.parse(stored)) : null;
      return json({ settings });
    } catch { return json({ error: 'Account storage unavailable' }, 503); }
  }
  let settings;
  try { settings = validateSettings(await readBody(request, 8192)); }
  catch { return json({ error: 'Invalid settings' }, 400); }
  if (!settings) return json({ error: 'Invalid settings' }, 400);
  try {
    await tetrCommand(['SET', key, JSON.stringify(settings)]);
    return json({ settings });
  } catch { return json({ error: 'Account storage unavailable' }, 503); }
}

export type PatchNote = { id: string; title: string; body: string; publishedAt: number; publisher?: string };
const NOTES_KEY = 'tetr:patch-notes:v1';

export async function handlePatchNotes(request: Request) {
  if (!['GET', 'POST', 'DELETE'].includes(request.method)) return json({ error: 'method' }, 405);
  if (request.method === 'DELETE') {
    if (!canDebugTetr(readIdentity(request)) || !sameOrigin(request)) return json({ error: 'forbidden' }, 403);
    let body: unknown;
    try { body = await readBody(request, 512); }
    catch { return json({ error: 'Invalid patch note ID' }, 400); }
    const id = (body as Record<string, unknown> | null)?.id;
    if (typeof id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
      return json({ error: 'Invalid patch note ID' }, 400);
    }
    if (!tetrStorageConfigured()) return json({ error: 'Patch note storage is not configured' }, 503);
    try {
      // Find and remove by immutable ID atomically; concurrent publishes cannot
      // shift a list index and cause deletion of the wrong announcement.
      const removed = await tetrCommand(['EVAL', "for _, value in ipairs(redis.call('LRANGE', KEYS[1], 0, -1)) do local ok, note = pcall(cjson.decode, value); if ok and type(note) == 'table' and note.id == ARGV[1] then return redis.call('LREM', KEYS[1], 1, value) end end; return 0", 1, NOTES_KEY, id]);
      return Number(removed) > 0 ? json({ deleted: true }) : json({ error: 'Patch note not found' }, 404);
    } catch { return json({ error: 'Patch note storage unavailable' }, 503); }
  }
  if (request.method === 'POST') {
    const identity = readIdentity(request);
    if (!canDebugTetr(identity) || !sameOrigin(request)) return json({ error: 'forbidden' }, 403);
    let body: unknown;
    try { body = await readBody(request, 16_384); }
    catch { return json({ error: 'Invalid patch note' }, 400); }
    const note = body as Record<string, unknown> | null;
    if (!note || typeof note.title !== 'string' || !note.title.trim() || note.title.length > 100 ||
      typeof note.body !== 'string' || !note.body.trim() || note.body.length > 5000) {
      return json({ error: 'Use a title of 1–100 and body of 1–5000 characters' }, 400);
    }
    if (!tetrStorageConfigured()) return json({ error: 'Patch note storage is not configured' }, 503);
    // Capture the verified public display name at publication time. Ignore any
    // publisher supplied by the browser; account IDs/usernames remain private.
    const published: PatchNote = { id: crypto.randomUUID(), title: note.title.trim(), body: note.body.trim(),
      publishedAt: Date.now(), publisher: identity!.name };
    try {
      // A bounded Redis list preserves simultaneous publishes without overwrites.
      await tetrCommand(['EVAL', "redis.call('LPUSH', KEYS[1], ARGV[1]); redis.call('LTRIM', KEYS[1], 0, 19); return 1", 1, NOTES_KEY, JSON.stringify(published)]);
      return json({ note: published }, 201);
    } catch { return json({ error: 'Patch note storage unavailable' }, 503); }
  }
  if (!tetrStorageConfigured()) return json({ notes: [] });
  try {
    const stored = await tetrCommand(['LRANGE', NOTES_KEY, 0, 19]);
    const notes = Array.isArray(stored) ? stored.map((value) => JSON.parse(String(value))) : [];
    return json({ notes });
  } catch { return json({ error: 'Patch note storage unavailable' }, 503); }
}
