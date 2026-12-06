'use client';

import { useEffect, useState } from 'react';
import Magnetic from '@/components/animations/magnetic';
import { useIonIdentity } from '@/lib/useIonIdentity';
import SprintModal from './SprintModal';

// Only shown to this Ion account. Client-side check: a hidden toy, not a security boundary.
const SPRINT_USERNAME = '2028lsu';

export default function SprintButton() {
  const identity = useIonIdentity();
  const [open, setOpen] = useState(false);
  const allowed = identity?.username.trim().toLowerCase() === SPRINT_USERNAME;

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
