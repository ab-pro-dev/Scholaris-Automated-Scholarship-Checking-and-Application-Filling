'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useTheme } from '@/components/use-theme';
import { DashboardAccount } from '@/components/dashboard-account';
import { SkipToContent, Wordmark } from '@/components/orbit';
import { usePathname, useRouter } from 'next/navigation';
import {
  FileText,
  FolderOpen,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  Moon,
  SearchCheck,
  Sun,
  UserCircle2,
  X,
} from 'lucide-react';
import {
  signOut,
  hasCookieSession,
  fetchMe,
  getStoredUser,
  SessionChangedError,
  StoredAuthUser,
  watchDashboardSession,
} from '@/lib/auth-client';

const DASHBOARD_NAV = [
  { href: '/dashboard', label: 'Overview', icon: LayoutDashboard },
  { href: '/scholarships', label: 'Scholarships', icon: SearchCheck },
  { href: '/applications', label: 'Applications', icon: FileText },
  { href: '/profile', label: 'Profile', icon: UserCircle2 },
  { href: '/documents', label: 'Documents', icon: FolderOpen },
];

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [authUser, setAuthUser] = useState<StoredAuthUser | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [verificationFailed, setVerificationFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const { isDark, toggleTheme } = useTheme();

  const menuButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!mobileNavOpen) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileNavOpen(false);
        menuButton.current?.focus();
      }
    };
    document.addEventListener('keydown', close);
    return () => document.removeEventListener('keydown', close);
  }, [mobileNavOpen]);

  const signingOut = useRef(false);
  useEffect(() => watchDashboardSession(() => {
    // Drop all route state, including private form data and cached Next.js pages.
    setAuthUser(null);
    setCheckingAuth(true);
    if (!signingOut.current) window.location.replace(getStoredUser() || hasCookieSession() ? '/dashboard' : '/login');
  }), []);

  useEffect(() => {
    const cached = getStoredUser();
    if (cached) {
      setAuthUser(cached);
    }

    let cancelled = false;
    fetchMe()
      .then((me) => {
        if (!cancelled) {
          setVerificationFailed(false);
          setAuthUser(me);
          setCheckingAuth(false);
        }
      })
      .catch((error) => {
        if (!cancelled) {
          if (error instanceof SessionChangedError) return;
          if (error.message !== 'UNAUTHORIZED') {
            setVerificationFailed(true);
            setCheckingAuth(false);
            return;
          }
          const target = pathname && pathname !== '/dashboard' ? pathname : '/dashboard';
          router.replace(`/login?redirect=${encodeURIComponent(target)}`);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [pathname, router, attempt]);


  const handleSignOut = async () => {
    signingOut.current = true;
    setAuthUser(null);
    setVerificationFailed(false);
    setCheckingAuth(true);
    try { await signOut(); } finally { window.location.replace('/login'); }
  };

  if (verificationFailed) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-[var(--bg)] px-6 text-[var(--ink)]">
        <div className="max-w-sm">
          <h1 className="text-xl font-semibold">We couldn’t verify your session</h1>
          <p role="status" className="mt-2 text-sm leading-6">
            {checkingAuth ? 'Checking your session…' : 'Check your connection and try again. If the service is busy, wait a moment.'}
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-4">
            <button
              type="button"
              disabled={checkingAuth}
              onClick={() => {
                setCheckingAuth(true);
                setAttempt(value => value + 1);
              }}
              className="min-h-11 rounded-lg bg-[var(--primary)] px-5 text-sm font-semibold text-[var(--on-primary)] hover:bg-[var(--primary-hover)] disabled:opacity-60"
            >
              Try again
            </button>
            <button type="button" onClick={handleSignOut} className="min-h-11 px-2 text-sm underline">
              Sign out
            </button>
          </div>
        </div>
      </main>
    );
  }

  if (checkingAuth && !authUser) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg)]">
        <div className="flex items-center gap-2.5 text-sm font-mono text-[var(--ink-2)]">
          <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)]" aria-hidden="true" />
          Verifying session…
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg)]">
      <header
        style={{
          backgroundColor: 'var(--nav-bg)',
          borderColor: 'var(--border)',
        }}
        className="sticky top-0 z-40 border-b"
      >
        <SkipToContent onClick={() => setMobileNavOpen(false)} />
        <div className="orbit-wrap relative h-[76px] flex items-center justify-between gap-1 sm:gap-4">
          <div className="flex items-center gap-1 sm:gap-3">
            <button
              type="button"
              ref={menuButton}
              onClick={() => setMobileNavOpen((prev) => !prev)}
              style={{ borderColor: 'var(--border)', color: 'var(--ink)' }}
              className="lg:hidden w-11 h-11 rounded-md border inline-flex items-center justify-center cursor-pointer"
              aria-expanded={mobileNavOpen}
              aria-controls="workspace-nav"
              aria-label={mobileNavOpen ? 'Close navigation' : 'Open navigation'}
            >
              {mobileNavOpen ? (
                <X className="w-5 h-5" aria-hidden="true" />
              ) : (
                <Menu className="w-5 h-5" aria-hidden="true" />
              )}
            </button>

            <Link href="/" className="flex items-center gap-2.5 shrink-0">
              <Wordmark />
            </Link>
          </div>

          <nav id="workspace-nav" aria-label="Dashboard navigation"
            className={`${mobileNavOpen ? 'flex' : 'hidden'} absolute top-full inset-x-0 max-h-[calc(100dvh-76px)] overflow-y-auto lg:max-h-none lg:overflow-visible flex-col gap-1 rounded-b-xl border border-[var(--border)] bg-[var(--nav-bg)] p-3 shadow-lg lg:static lg:flex lg:flex-row lg:border-0 lg:p-0 lg:shadow-none`}>
            {DASHBOARD_NAV.map(({ href, label, icon: Icon }) => {
              const current = pathname === href || pathname.startsWith(href + '/');
              return (
                <Link key={href} href={href} prefetch={false}
                  aria-current={current ? 'page' : undefined}
                  onClick={() => setMobileNavOpen(false)}
                  className={`inline-flex min-h-11 items-center gap-3 rounded-lg px-2 xl:px-3 text-sm font-semibold hover:bg-[var(--surface)] ${current
                    ? 'bg-[var(--surface)] text-[var(--accent-ink)]'
                    : 'text-[var(--ink-2)]'}`}>
                  <Icon className="size-4 lg:hidden" aria-hidden="true" />
                  {label}
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-1 sm:gap-2.5">
            {authUser?.user?.email && (
              <span className="hidden sm:block max-w-[30vw] lg:max-w-[9vw] xl:max-w-[14vw] truncate text-sm text-[var(--ink-2)]">
                {authUser.user.email}
              </span>
            )}

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
              style={{
                borderColor: 'var(--border)',
                backgroundColor: 'var(--surface)',
                color: 'var(--ink)',
              }}
              className="w-11 h-11 rounded-md border inline-flex items-center justify-center cursor-pointer hover:border-[var(--accent)] transition-colors"
            >
              {isDark ? (
                <Sun className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Moon className="w-4 h-4" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={handleSignOut}
              aria-label="Sign Out"
              style={{
                borderColor: 'var(--border)',
                backgroundColor: 'var(--surface)',
                color: 'var(--ink)',
              }}
              className="inline-flex items-center gap-1.5 min-h-[44px] px-3 rounded-md border text-xs sm:text-sm font-bold cursor-pointer hover:border-[var(--ink)] transition-colors"
            >
              <LogOut className="w-4 h-4" aria-hidden="true" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      <main id="main-content" tabIndex={-1} className="orbit-wrap scroll-mt-[77px] flex-1 min-w-0 py-8 lg:py-12 focus:outline-none">
        <DashboardAccount.Provider value={authUser}>{children}</DashboardAccount.Provider>
      </main>
    </div>
  );
}
