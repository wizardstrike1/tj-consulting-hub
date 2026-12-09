'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useAuth } from '@/components/auth/AuthProvider';
import type { GameMode, RunStats, SprintGame, Status } from './engine';
import GameView from './GameView';
import {
  formatValue, isRanked, lowerIsBetter, MODES, modeInfo, RANKED_MODES,
  type LeaderboardResponse, type ModeInfo, type RankedMode, type Submission, type SubmitResponse
} from './modes';
import { loadRecord, saveRecord, type BestRecord } from './records';
import type { Fonts } from './render';
import {
  Action, ACTIONS, DEFAULT_SETTINGS, formatTime, keyLabel, loadSettings, saveSettings, SDF_INSTANT,
  type SprintSettings
} from './settings';

type Screen = 'menu' | 'play' | 'results' | 'leaderboard' | 'config';

type Result = {
  mode: ModeInfo;
  status: Status;
  elapsed: number;
  score: number;
  lines: number;
  level: number;
  pieces: number;
  inputs: number;
  stats: RunStats;
  value: number | null; // counts toward bests (null when the run didn't finish properly)
  previous: number | null;
  newBest: boolean;
};

type SubmitState =
  | { state: 'idle' | 'sending' | 'error' | 'offline' | 'login' | 'unranked' }
  | { state: 'done'; response: SubmitResponse };

type Records = Partial<Record<GameMode, BestRecord | null>>;

// Which runs count: 40 Lines must finish, Blitz must reach time, the rest end on top-out.
function countedValue(mode: GameMode, status: Status, game: { elapsed: number; score: number }) {
  if (mode === 'sprint') return status === 'won' ? Math.round(game.elapsed) : null;
  if (mode === 'blitz') return status === 'timeup' ? game.score : null;
  return game.score > 0 ? game.score : null;
}

async function postRun(run: Submission): Promise<SubmitResponse | 'login' | 'error'> {
  try {
    const response = await fetch('/api/tetr/scores/', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(run)
    });
    if (response.status === 401) return 'login';
    if (!response.ok) return 'error';
    return await response.json() as SubmitResponse;
  } catch { return 'error'; }
}

const stageStyle = (accent: string): CSSProperties => ({ ['--accent' as string]: accent });

