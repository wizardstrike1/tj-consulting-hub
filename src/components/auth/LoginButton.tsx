'use client';

import { useState } from 'react';
import { beginIonLogin, LOGIN_NOTICE_EVENT, saveLoginNotice, signOut } from '@/lib/ion-auth';
import { useIonIdentity } from '@/lib/useIonIdentity';

export default function LoginButton() {
  const identity = useIonIdentity();
  const [busy, setBusy] = useState(false);

  async function login() {
    if (busy) return;
    setBusy(true);
    try { await beginIonLogin(); }
    catch (cause) {
      saveLoginNotice(cause instanceof Error ? cause.message : 'Unable to open Ion. Please try again.');
      window.dispatchEvent(new Event(LOGIN_NOTICE_EVENT));
      setBusy(false);
    }
  }

  return identity ? (
    <div className="flex items-center gap-3">
      <span className="hidden max-w-40 truncate text-sm lg:block" title={identity.name}>
        {identity.name}
      </span>
      <button type="button" onClick={signOut} className="whitespace-nowrap underline underline-offset-4 transition-opacity hover:opacity-70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4">
        Log out
      </button>
    </div>
  ) : (
    <button type="button" onClick={login} disabled={busy} aria-busy={busy} className="whitespace-nowrap underline underline-offset-4 transition-opacity hover:opacity-70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 disabled:opacity-50">
      Log in
    </button>
  );
}
