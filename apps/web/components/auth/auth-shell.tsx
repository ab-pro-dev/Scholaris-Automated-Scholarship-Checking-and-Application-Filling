import type { ReactNode } from 'react';
import { LandingHeader } from '@/components/landing/landing-header';
import { OrbitBook } from '@/components/orbit';

interface AuthShellProps {
  title: string;
  subtitle: string;
  children: ReactNode;
}

export function AuthShell({ title, subtitle, children }: AuthShellProps) {
  return (
    <div className="min-h-screen flex flex-col">
      <LandingHeader />
      <main id="main-content" tabIndex={-1}
        className="orbit-wrap flex-1 grid lg:grid-cols-[1fr_28rem] gap-7 lg:gap-20 items-center py-8 lg:py-14 focus:outline-none">
        <div className="min-w-0 max-w-md mx-auto lg:mx-0 lg:max-w-xl">
          <div className="hidden lg:block w-64 mb-6"><OrbitBook /></div>
          <h1 className="text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight [text-wrap:balance]">{title}</h1>
          <p className="mt-4 max-w-md leading-relaxed text-[var(--ink-2)]">{subtitle}</p>
        </div>
        <section className="min-w-0 w-full max-w-md mx-auto rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-8">
          {children}
        </section>
      </main>
    </div>
  );
}