export default function TetrApp({ fonts, fontClass }: { fonts: Fonts; fontClass: string }) {
  const { identity } = useAuth();
  const [screen, setScreen] = useState<Screen>('menu');
  const [mode, setMode] = useState<GameMode>('sprint');
  const [runId, setRunId] = useState(0);
  const [settings, setSettings] = useState<SprintSettings>(DEFAULT_SETTINGS);
  const [records, setRecords] = useState<Records>({});
  const [result, setResult] = useState<Result | null>(null);
  const [submit, setSubmit] = useState<SubmitState>({ state: 'idle' });
  const [accent, setAccent] = useState(MODES[0].color);
  const stableFonts = useMemo(() => fonts, [fonts.display, fonts.body]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setSettings(loadSettings());
    setRecords(Object.fromEntries(MODES.map(({ id }) => [id, loadRecord(id)])));
  }, []);

  // After logging in, post bests set while logged out (the server keeps the better one).
  const synced = useRef<string | null>(null);
  useEffect(() => {
    if (!identity || synced.current === identity.id) return;
    synced.current = identity.id;
    void (async () => {
      for (const id of RANKED_MODES) {
        const record = loadRecord(id);
        if (!record?.full) continue;
        await postRun({ mode: id, value: record.value, elapsed: Math.round(record.elapsed), pieces: record.pieces,
          lines: record.lines, inputs: record.inputs, score: record.score });
      }
    })();
  }, [identity]);

  const start = useCallback((id: GameMode) => {
    setMode(id);
    setAccent(modeInfo(id).color);
    setRunId((n) => n + 1);
    setScreen('play');
  }, []);

  const finish = useCallback((game: SprintGame) => {
    const info = modeInfo(game.mode);
    const value = countedValue(game.mode, game.status, game);
    const previousRecord = loadRecord(game.mode);
    const previous = previousRecord?.value ?? null;
    const newBest = value !== null && (previous === null || (lowerIsBetter(game.mode) ? value < previous : value > previous));
    const elapsed = Math.round(game.elapsed);
    if (newBest && value !== null) {
      const record = { value, elapsed, pieces: game.pieces, lines: game.lines, inputs: game.inputs, score: game.score, at: Date.now() };
      saveRecord(game.mode, record);
      setRecords((current) => ({ ...current, [game.mode]: { ...record, full: true } }));
    }
    setResult({
      mode: info, status: game.status, elapsed, score: game.score, lines: game.lines, level: game.level,
      pieces: game.pieces, inputs: game.inputs, stats: structuredClone(game.stats), value, previous, newBest
    });
    setScreen('results');

    if (!isRanked(game.mode) || value === null) { setSubmit({ state: 'unranked' }); return; }
    if (!identity) { setSubmit({ state: 'login' }); return; }
    setSubmit({ state: 'sending' });
    const mode = game.mode;
    void postRun({ mode, value, elapsed, pieces: game.pieces, lines: game.lines, inputs: game.inputs, score: game.score })
      .then((response) => {
        if (response === 'login') setSubmit({ state: 'login' });
        else if (response === 'error') setSubmit({ state: 'error' });
        else if (!response.configured) setSubmit({ state: 'offline' });
        else setSubmit({ state: 'done', response });
      });
  }, [identity]);

  const updateSettings = (next: SprintSettings) => {
    setSettings(next);
    saveSettings(next);
  };

  return (
    <div className={`tetr-stage ${fontClass}`} style={stageStyle(accent)}>
      <div className="tetr-slash" aria-hidden="true" />
      <div className="tetr-slash tetr-slash-thin" aria-hidden="true" />
      <div className="relative z-10 flex min-h-screen w-full items-center justify-center px-6 pb-10 pt-20">
        {screen === 'menu' && (
          <Menu
            records={records}
            signedIn={identity ? identity.name : null}
            onFocusAccent={setAccent}
            onPick={start}
            onLeaderboard={() => { setAccent('#3dff8b'); setScreen('leaderboard'); }}
            onConfig={() => { setAccent('#ffffff'); setScreen('config'); }}
          />
        )}
        {screen === 'play' && (
          <GameView
            key={runId}
            mode={modeInfo(mode)}
            settings={settings}
            fonts={stableFonts}
            onFinish={finish}
            onQuit={() => setScreen('menu')}
            onRetry={() => setRunId((n) => n + 1)}
          />
        )}
        {screen === 'results' && result && (
          <Results
            result={result}
            submit={submit}
            retryKey={keyLabel(settings.bindings.reset[0] || settings.bindings.reset[1])}
            onRetry={() => start(result.mode.id)}
            onMenu={() => setScreen('menu')}
            onLeaderboard={() => { setAccent('#3dff8b'); setScreen('leaderboard'); }}
          />
        )}
        {screen === 'leaderboard' && (
          <Leaderboard
            initial={isRanked(mode) ? mode : 'sprint'}
            signedIn={!!identity}
            onBack={() => setScreen('menu')}
          />
        )}
        {screen === 'config' && (
          <Config settings={settings} onChange={updateSettings} onBack={() => setScreen('menu')} />
        )}
      </div>
    </div>
  );
}

/* ───────────────────────────── Menu ───────────────────────────── */

