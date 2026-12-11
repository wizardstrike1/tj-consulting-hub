'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '@/components/auth/AuthProvider';
import { DEFAULT_SETTINGS, loadSettings, saveSettings, validateSettings, type SprintSettings } from './settings';

export function useAccountSettings() {
  const { identity } = useAuth();
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [syncStatus, setSyncStatus] = useState('Saved in this browser. Log in to sync your config.');
  const latest = useRef(settings);
  const revision = useRef(0);
  const ready = useRef<string | null>(null);
  const account = useRef(identity?.id);
  account.current = identity?.id;
  const timer = useRef<ReturnType<typeof setTimeout>>();
  // Serialize writes, so an older slow request cannot overwrite a newer edit.
  const writes = useRef(Promise.resolve());
  const retry = useRef<() => void>(() => {});

  const persist = useCallback((owner: string, value: SprintSettings) => {
    setSyncStatus('Saving to your Ion account…');
    const version = revision.current;
    writes.current = writes.current.catch(() => {}).then(async () => {
      if (account.current !== owner) return;
      try {
        const response = await fetch('/api/tetr/settings/', { method: 'PUT', credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value), cache: 'no-store', keepalive: true });
        if (account.current !== owner || version !== revision.current) return;
        setSyncStatus(response.ok ? 'Config synced to your Ion account.' : 'Account sync failed. Config is saved in this browser. Retry sync.');
      } catch {
        if (account.current === owner && version === revision.current) setSyncStatus('Account sync failed. Config is saved in this browser. Retry sync.');
      }
    });
  }, []);

  useEffect(() => {
    const local = loadSettings();
    latest.current = local;
    setSettings(local);
    const flush = () => {
      if (timer.current && account.current && ready.current === account.current) {
        clearTimeout(timer.current);
        timer.current = undefined;
        persist(account.current, latest.current);
      }
    };
    window.addEventListener('pagehide', flush);
    return () => { flush(); window.removeEventListener('pagehide', flush); };
  }, [persist]);

  useEffect(() => {
    clearTimeout(timer.current);
    ready.current = null;
    if (!identity) { setSyncStatus('Saved in this browser. Log in to sync your config.'); retry.current = () => {}; return; }
    const owner = identity.id;
    let active = true;
    const controller = new AbortController();
    async function sync() {
      const version = revision.current;
      setSyncStatus('Loading your Ion config…');
      try {
        const response = await fetch('/api/tetr/settings/', { credentials: 'same-origin', cache: 'no-store', signal: controller.signal });
        if (!response.ok) throw new Error('Sync unavailable');
        const data = await response.json();
        if (!active || account.current !== owner) return;
        const saved = validateSettings(data.settings);
        ready.current = owner;
        if (saved && version === revision.current) {
          latest.current = saved;
          setSettings(saved);
          saveSettings(saved);
          setSyncStatus('Config synced to your Ion account.');
        } else persist(owner, latest.current);
      } catch {
        if (active) setSyncStatus('Account sync failed. Config is saved in this browser. Retry sync.');
      }
    }
    retry.current = () => {
      if (ready.current === owner) persist(owner, latest.current);
      else void sync();
    };
    void sync();
    return () => { active = false; controller.abort(); clearTimeout(timer.current); };
  }, [identity?.id, persist]); // account identity, not refreshes of the same session

  const updateSettings = useCallback((next: SprintSettings) => {
    revision.current++;
    latest.current = next;
    setSettings(next);
    saveSettings(next);
    clearTimeout(timer.current);
    const owner = account.current;
    if (owner && ready.current === owner) {
      setSyncStatus('Saving to your Ion account…');
      timer.current = setTimeout(() => { timer.current = undefined; persist(owner, next); }, 500);
    }
  }, [persist]);

  return { settings, updateSettings, syncStatus, retrySync: () => retry.current() };
}
