'use client';

import { useEffect, useState } from 'react';
import type { PatchNote } from '@/lib/server/tetr-tools';

const publisherLabel = (note: PatchNote) => note.publisher ? `By ${note.publisher}` : 'Publisher not recorded';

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
      <summary className="cursor-pointer">
        <span className="inline-flex w-[calc(100%-1.5rem)] flex-wrap items-baseline justify-between gap-x-4 gap-y-1 align-top">
          <span className="break-words font-bold">Patch notes · {notes[0].title}</span>
          <span className="ml-auto text-right text-xs text-white/60">{publisherLabel(notes[0])}</span>
        </span>
      </summary>
      {notes.map((note) => (
        <article key={note.id} className="mt-5 border-t border-white/10 pt-4">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 className="min-w-0 break-words font-bold">{note.title}</h2>
            <span className="ml-auto text-right text-xs text-white/60">{publisherLabel(note)}</span>
          </div>
          <time className="text-xs text-white/50" dateTime={new Date(note.publishedAt).toISOString()}>
            {new Date(note.publishedAt).toISOString().slice(0, 10)}
          </time>
          <p className="mt-2 whitespace-pre-wrap break-words text-sm">{note.body}</p>
        </article>
      ))}
    </details>
  );
}
