'use client';
import React, { PropsWithChildren, useEffect, useRef, useState } from 'react';
import {
  AnimatePresence,
  motion,
  useScroll,
  useTransform
} from 'framer-motion';
import ContactInfo from '@/components/home/ContactInfo';
import { clsx } from 'clsx';
import { usePathname } from 'next/navigation';
import PreLoader from '@/components/animations/preLoader';

export default function RootTemplate({ children }: PropsWithChildren) {
  const container = useRef(null);
  const { scrollYProgress } = useScroll({
    target: container,
    offset: ['start end', 'end start']
  });

  const height = useTransform(scrollYProgress, [0, 0.65, 1], [50, 45, 0]);
  const [isLoading, setIsLoading] = useState(true);
  const pathname = usePathname().split('/').pop();

  let bgColour = 'bg-background';
  const darkModeScreens = ['m31', 'astra'];
  if (darkModeScreens.includes(pathname!)) {
    bgColour = 'bg-foreground';
  }

  const fullPath = usePathname();
  const bare = fullPath?.startsWith('/tetr'); // the game page skips the intro and footer

  useEffect(() => {
    if (bare) { setIsLoading(false); return; }
    setTimeout(() => {
      setIsLoading(false);
      document.body.style.cursor = 'default';
      window.scrollTo(0, 0);
    }, 800);
    console.log('loading', isLoading);
  }, []);

  if (bare) return <main ref={container} className="min-h-screen overflow-x-clip">{children}</main>;

  return (
    <main className="min-h-screen overflow-x-clip">
      <AnimatePresence mode="wait">
        {isLoading && <PreLoader />}
      </AnimatePresence>
      <div ref={container} className={clsx('relative z-10 flex min-h-[100svh] flex-col', bgColour)}>
        {children}
        <motion.div style={{ height }} className="relative mt-auto shrink-0">
          <div
            className={clsx(
              'absolute left-[-10%] z-10 h-[1050%] w-[120%] rounded-b-[100%] shadow-[0_60px_50px_0px_rgba(0,0,0,0.748)]',
              bgColour
            )}
          ></div>
        </motion.div>
      </div>
      <ContactInfo />
    </main>
  );
}
