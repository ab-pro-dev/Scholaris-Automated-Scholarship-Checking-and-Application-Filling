'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useTheme } from '@/components/use-theme';
import { Wordmark } from '@/components/orbit';
import { ArrowRight, LogOut, Menu, Moon, Sun, X } from 'lucide-react';
import {
  signOut,
  hasCookieSession,
  fetchMe,
  getStoredAccessToken,
  getStoredUser,
  watchSessionChanges,
} from '@/lib/auth-client';

const NAV_LINKS = [
  { href: '/#verify', label: 'Check a link' },
  { href: '/#workflow', label: 'How it works' },
  { href: '/#safeguards', label: 'Safety' },
  { href: '/#faq', label: 'FAQ' },
];

export function LandingHeader() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { isDark, toggleTheme } = useTheme();
  const [signedInEmail, setSignedInEmail] = useState<string | null>(null);
  const headerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    let active = true;
    const sync = () => {
      setSignedInEmail(getStoredAccessToken() ? getStoredUser()?.user.email ?? null : null);
      if (hasCookieSession() && !getStoredUser()) {
        void fetchMe().then(me => {
          if (active && getStoredUser()?.user.id === me.user.id) setSignedInEmail(me.user.email);
        }).catch(() => {});
      }
      setMobileOpen(false);
    };
    sync();
    const stop = watchSessionChanges(sync);
    return () => { active = false; stop(); };
  }, []);

  const handleSignOut = async () => {
    setSignedInEmail(null);
    setMobileOpen(false);
    if (!await signOut()) window.location.replace('/login');
  };

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileOpen(false);
    };
    const onPointerDown = (e: MouseEvent) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        setMobileOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, [mobileOpen]);


  return (
    <header
      ref={headerRef}
      style={{
        backgroundColor: 'var(--nav-bg)',
        borderColor: 'var(--border)',
      }}
      className="sticky top-0 z-50 border-b backdrop-blur-md transition-colors duration-200"
    >
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60] focus:px-4 focus:py-2 focus:rounded-md focus:bg-[var(--primary)] focus:text-[var(--on-primary)] focus:text-sm focus:font-bold"
      >
        Skip to main content
      </a>

      <div className="orbit-wrap h-[76px] flex items-center justify-between gap-4">
        <Link href="/" className="flex items-center gap-2.5 shrink-0 cursor-pointer">
          <Wordmark />
        </Link>

        <nav className="hidden lg:flex items-center gap-6" aria-label="Primary navigation">
          {NAV_LINKS.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="text-sm font-bold text-[var(--ink-2)] hover:text-[var(--ink)] transition-colors duration-150 cursor-pointer"
            >
              {item.label}
            </a>
          ))}
        </nav>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
            title={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
            style={{
              borderColor: 'var(--border)',
              backgroundColor: 'var(--surface)',
              color: 'var(--ink)',
            }}
            className="w-11 h-11 rounded-md border inline-flex items-center justify-center cursor-pointer hover:border-[var(--accent)] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            {isDark ? (
              <Sun className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Moon className="w-4 h-4" aria-hidden="true" />
            )}
          </button>

          {signedInEmail ? (
            <>
              <Link
                href="/dashboard"
                prefetch={false}
                style={{
                  backgroundColor: 'var(--primary)',
                  color: 'var(--on-primary)',
                }}
                className="hidden sm:inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded-md text-sm font-bold hover:opacity-90 transition-opacity duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                Dashboard
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>
              <button
                type="button"
                onClick={handleSignOut}
                title={`Sign out (${signedInEmail})`}
                style={{ borderColor: 'var(--border)', color: 'var(--ink)' }}
                className="hidden sm:inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 rounded-md border text-sm font-bold hover:border-[var(--ink)] transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                <LogOut className="w-4 h-4" aria-hidden="true" />
                Sign Out
              </button>
            </>
          ) : (
            <>
              <Link
                href="/login"
                prefetch={false}
                style={{ borderColor: 'var(--border)', color: 'var(--ink)' }}
                className="hidden sm:inline-flex items-center justify-center min-h-[44px] px-4 rounded-md border text-sm font-bold hover:border-[var(--ink)] transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                Sign in
              </Link>

              <Link
                href="/register"
                prefetch={false}
                style={{
                  backgroundColor: 'var(--primary)',
                  color: 'var(--on-primary)',
                }}
                className="hidden sm:inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded-md text-sm font-bold hover:opacity-90 transition-opacity duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                Get started
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>
            </>
          )}

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            style={{ borderColor: 'var(--border)', color: 'var(--ink)' }}
            className="lg:hidden w-11 h-11 rounded-md border inline-flex items-center justify-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            aria-expanded={mobileOpen}
            aria-controls="mobile-drawer"
            aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
          >
            {mobileOpen ? (
              <X className="w-5 h-5" aria-hidden="true" />
            ) : (
              <Menu className="w-5 h-5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div
          id="mobile-drawer"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border)',
          }}
          className="lg:hidden border-t px-4 pt-3 pb-5 space-y-2 shadow-lg"
        >
          {NAV_LINKS.map((item) => (
            <a
              key={item.href}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              className="flex items-center min-h-[44px] px-3 rounded-md text-sm font-bold text-[var(--ink-2)] hover:text-[var(--ink)]"
            >
              {item.label}
            </a>
          ))}
          <div className="pt-2 flex flex-col gap-2">
            {signedInEmail ? (
              <>
                <Link
                  href="/dashboard"
                  prefetch={false}
                  onClick={() => setMobileOpen(false)}
                  style={{
                    backgroundColor: 'var(--primary)',
                    color: 'var(--on-primary)',
                  }}
                  className="min-h-[44px] flex items-center justify-center gap-2 rounded-md text-sm font-bold"
                >
                  Dashboard
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </Link>
                <button
                  type="button"
                  onClick={handleSignOut}
                  style={{ borderColor: 'var(--border)', color: 'var(--ink)' }}
                  className="min-h-[44px] flex items-center justify-center gap-2 rounded-md border text-sm font-bold"
                >
                  <LogOut className="w-4 h-4" aria-hidden="true" />
                  Sign Out
                </button>
              </>
            ) : (
              <>
                <Link
                  href="/login"
                  prefetch={false}
                  onClick={() => setMobileOpen(false)}
                  style={{ borderColor: 'var(--border)', color: 'var(--ink)' }}
                  className="min-h-[44px] flex items-center justify-center rounded-md border text-sm font-bold"
                >
                  Sign in
                </Link>
                <Link
                  href="/register"
                  prefetch={false}
                  onClick={() => setMobileOpen(false)}
                  style={{
                    backgroundColor: 'var(--primary)',
                    color: 'var(--on-primary)',
                  }}
                  className="min-h-[44px] flex items-center justify-center gap-2 rounded-md text-sm font-bold"
                >
                  Get started
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </Link>
              </>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
