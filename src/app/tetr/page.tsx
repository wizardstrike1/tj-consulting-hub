import { Metadata } from 'next';
import SprintPanel from '@/components/sprint/SprintPanel';

export const metadata: Metadata = {
  title: 'Blocks',
  robots: { index: false, follow: false }
};

export default function TetrPage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#050507] px-4 pb-8 pt-24">
      <SprintPanel />
    </div>
  );
}
