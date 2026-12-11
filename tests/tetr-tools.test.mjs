import test from 'node:test';
import assert from 'node:assert/strict';
import { tsUrl } from './load-ts.mjs';

const auth = await import(await tsUrl(new URL('../src/lib/server/ion-auth.ts', import.meta.url)));
const tools = await import(await tsUrl(new URL('../src/lib/server/tetr-tools.ts', import.meta.url)));
const { DEFAULT_SETTINGS } = await import(await tsUrl(new URL('../src/components/sprint/settings.ts', import.meta.url)));
const origin = 'https://tjconsulting.org';
const secret = 'test-only-012345678901234567890123456789';
const admin = () => ({ id: 'leo-id', username: '2028lsu', name: 'Leo Su', expiresAt: Date.now() + 60_000 });
const user = () => ({ id: 'other-id', username: 'other', name: 'Other User', expiresAt: Date.now() + 60_000 });
let commands, values, notes;

function setup() {
  process.env.AUTH_BASE_URL = origin;
  process.env.AUTH_SESSION_SECRET = secret;
  process.env.ION_CLIENT_ID = 'test';
  process.env.ION_CLIENT_SECRET = 'test';
  process.env.KV_REST_API_URL = 'https://redis.invalid';
  process.env.KV_REST_API_TOKEN = 'test';
  commands = []; values = new Map(); notes = [];
  globalThis.fetch = async (url, init) => {
    assert.equal(url, 'https://redis.invalid');
    const command = JSON.parse(init.body);
    commands.push(command);
    let result = null;
    if (command[0] === 'SET') { values.set(command[1], command[2]); result = 'OK'; }
    if (command[0] === 'GET') result = values.get(command[1]) ?? null;
    if (command[0] === 'EVAL') {
      if (command[1].includes('LREM')) {
        const index = notes.findIndex(value => JSON.parse(value).id === command[4]);
        result = index === -1 ? 0 : 1;
        if (index !== -1) notes.splice(index, 1);
      } else { notes.unshift(command[4]); notes = notes.slice(0, 20); result = 1; }
    }
    if (command[0] === 'LRANGE') result = notes;
    return Response.json({ result });
  };
}

