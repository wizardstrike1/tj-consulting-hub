import { Metadata } from 'next';
import { Anton, Archivo, Caveat_Brush } from 'next/font/google';
import TetrApp from '@/components/sprint/TetrApp';

const display = Anton({ weight: '400', subsets: ['latin'], variable: '--font-tetr-display' });
const body = Archivo({ subsets: ['latin'], weight: ['500', '700', '800', '900'], variable: '--font-tetr-body' });
// Brush lettering for small labels, like notes scrawled on the page.
const note = Caveat_Brush({ weight: '400', subsets: ['latin'], variable: '--font-tetr-note' });

export const metadata: Metadata = {
  title: 'Blocks',
  robots: { index: false, follow: false }
};

export default function TetrPage() {
  return (
    <TetrApp
      fontClass={`${display.variable} ${body.variable} ${note.variable}`}
      fonts={{ display: display.style.fontFamily, body: body.style.fontFamily, note: note.style.fontFamily }}
    />
  );
}