function Menu({ records, signedIn, onFocusAccent, onPick, onLeaderboard, onConfig }: {
  records: Records;
  signedIn: string | null;
  onFocusAccent: (color: string) => void;
  onPick: (mode: GameMode) => void;
  onLeaderboard: () => void;
  onConfig: () => void;
}) {
  const items = useMemo(() => [
    ...MODES.map((m) => ({ kind: 'mode' as const, mode: m, color: m.color })),
    { kind: 'board' as const, color: '#3dff8b' },
    { kind: 'config' as const, color: '#ffffff' }
  ], []);
  const [selected, setSelected] = useState(0);
  const select = useCallback((index: number) => {
    setSelected(index);
    onFocusAccent(items[index].color);
  }, [items, onFocusAccent]);

  const activate = useCallback((index: number) => {
    const item = items[index];
    if (item.kind === 'mode') onPick(item.mode.id);
    else if (item.kind === 'board') onLeaderboard();
    else onConfig();
  }, [items, onPick, onLeaderboard, onConfig]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.code === 'ArrowDown' || e.code === 'ArrowUp') {
        e.preventDefault();
        select((selected + (e.code === 'ArrowDown' ? 1 : items.length - 1)) % items.length);
      } else if (e.code === 'Enter' || e.code === 'Space') {
        if (document.activeElement instanceof HTMLButtonElement && e.code === 'Space') return;
        e.preventDefault();
        activate(selected);
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [selected, items.length, select, activate]);

  return (
    <div className="tetr-enter grid w-full max-w-6xl items-center gap-10 lg:grid-cols-[1fr_1.15fr]">
      <div className="relative select-none">
        <p className="tetr-body tetr-chip mb-5" style={{ background: '#ffffff', color: '#0b0b0b' }}>
          TJ CONSULTING · AFTER HOURS
        </p>
        <h1 className="tetr-title tetr-display">
          <span>BLOCK</span>
          <span className="tetr-title-pop">S!</span>
        </h1>
        <p className="tetr-body mt-6 max-w-sm text-base font-semibold leading-snug text-white/80">
          Pick a mode. Stack fast. Your bests post to the board when you&apos;re logged in.
        </p>
        <p className="tetr-body mt-6 text-xs font-extrabold uppercase tracking-[0.25em] text-white/60">
          {signedIn ? <>Playing as <span className="text-white">{signedIn}</span></> : 'Guest — log in (top right) to rank'}
        </p>
        <p className="tetr-body mt-3 text-xs font-bold uppercase tracking-[0.25em] text-white/40">
          <kbd className="tetr-kbd">↑</kbd> <kbd className="tetr-kbd">↓</kbd> choose · <kbd className="tetr-kbd">Enter</kbd> go
        </p>
      </div>

      <nav className="flex flex-col gap-3" aria-label="Game modes">
        {items.map((item, i) => {
          const active = i === selected;
          if (item.kind !== 'mode') {
            return (
              <div key={item.kind} className="tetr-item" data-active={active} style={{ ['--i' as string]: i, ['--accent' as string]: item.color }}>
                <button
                  type="button"
                  className="tetr-mode tetr-mode-small"
                  onMouseEnter={() => select(i)}
                  onFocus={() => select(i)}
                  onClick={() => activate(i)}
                >
                  <span className="tetr-display text-3xl leading-none">{item.kind === 'board' ? 'LEADERBOARD' : 'CONFIG'}</span>
                  <span className="tetr-body text-xs font-extrabold uppercase tracking-[0.2em] opacity-70">
                    {item.kind === 'board' ? 'See who rules the stack' : 'Handling & controls'}
                  </span>
                </button>
              </div>
            );
          }
          const { mode } = item;
          const record = records[mode.id];
          return (
            <div key={mode.id} className="tetr-item" data-active={active} style={{ ['--i' as string]: i, ['--accent' as string]: mode.color, ['--ink' as string]: mode.ink }}>
              <button
                type="button"
                className="tetr-mode"
                onMouseEnter={() => select(i)}
                onFocus={() => select(i)}
                onClick={() => activate(i)}
              >
                <span className="tetr-mode-num tetr-display">{String(i + 1).padStart(2, '0')}</span>
                <span className="flex min-w-0 flex-col items-start">
                  <span className="tetr-display text-5xl leading-[0.95]">{mode.name}</span>
                  <span className="tetr-body truncate text-sm font-bold opacity-80">{mode.tagline}</span>
                </span>
                <span className="tetr-mode-pb">
                  <span className="tetr-body text-[10px] font-extrabold tracking-[0.25em] opacity-70">BEST</span>
                  <span className="tetr-display text-2xl leading-none">{record ? formatValue(mode.id, record.value) : '—'}</span>
                </span>
              </button>
            </div>
          );
        })}
      </nav>
    </div>
  );
}

/* ───────────────────────────── Results ───────────────────────────── */

