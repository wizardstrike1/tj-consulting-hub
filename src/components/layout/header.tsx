'use client';
import React, { useRef } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { assetPath } from '@/lib/utils';
import { usePathname } from 'next/navigation';
import LoginButton from '@/components/auth/LoginButton';

export default function Header() {
  const header = useRef(null);
  const pathname = usePathname();

  // The game page keeps only the login button.
  if (pathname?.startsWith('/tetr')) {
    return (
      <header className="absolute right-0 top-0 z-30 p-4 text-sm font-semibold leading-6 text-white sm:text-base lg:p-8">
        <LoginButton />
      </header>
    );
  }

  return (
    <header
      ref={header}
      className="absolute top-0 z-20 box-border flex w-full items-center justify-between gap-4 p-4 font-light text-white mix-blend-difference lg:p-8"
    >
      <Link href={'/'} className="group z-10 flex min-w-0 flex-1 items-center space-x-2">
        <Image
          height={32}
          width={32}
          src={assetPath('/images/TJHSST.png')}
          alt="TJ Consulting Club logo"
          className="shrink-0"
          priority
        />
        <div className="hidden h-6 min-w-0 overflow-hidden leading-6 sm:block">
          <div className="ease-custom-cubic transition-transform duration-500 group-hover:-translate-y-6">
            <div className="whitespace-nowrap">TJ Consulting Club</div>
            <div className="whitespace-nowrap">Thomas Jefferson High School for Science and Technology</div>
          </div>
        </div>
      </Link>
      <nav aria-label="Main navigation" className="z-10 flex h-8 shrink-0 items-center gap-3 text-sm font-semibold leading-6 sm:gap-8 sm:text-base">
        <Link href={'/about'} className="inline-flex h-8 items-center leading-6">About</Link>
        <Link href={'/projects'} className="inline-flex h-8 items-center leading-6">Projects</Link>
        <LoginButton />
      </nav>
    </header>
  );
}