function request(path, identity, method = 'GET', body, extra = {}) {
  const cookie = identity ? '__Host-tjconsulting-session=' + auth.seal(identity, 'session', secret) : '';
  return new Request(origin + path, { method, headers: { Cookie: cookie, Origin: origin, 'Content-Type': 'application/json', ...extra },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
}

test('debug access requires the exact authenticated account and display name, not forged client fields', async () => {
  setup();
  const ok = tools.handleDebugAccess(request('/api/tetr/debug/', admin()));
  assert.equal(ok.status, 200);
  assert.match(ok.headers.get('Cache-Control'), /no-store/);
  for (const identity of [null, user(), { ...user(), name: 'Leo Su' }, { ...admin(), name: 'Other User' },
    { ...admin(), username: '2028LSU' }, { ...admin(), expiresAt: Date.now() - 1 }]) {
    assert.equal(tools.handleDebugAccess(request('/api/tetr/debug/?username=2028lsu&name=Leo%20Su', identity)).status, 403);
  }
  const fake = request('/api/tetr/debug/', null, 'GET', undefined, { Cookie: '__Host-tjconsulting-session=forged' });
  assert.equal(tools.handleDebugAccess(fake).status, 403);
  const session = await auth.handleSession(request('/api/auth/me/', admin())).json();
  assert.equal(session.canDebugTetr, true);
  assert.equal((await auth.handleSession(request('/api/auth/me/', user())).json()).canDebugTetr, false);
  assert.equal(commands.length, 0);
});

test('settings persist per authenticated ID, ignoring caller-supplied account IDs', async () => {
  setup();
  const payload = { ...DEFAULT_SETTINGS, das: 123, id: 'other-id', username: 'other' };
  const saved = await tools.handleSettings(request('/api/tetr/settings/?id=other-id', admin(), 'PUT', payload));
  assert.equal(saved.status, 200);
  assert.deepEqual(commands[0].slice(0, 2), ['SET', 'tetr:settings:v1:leo-id']);
  assert.equal(JSON.parse(commands[0][2]).id, undefined);
  const own = await tools.handleSettings(request('/api/tetr/settings/', admin()));
  assert.equal((await own.json()).settings.das, 123);
  const other = await tools.handleSettings(request('/api/tetr/settings/?id=leo-id', user()));
  assert.equal((await other.json()).settings, null);
  assert.equal(own.headers.get('Vary'), 'Cookie');
});

test('Alexander Lee can use the console and publishes under his verified identity', async () => {
  setup();
  const alex = { id: 'alex-id', username: '2028alee1', name: 'Alexander Lee', expiresAt: Date.now() + 60_000 };
  assert.equal(tools.handleDebugAccess(request('/api/tetr/debug/', alex)).status, 200);
  assert.equal((await auth.handleSession(request('/api/auth/me/', alex)).json()).canDebugTetr, true);
  for (const forged of [{ ...alex, username: 'other' }, { ...alex, name: 'Leo Su' },
    { ...alex, username: '2028lsu' }, { ...alex, expiresAt: Date.now() - 1 }]) {
    assert.equal(tools.handleDebugAccess(request('/api/tetr/debug/', forged)).status, 403);
  }
  const response = await tools.handlePatchNotes(request('/api/tetr/patch-notes/', alex, 'POST',
    { title: 'Alex release', body: 'Update', publisher: 'Leo Su' }));
  assert.equal(response.status, 201);
  assert.equal((await response.json()).note.publisher, 'Alexander Lee');
});

test('settings reject signed-out, expired, cross-origin and malformed writes before storage', async () => {
  setup();
  assert.equal((await tools.handleSettings(request('/api/tetr/settings/', null))).status, 401);
  assert.equal((await tools.handleSettings(request('/api/tetr/settings/', { ...admin(), expiresAt: 1 }, 'PUT', DEFAULT_SETTINGS))).status, 401);
  assert.equal((await tools.handleSettings(request('/api/tetr/settings/', admin(), 'PUT', DEFAULT_SETTINGS, { Origin: 'https://evil.invalid' }))).status, 403);
  for (const payload of [null, {}, { ...DEFAULT_SETTINGS, das: -1 }, { ...DEFAULT_SETTINGS, sdf: 42 },
    { ...DEFAULT_SETTINGS, bindings: { ...DEFAULT_SETTINGS.bindings, left: ['X'.repeat(50), ''] } }, { ...DEFAULT_SETTINGS, grid: 'true' }]) {
    assert.equal((await tools.handleSettings(request('/api/tetr/settings/', admin(), 'PUT', payload))).status, 400);
  }
  assert.equal(commands.length, 0);
});

test('patch-note publishing is admin-only and same-origin, with plain text and bounded retention', async () => {
  setup();
  const payload = { title: 'Release', body: '<script>alert(1)</script>\nPlain text, never rendered as HTML.', publisher: 'Impersonated author' };
  for (const identity of [null, user(), { ...user(), name: 'Leo Su' }]) {
    assert.equal((await tools.handlePatchNotes(request('/api/tetr/patch-notes/', identity, 'POST', payload))).status, 403);
  }
  assert.equal((await tools.handlePatchNotes(request('/api/tetr/patch-notes/', admin(), 'POST', payload, { Origin: 'https://evil.invalid' }))).status, 403);
  assert.equal(commands.length, 0);
  assert.equal((await tools.handlePatchNotes(request('/api/tetr/patch-notes/', admin(), 'POST', { title: '', body: 'x' }))).status, 400);
  assert.equal((await tools.handlePatchNotes(request('/api/tetr/patch-notes/', admin(), 'POST', { title: 'x', body: 'x'.repeat(17000) }))).status, 400);
  for (let i = 0; i < 25; i++) {
    const response = await tools.handlePatchNotes(request('/api/tetr/patch-notes/', admin(), 'POST', { ...payload, title: String(i) }));
    assert.equal(response.status, 201);
  }
  const response = await tools.handlePatchNotes(request('/api/tetr/patch-notes/', null));
  const published = (await response.json()).notes;
  assert.equal(published.length, 20);
  assert.equal(published[0].title, '24');
  assert.equal(published[0].body, payload.body);
  assert.equal(published[0].publisher, 'Leo Su');
  assert.equal(published[0].username, undefined);
});

test('both authorized accounts can delete by ID without removing neighboring notes', async () => {
  setup();
  const alex = { id: 'alex-id', username: '2028alee1', name: 'Alexander Lee', expiresAt: Date.now() + 60_000 };
  const ids = [];
  for (let i = 0; i < 3; i++) {
    const response = await tools.handlePatchNotes(request('/api/tetr/patch-notes/', admin(), 'POST', { title: String(i), body: 'x' }));
    ids.push((await response.json()).note.id);
  }
  const removed = await tools.handlePatchNotes(request('/api/tetr/patch-notes/', alex, 'DELETE', { id: ids[1] }));
  assert.equal(removed.status, 200);
  assert.equal((await removed.json()).deleted, true);
  let published = (await (await tools.handlePatchNotes(request('/api/tetr/patch-notes/', null))).json()).notes;
  assert.deepEqual(published.map(note => note.id), [ids[2], ids[0]]);
  assert.equal((await tools.handlePatchNotes(request('/api/tetr/patch-notes/', admin(), 'DELETE', { id: ids[0] }))).status, 200);
  assert.equal((await tools.handlePatchNotes(request('/api/tetr/patch-notes/', alex, 'DELETE', { id: ids[0] }))).status, 404);
  published = (await (await tools.handlePatchNotes(request('/api/tetr/patch-notes/', null))).json()).notes;
  assert.deepEqual(published.map(note => note.id), [ids[2]]);
});

test('deleting notes rejects spoofed, expired, cross-origin and malformed requests before storage', async () => {
  setup();
  const body = { id: '12345678-1234-1234-1234-123456789abc' };
  for (const identity of [null, user(), { ...user(), name: 'Leo Su' }, { ...admin(), expiresAt: 1 }]) {
    assert.equal((await tools.handlePatchNotes(request('/api/tetr/patch-notes/', identity, 'DELETE', body))).status, 403);
  }
  assert.equal((await tools.handlePatchNotes(request('/api/tetr/patch-notes/', admin(), 'DELETE', body, { Origin: 'https://evil.invalid' }))).status, 403);
  for (const invalid of [null, {}, { id: 'x' }, { id: 3 }, { id: 'x'.repeat(600) }]) {
    assert.equal((await tools.handlePatchNotes(request('/api/tetr/patch-notes/', admin(), 'DELETE', invalid))).status, 400);
  }
  assert.equal(commands.length, 0);
  delete process.env.KV_REST_API_TOKEN;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  assert.equal((await tools.handlePatchNotes(request('/api/tetr/patch-notes/', admin(), 'DELETE', body))).status, 503);
});

test('account writes fail closed on missing storage and storage errors', async () => {
  setup();
  delete process.env.KV_REST_API_TOKEN;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  assert.equal((await tools.handleSettings(request('/api/tetr/settings/', admin(), 'PUT', DEFAULT_SETTINGS))).status, 503);
  assert.equal((await tools.handlePatchNotes(request('/api/tetr/patch-notes/', admin(), 'POST', { title: 'x', body: 'y' }))).status, 503);
  assert.equal(commands.length, 0);
  process.env.KV_REST_API_TOKEN = 'test';
  globalThis.fetch = async () => { throw new Error('offline'); };
  assert.equal((await tools.handleSettings(request('/api/tetr/settings/', admin()))).status, 503);
});
