import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { canDebugTetr, readIdentity } from '@/lib/server/ion-auth';
import DebugConsole from '@/components/sprint/DebugConsole';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const metadata = { title: 'Blocks console', robots: { index: false, follow: false } };

export default async function DebugPage() {
  const request = new Request('https://internal.invalid/', { headers: await headers() });
  const identity = readIdentity(request);
  if (!canDebugTetr(identity)) notFound();
  return <DebugConsole expiresAt={identity!.expiresAt} />;
}
