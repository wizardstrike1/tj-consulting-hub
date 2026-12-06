'use client';

import { useEffect, useState } from 'react';
import { IDENTITY_EVENT, IonIdentity, readIdentity } from '@/lib/ion-auth';

// Current Ion identity for this tab; updates on login, logout, focus and expiry.
export function useIonIdentity(): IonIdentity | null {
  const [identity, setIdentity] = useState<IonIdentity | null>(null);

  useEffect(() => {
    let timeout: ReturnType<typeof setTimeout>;
    const update = () => {
      clearTimeout(timeout);
      const current = readIdentity();
      setIdentity(current);
      if (current) timeout = setTimeout(update, Math.max(0, current.expiresAt - Date.now()));
    };
    update();
    window.addEventListener(IDENTITY_EVENT, update);
    window.addEventListener('focus', update);
    return () => {
      clearTimeout(timeout);
      window.removeEventListener(IDENTITY_EVENT, update);
      window.removeEventListener('focus', update);
    };
  }, []);

  return identity;
}
