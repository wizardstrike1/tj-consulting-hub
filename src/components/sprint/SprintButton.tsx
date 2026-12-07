'use client';

import { useEffect, useState } from 'react';
import Magnetic from '@/components/animations/magnetic';
import { useIonIdentity } from '@/lib/useIonIdentity';
import SprintModal from './SprintModal';

export default function SprintButton() {
  const identity = useIonIdentity();
  const [open, setOpen] = useState(false);
  // Shown to anyone logged in with Ion.
  const allowed = identity !== null;

  useEffect(() => {
    if (!allowed) setOpen(false);
  }, [allowed]);

  if (!allowed) return null;
  return (
    <>
      <Magnetic>
        <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog">
          Blocks
        </button>
      </Magnetic>
      {open && <SprintModal onClose={() => setOpen(false)} />}
    </>
  );
}