function Results({ result, submit, retryKey, onRetry, onMenu, onLeaderboard }: {
  result: Result;
  submit: SubmitState;
  retryKey: string;
  onRetry: () => void;
  onMenu: () => void;
  onLeaderboard: () => void;
}) {
  const { mode, stats } = result;
  const seconds = Math.max(0.001, result.elapsed / 1000);
  const pps = result.pieces / seconds;

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.code === 'Escape') { e.preventDefault(); onMenu(); }
      else if (e.code === 'Enter' || e.code === 'KeyR' || keyLabel(e.code) === retryKey) { e.preventDefault(); onRetry(); }
      else if (e.code === 'KeyL') { e.preventDefault(); onLeaderboard(); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onMenu, onRetry, onLeaderboard, retryKey]);

  const headline = result.status === 'won' ? 'CLEAR!'
    : result.status === 'timeup' ? 'TIME UP!'
    : mode.id === 'classic' || mode.id === 'zen' ? 'GAME OVER' : 'TOPPED OUT';
  const main = mode.id === 'sprint'
    ? (result.status === 'won' ? formatTime(result.elapsed) : `${result.lines}/40`)
    : mode.id === 'zen' ? String(result.lines) : result.score.toLocaleString('en-US');
  const mainLabel = mode.id === 'sprint' ? (result.status === 'won' ? 'FINAL TIME' : 'LINES CLEARED')
    : mode.id === 'zen' ? 'LINES' : 'FINAL SCORE';

  let delta: string | null = null;
  if (result.value !== null && result.previous !== null && !result.newBest) {
    const diff = result.value - result.previous;
    delta = mode.id === 'sprint'
      ? `${diff >= 0 ? '+' : '−'}${(Math.abs(diff) / 1000).toFixed(3)}s vs best ${formatTime(result.previous)}`
      : `${(result.previous - result.value).toLocaleString('en-US')} short of best ${formatValue(mode.id, result.previous)}`;
  }

  const cards: [string, string][] = [
    ['PIECES', String(result.pieces)],
    ['PPS', pps.toFixed(2)],
    ['INPUTS', String(result.inputs)],
    ['KPP', result.pieces ? (result.inputs / result.pieces).toFixed(2) : '0.00'],
    ['KPS', (result.inputs / seconds).toFixed(2)],
    ['HOLDS', String(stats.holds)],
    ['LINES', String(result.lines)],
    ['TIME', formatTime(result.elapsed)],
    ...(mode.id !== 'sprint' ? [['SCORE', result.score.toLocaleString('en-US')], ['LEVEL', String(result.level)]] as [string, string][] : []),
    ['SINGLES', String(stats.clears[0])],
    ['DOUBLES', String(stats.clears[1])],
    ['TRIPLES', String(stats.clears[2])],
    ['QUADS', String(stats.clears[3])],
    ['T-SPINS', String(stats.tspins)],
    ['T-SPIN MINIS', String(stats.tspinMinis)],
    ['ALL CLEARS', String(stats.allClears)],
    ['MAX COMBO', String(Math.max(0, stats.maxCombo))],
    ['MAX B2B', String(Math.max(0, stats.maxB2B))]
  ];

  let board: string;
  switch (submit.state) {
    case 'sending': board = 'Posting to the leaderboard…'; break;
    case 'done': board = submit.response.rank
      ? `${submit.response.improved ? 'New board best! ' : ''}Rank #${submit.response.rank} of ${submit.response.total}`
      : 'Posted to the leaderboard'; break;
    case 'login': board = 'Log in (top right) to put this on the leaderboard'; break;
    case 'offline': board = 'Leaderboard isn’t switched on yet'; break;
    case 'error': board = 'Couldn’t reach the leaderboard'; break;
    case 'unranked': board = mode.ranked ? 'This run didn’t count toward the leaderboard' : 'Zen runs aren’t ranked — just vibes'; break;
    default: board = '';
  }

  return (
    <div className="tetr-enter grid w-full max-w-6xl gap-10 lg:grid-cols-[1fr_1.1fr]" style={{ ['--accent' as string]: mode.color }}>
      <div className="flex flex-col items-start">
        <div className="tetr-slant-tag mb-4" style={{ background: mode.color, color: mode.ink }}>
          <span className="tetr-display text-2xl leading-none">{mode.name}</span>
        </div>
        <h2 className="tetr-display tetr-results-head">{headline}</h2>
        <p className="tetr-body mt-6 text-xs font-extrabold tracking-[0.3em] text-white/70">{mainLabel}</p>
        <p className="tetr-display tetr-results-main" style={{ color: mode.color }}>{main}</p>
        {result.newBest && <p className="tetr-burst tetr-display mt-4 text-3xl">NEW PERSONAL BEST!</p>}
        {delta && <p className="tetr-body mt-4 text-lg font-bold text-white/80">{delta}</p>}
        {board && <p className="tetr-body tetr-chip mt-5" style={{ background: '#ffffff', color: '#0b0b0b' }}>{board}</p>}
        <div className="mt-8 flex flex-wrap gap-4">
          <button type="button" className="tetr-cta" onClick={onRetry} style={{ ['--accent' as string]: mode.color, ['--ink' as string]: mode.ink }}>
            RETRY <kbd className="tetr-kbd tetr-kbd-dark">{retryKey}</kbd>
          </button>
          <button type="button" className="tetr-cta tetr-cta-ghost" onClick={onMenu}>
            MENU <kbd className="tetr-kbd">Esc</kbd>
          </button>
          {mode.ranked && (
            <button type="button" className="tetr-cta tetr-cta-ghost" onClick={onLeaderboard}>
              BOARD <kbd className="tetr-kbd">L</kbd>
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {cards.map(([label, value], i) => (
          <div key={label} className="tetr-stat" style={{ ['--i' as string]: i }}>
            <span className="tetr-body text-[10px] font-extrabold tracking-[0.25em] text-white/60">{label}</span>
            <span className="tetr-display text-3xl leading-none text-white">{value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ───────────────────────────── Leaderboard ───────────────────────────── */

function Leaderboard({ initial, signedIn, onBack }: { initial: RankedMode; signedIn: boolean; onBack: () => void }) {
  const [tab, setTab] = useState<RankedMode>(initial);
  const [data, setData] = useState<LeaderboardResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const info = modeInfo(tab);

  useEffect(() => {
    let live = true;
    setData(null);
    setFailed(false);
    fetch(`/api/tetr/leaderboard/?mode=${tab}`, { credentials: 'same-origin', cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((json: LeaderboardResponse) => { if (live) setData(json); })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [tab]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.code === 'Escape') { e.preventDefault(); onBack(); }
      if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
        e.preventDefault();
        const i = RANKED_MODES.indexOf(tab);
        setTab(RANKED_MODES[(i + (e.code === 'ArrowRight' ? 1 : RANKED_MODES.length - 1)) % RANKED_MODES.length]);
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [tab, onBack]);

  return (
    <div className="tetr-enter flex w-full max-w-4xl flex-col gap-6" style={{ ['--accent' as string]: info.color }}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h2 className="tetr-display tetr-page-head">LEADERBOARD</h2>
        <button type="button" className="tetr-cta tetr-cta-ghost" onClick={onBack}>BACK <kbd className="tetr-kbd">Esc</kbd></button>
      </div>
      <div className="flex flex-wrap gap-3" role="tablist" aria-label="Mode">
        {RANKED_MODES.map((id) => {
          const m = modeInfo(id);
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              className="tetr-tab tetr-display"
              data-active={tab === id}
              style={{ ['--accent' as string]: m.color, ['--ink' as string]: m.ink }}
              onClick={() => setTab(id)}
            >
              {m.name}
            </button>
          );
        })}
      </div>

      {data?.me && (
        <p className="tetr-body tetr-chip self-start" style={{ background: info.color, color: info.ink }}>
          YOU: #{data.me.rank} · {formatValue(tab, data.me.value)}
        </p>
      )}

      <ol className="flex flex-col gap-2">
        {failed && <li className="tetr-empty">Couldn’t load the board. Try again in a bit.</li>}
        {!failed && !data && <li className="tetr-empty">Loading…</li>}
        {data && !data.configured && <li className="tetr-empty">The leaderboard isn’t switched on yet — bests are saved on this device for now.</li>}
        {data?.configured && data.entries.length === 0 && (
          <li className="tetr-empty">No runs yet. {signedIn ? 'Go take #1.' : 'Log in and go take #1.'}</li>
        )}
        {data?.entries.map((entry, i) => (
          <li key={`${entry.rank}-${entry.name}`} className="tetr-row" data-me={entry.me} data-top={entry.rank <= 3} style={{ ['--i' as string]: i }}>
            <span className="tetr-display tetr-row-rank">#{entry.rank}</span>
            <span className="tetr-body truncate text-lg font-extrabold">{entry.name}{entry.me ? ' (you)' : ''}</span>
            <span className="tetr-body hidden text-sm font-bold text-white/60 sm:block">{entry.pps.toFixed(2)} PPS</span>
            <span className="tetr-display text-3xl leading-none">{formatValue(tab, entry.value)}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/* ───────────────────────────── Config ───────────────────────────── */

type Listening = { action: Action; slot: 0 | 1 } | null;

function Config({ settings, onChange, onBack }: {
  settings: SprintSettings;
  onChange: (next: SprintSettings) => void;
  onBack: () => void;
}) {
  const [listening, setListening] = useState<Listening>(null);
  const latest = useRef({ settings, listening, onChange, onBack });
  latest.current = { settings, listening, onChange, onBack };

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const { settings: s, listening: target, onChange: change, onBack: back } = latest.current;
      if (!target) {
        if (e.code === 'Escape') { e.preventDefault(); back(); }
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      if (e.code !== 'Escape') {
        const code = e.code === 'Backspace' || e.code === 'Delete' ? '' : e.code;
        const bindings = { ...s.bindings };
        for (const { id } of ACTIONS) {
          bindings[id] = bindings[id].map((k) => (code && k === code ? '' : k)) as [string, string];
        }
        const pair = [...bindings[target.action]] as [string, string];
        pair[target.slot] = code;
        bindings[target.action] = pair;
        change({ ...s, bindings });
      }
      setListening(null);
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, []);

  const sliders: { key: 'das' | 'arr' | 'sdf'; name: string; hint: string; min: number; max: number; show: (v: number) => string }[] = [
    { key: 'das', name: 'DAS', hint: 'Delay before a held move repeats', min: 0, max: 333, show: (v) => `${v}ms` },
    { key: 'arr', name: 'ARR', hint: 'Time between repeated moves', min: 0, max: 83, show: (v) => (v === 0 ? 'INSTANT' : `${v}ms`) },
    { key: 'sdf', name: 'SDF', hint: 'Soft drop speed', min: 2, max: SDF_INSTANT, show: (v) => (v >= SDF_INSTANT ? '∞' : `${v}×`) }
  ];

  return (
    <div className="tetr-enter flex w-full max-w-4xl flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h2 className="tetr-display tetr-page-head">CONFIG</h2>
        <button type="button" className="tetr-cta tetr-cta-ghost" onClick={onBack}>BACK <kbd className="tetr-kbd">Esc</kbd></button>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        {sliders.map(({ key, name, hint, min, max, show }) => (
          <label key={key} className="tetr-panel flex flex-col gap-3">
            <span className="flex items-baseline justify-between">
              <span className="tetr-display text-3xl">{name}</span>
              <span className="tetr-display text-2xl text-[color:var(--accent)]">{show(settings[key])}</span>
            </span>
            <span className="tetr-body text-xs font-bold uppercase tracking-[0.15em] text-white/60">{hint}</span>
            <input
              type="range"
              min={min}
              max={max}
              value={settings[key]}
              onChange={(e) => onChange({ ...settings, [key]: Number(e.target.value) })}
              className="tetr-range"
            />
          </label>
        ))}
      </div>

      <div className="flex flex-wrap gap-4">
        {(['ghost', 'grid'] as const).map((key) => (
          <button
            key={key}
            type="button"
            className="tetr-tab tetr-display"
            data-active={settings[key]}
            aria-pressed={settings[key]}
            style={{ ['--accent' as string]: '#ffffff', ['--ink' as string]: '#0b0b0b' }}
            onClick={() => onChange({ ...settings, [key]: !settings[key] })}
          >
            {key === 'ghost' ? 'GHOST PIECE' : 'GRID'} {settings[key] ? 'ON' : 'OFF'}
          </button>
        ))}
        <button
          type="button"
          className="tetr-tab tetr-display"
          style={{ ['--accent' as string]: '#ff2d55', ['--ink' as string]: '#0b0b0b' }}
          onClick={() => { setListening(null); onChange(DEFAULT_SETTINGS); }}
        >
          RESET DEFAULTS
        </button>
      </div>

      <div className="tetr-panel">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <span className="tetr-display text-3xl">CONTROLS</span>
          <span className="tetr-body text-xs font-bold uppercase tracking-[0.15em] text-white/60">
            Click a key, press the new one · Backspace clears · Esc cancels
          </span>
        </div>
        <div className="grid gap-x-8 sm:grid-cols-2">
          {ACTIONS.map(({ id, label }) => (
            <div key={id} className="flex items-center justify-between gap-3 border-b border-white/10 py-2">
              <span className="tetr-body text-sm font-extrabold uppercase tracking-wider">{label}</span>
              <span className="flex gap-2">
                {([0, 1] as const).map((slot) => {
                  const active = listening?.action === id && listening.slot === slot;
                  return (
                    <button
                      key={slot}
                      type="button"
                      className="tetr-keycap tetr-body"
                      data-active={active}
                      onClick={() => setListening(active ? null : { action: id, slot })}
                    >
                      {active ? 'PRESS…' : keyLabel(settings.bindings[id][slot])}
                    </button>
                  );
                })}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
