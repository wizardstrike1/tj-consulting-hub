'use client';

import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useAuth } from '@/components/auth/AuthProvider';
import { COUNTDOWN_MS, SprintGame } from './engine';
import { SprintInput } from './input';
import { actionFor, keyLabel, SDF_INSTANT } from './settings';
import { useAccountSettings } from './useAccountSettings';

const button = 'rounded border border-white/40 px-3 py-2 text-sm hover:bg-white/10 disabled:opacity-40';
type Row = { at: string; event: string; code: string; action: string; result: string; flags: string };

export default function DebugConsole({ expiresAt }: { expiresAt: number }) {
  const { identity } = useAuth();
  const [authorized, setAuthorized] = useState(false);
  const [tab, setTab] = useState<'input' | 'notes'>('input');
  // Revalidate on entry, focus, account changes and periodically. A stale tab
  // stops recording on expiry, logout, network failure or authorization loss.
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const check = async () => {
      try {
        const response = await fetch('/api/tetr/debug/', { credentials: 'same-origin', cache: 'no-store', signal: controller.signal });
        if (active) setAuthorized(response.ok && Date.now() < expiresAt);
      } catch { if (active) setAuthorized(false); }
    };
    void check();
    const timer = setInterval(check, 15_000);
    const expiry = setTimeout(() => setAuthorized(false), Math.max(0, expiresAt - Date.now()));
    window.addEventListener('focus', check);
    return () => { active = false; controller.abort(); clearInterval(timer); clearTimeout(expiry); window.removeEventListener('focus', check); };
  }, [expiresAt, identity?.id]);

  return (
    <div className="min-h-screen w-full bg-[#0b0b0b] text-white">
    <main className="mx-auto min-h-screen max-w-6xl px-6 pb-10 pt-28">
      <a href="/tetr/" className="underline">← Blocks</a>
      <h1 className="mt-5 text-3xl font-bold">Developer console</h1>
      {!authorized ? <p className="mt-6" role="status">Checking access. If access expired, log in again as Leo Su.</p> : <>
        <nav className="my-6 flex gap-3" aria-label="Console tools">
          <button className={button} aria-pressed={tab === 'input'} onClick={() => setTab('input')}>Input debugger</button>
          <button className={button} aria-pressed={tab === 'notes'} onClick={() => setTab('notes')}>Publish patch notes</button>
        </nav>
        {tab === 'input' ? <InputDebugger /> : <PatchNoteEditor />}
      </>}
    </main>
    </div>
  );
}

