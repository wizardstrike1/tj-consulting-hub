'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/components/auth/AuthProvider';
import SprintModal from './SprintModal';

export default function SprintButton() {
  const { identity } = useAuth();
  const [open, setOpen] = useState(false);
  // Shown to anyone logged in with Ion.
  const allowed = identity !== null;

  useEffect(() => {
    if (!allowed) setOpen(false);
  }, [allowed]);

  if (!allowed) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        className="inline-flex h-8 items-center leading-6"
      >
        Blocks
      </button>
      {open && <SprintModal onClose={() => setOpen(false)} />}
    </>
  );
}
