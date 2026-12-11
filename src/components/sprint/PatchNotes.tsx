'use client';

import { useEffect, useState } from 'react';
import type { PatchNote } from '@/lib/server/tetr-tools';

export default function PatchNotes() {
  const [notes, setNotes] = useState<PatchNote[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    void fetch('/api/tetr/patch-notes/', { cache: 'no-store', signal: controller.signal })
      .then((response) => response.ok ? response.json() : null)
      .then((data) => { if (Array.isArray(data?.notes)) setNotes(data.notes); }).catch(() => {});
    return () => controller.abort();
  }, []);
  if (!notes.length) return null;
  return (
    <details className="mx-auto mt-6 w-full max-w-3xl rounded-xl border border-white/20 bg-black/70 p-5 text-white">
      <summary className="cursor-pointer font-bold">Patch notes · {notes[0].title}</summary>
      {notes.map((note) => (
        <article key={note.id} className="mt-5 border-t border-white/10 pt-4">
          <h2 className="break-words font-bold">{note.title}</h2>
          <time className="text-xs text-white/50" dateTime={new Date(note.publishedAt).toISOString()}>
            {new Date(note.publishedAt).toISOString().slice(0, 10)}
          </time>
          <p className="mt-2 whitespace-pre-wrap break-words text-sm">{note.body}</p>
        </article>
      ))}
    </details>
  );
}