function InputDebugger() {
  const { settings, syncStatus } = useAccountSettings();
  const surface = useRef<HTMLDivElement>(null);
  const game = useRef<SprintGame>();
  const input = useRef<SprintInput>();
  const raw = useRef(new Set<string>());
  const peak = useRef(0);
  const [capturing, setCapturing] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  const [snapshot, setSnapshot] = useState('');
  const [held, setHeld] = useState<string[]>([]);
  const [peakHeld, setPeakHeld] = useState(0);

  const refresh = () => {
    setHeld([...raw.current]);
    setPeakHeld(peak.current);
    setSnapshot(JSON.stringify({ trackedKeys: input.current?.debugState(), engine: game.current?.debugState() }, null, 2));
  };
  const release = () => { raw.current.clear(); input.current?.releaseAll(); refresh(); };
  const reset = () => {
    input.current?.releaseAll();
    const next = new SprintGame({ das: settings.das, arr: settings.arr, sdf: settings.sdf >= SDF_INSTANT ? Infinity : settings.sdf }, 'zen');
    next.update(COUNTDOWN_MS);
    game.current = next;
    input.current = new SprintInput(next);
    raw.current.clear();
    refresh();
  };

  useEffect(() => { reset(); }, [settings]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!capturing) return;
    let last = performance.now();
    const timer = setInterval(() => {
      const now = performance.now();
      game.current?.update(Math.min(now - last, 100));
      last = now;
      refresh();
    }, 50);
    const blur = () => { release(); setCapturing(false); };
    const visibility = () => { if (document.hidden) blur(); };
    window.addEventListener('blur', blur);
    document.addEventListener('visibilitychange', visibility);
    return () => { clearInterval(timer); input.current?.releaseAll(); raw.current.clear();
      window.removeEventListener('blur', blur); document.removeEventListener('visibilitychange', visibility); };
  }, [capturing]); // eslint-disable-line react-hooks/exhaustive-deps

  function capture(event: KeyboardEvent<HTMLDivElement>, down: boolean) {
    if (!capturing) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.code === 'Escape') { release(); setCapturing(false); return; }
    const action = actionFor(settings.bindings, event.code);
    let result = 'unbound';
    if (down) {
      raw.current.add(event.code);
      peak.current = Math.max(peak.current, raw.current.size);
      const dispatched = input.current?.keyDown(event.code, settings.bindings, event.repeat);
      result = dispatched ? 'dispatched' : action ? 'repeat / already held' : 'unbound';
      if (dispatched === 'reset') { reset(); result = 'sandbox restarted'; }
    } else {
      raw.current.delete(event.code);
      input.current?.keyUp(event.code);
      result = 'released';
    }
    setRows((current) => [{ at: performance.now().toFixed(1), event: down ? 'down' : 'up', code: event.code,
      action: action || '—', result, flags: [event.repeat && 'repeat', event.ctrlKey && 'Ctrl', event.shiftKey && 'Shift',
        event.altKey && 'Alt', event.metaKey && 'Meta', !event.isTrusted && 'synthetic'].filter(Boolean).join(' ') }, ...current].slice(0, 200));
    refresh();
  }

  return (
    <section>
      <h2 className="text-xl font-semibold">Keyboard rollover sandbox</h2>
      <p className="my-3 max-w-3xl text-sm text-white/70">Start capture, then hold movement, soft drop, rotation and alternate bindings in different orders. Compare browser-held keys with the engine state. Press Esc or click outside to stop. This uses the same input controller and settings as the game, without saving scores.</p>
      <p className="my-3 text-sm text-white/70">Keys missing from the browser-held list were not reported to this page. Hardware rollover, OS shortcuts and browser shortcuts cannot be distinguished here. Logs stay in memory in this tab; no keystrokes are uploaded or saved.</p>
      <p className="text-xs text-white/50">{syncStatus}</p>
      <div className="my-4 flex flex-wrap gap-3">
        <button className={button} onClick={() => { setCapturing(true); surface.current?.focus(); }}>Start key capture</button>
        <button className={button} onClick={() => { release(); setCapturing(false); }}>Stop capture</button>
        <button className={button} onClick={reset}>Restart sandbox</button>
        <button className={button} onClick={() => { setRows([]); peak.current = raw.current.size; refresh(); }}>Clear log / peak</button>
      </div>
      <div ref={surface} tabIndex={0} role="region" aria-label="Keyboard test surface"
        onKeyDown={event => capture(event, true)} onKeyUp={event => capture(event, false)}
        onBlur={() => { release(); setCapturing(false); }}
        className={`rounded-xl border-2 p-5 outline-none ${capturing ? 'border-green-400 bg-green-950/30' : 'border-white/20'}`}>
        <p className="font-semibold">{capturing ? 'Capturing game keys here · Esc stops' : 'Capture stopped'}</p>
        <p className="my-3">Browser held: {held.length} · Peak: {peakHeld}</p>
        <div className="flex min-h-10 flex-wrap gap-2">{held.map(code => <kbd className="rounded bg-white/15 px-2 py-1" key={code}>{keyLabel(code)} <small>{code}</small></kbd>)}</div>
        <pre className="mt-4 overflow-auto text-xs" aria-label="Game input state">{snapshot}</pre>
      </div>
      <div className="mt-5 max-h-80 overflow-auto">
        <table className="w-full text-left font-mono text-xs">
          <caption className="mb-2 text-left">Last 200 browser events (newest first, milliseconds since page load)</caption>
          <thead><tr>{['Time', 'Event', 'Code', 'Action', 'Controller', 'Flags'].map(text => <th key={text} className="p-2">{text}</th>)}</tr></thead>
          <tbody>{rows.map((row, index) => <tr key={index} className="border-t border-white/10">{Object.values(row).map((value, i) => <td key={i} className="p-2">{value}</td>)}</tr>)}</tbody>
        </table>
      </div>
    </section>
  );
}

function PatchNoteEditor() {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  async function publish() {
    setBusy(true);
    setStatus('Publishing…');
    try {
      const response = await fetch('/api/tetr/patch-notes/', { method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title, body }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Publish failed');
      setStatus('Published to the Blocks menu.');
      setTitle(''); setBody('');
    } catch (error) { setStatus(error instanceof Error ? error.message : 'Publish failed'); }
    finally { setBusy(false); }
  }
  return <section className="max-w-3xl">
    <h2 className="text-xl font-semibold">Patch notes</h2>
    <p className="my-3 text-sm text-white/70">Draft a plain-text announcement, review the preview, then publish it to the Blocks menu. Only the latest 20 announcements are kept. Drafts stay in this tab until published.</p>
    <label className="my-4 block">Title<input value={title} maxLength={100} onChange={e => setTitle(e.target.value)} className="mt-2 block w-full rounded border border-white/30 bg-black p-3" /></label>
    <label className="my-4 block">Body<textarea value={body} maxLength={5000} onChange={e => setBody(e.target.value)} rows={8} className="mt-2 block w-full rounded border border-white/30 bg-black p-3" /></label>
    <article className="my-5 rounded border border-white/20 p-4"><h3 className="break-words font-bold">{title || 'Title preview'}</h3><p className="mt-3 whitespace-pre-wrap break-words">{body || 'Your patch note preview.'}</p></article>
    <button className={button} disabled={busy || !title.trim() || !body.trim()} onClick={publish}>Publish to Blocks</button>
    <p role="status" className="mt-3 text-sm">{status}</p>
  </section>;
}
