'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  FileText,
  FolderOpen,
  GraduationCap,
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
  clearAuthSession,
  fetchMe,
  getStoredUser,
  StoredAuthUser,
} from '@/lib/auth-client';

const DASHBOARD_NAV = [
  { href: '/dashboard', label: 'Overview', icon: LayoutDashboard },
  { href: '/scholarships', label: 'Scholarships', icon: SearchCheck },
  { href: '/applications', label: 'Applications', icon: FileText },
  { href: '/profile', label: 'Applicant Profile', icon: UserCircle2 },
  { href: '/documents', label: 'Document Vault', icon: FolderOpen },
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
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [isDark, setIsDark] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem('scholaris-theme');
      const prefersDark =
        saved === 'dark' ||
        (!saved && window.matchMedia('(prefers-color-scheme: dark)').matches);
      document.documentElement.classList.toggle('dark', prefersDark);
      setIsDark(prefersDark);
    } catch {
      // ignore
    }

    const cached = getStoredUser();
    if (cached) {
      setAuthUser(cached);
    }

    let cancelled = false;
    fetchMe()
      .then((me) => {
        if (!cancelled) {
          setAuthUser(me);
          setCheckingAuth(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          clearAuthSession();
          const target = pathname && pathname !== '/dashboard' ? pathname : '/dashboard';
          router.replace(`/login?redirect=${encodeURIComponent(target)}`);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [pathname, router]);

  const toggleTheme = () => {
    const next = !isDark;
    setIsDark(next);
    document.documentElement.classList.toggle('dark', next);
    try {
      localStorage.setItem('scholaris-theme', next ? 'dark' : 'light');
    } catch {
      // ignore
    }
  };

  const handleSignOut = () => {
    clearAuthSession();
    router.push('/login');
  };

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
        className="sticky top-0 z-40 border-b backdrop-blur-md"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileNavOpen((prev) => !prev)}
              style={{ borderColor: 'var(--border)', color: 'var(--ink)' }}
              className="lg:hidden w-10 h-10 rounded-md border inline-flex items-center justify-center cursor-pointer"
              aria-label={mobileNavOpen ? 'Close navigation' : 'Open navigation'}
            >
              {mobileNavOpen ? (
                <X className="w-5 h-5" aria-hidden="true" />
              ) : (
                <Menu className="w-5 h-5" aria-hidden="true" />
              )}
            </button>

            <Link href="/" className="flex items-center gap-2.5 shrink-0">
              <div
                style={{
                  backgroundColor: 'var(--primary)',
                  color: 'var(--on-primary)',
                }}
                className="w-9 h-9 rounded-md flex items-center justify-center"
              >
                <GraduationCap className="w-5 h-5" aria-hidden="true" />
              </div>
              <span className="font-serif text-xl font-bold tracking-tight text-[var(--ink)]">
                Scholaris
              </span>
            </Link>
          </div>

          <div className="flex items-center gap-2.5">
            {authUser?.user?.email && (
              <span className="hidden sm:inline-flex items-center px-3 py-1.5 rounded-md border border-[var(--border)] bg-[var(--surface)] text-xs font-mono text-[var(--ink-2)]">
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
              className="w-10 h-10 rounded-md border inline-flex items-center justify-center cursor-pointer hover:border-[var(--accent)] transition-colors"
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
              style={{
                borderColor: 'var(--border)',
                backgroundColor: 'var(--surface)',
                color: 'var(--ink)',
              }}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-md border text-xs sm:text-sm font-bold cursor-pointer hover:border-[var(--ink)] transition-colors"
            >
              <LogOut className="w-4 h-4" aria-hidden="true" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      <div className="max-w-7xl w-full mx-auto flex-1 px-4 sm:px-6 py-8 grid grid-cols-1 lg:grid-cols-[14.5rem_minmax(0,1fr)] gap-8">
        <aside
          className={`${
            mobileNavOpen ? 'block' : 'hidden'
          } lg:block space-y-1.5`}
        >
          <nav aria-label="Dashboard navigation" className="space-y-1">
            {DASHBOARD_NAV.map((item) => {
              const Icon = item.icon;
              const isActive = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  prefetch={false}
                  onClick={() => setMobileNavOpen(false)}
                  style={
                    isActive
                      ? {
                          backgroundColor: 'var(--surface)',
                          borderColor: 'var(--border)',
                          color: 'var(--ink)',
                        }
                      : undefined
                  }
                  className={`flex items-center gap-2.5 min-h-[42px] px-3.5 rounded-md text-sm font-semibold transition-colors ${
                    isActive
                      ? 'border border-l-[3px] border-l-[var(--accent)] shadow-xs'
                      : 'text-[var(--ink-2)] hover:text-[var(--ink)] hover:bg-[var(--bg-subtle)]'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      isActive ? 'text-[var(--accent-ink)]' : 'text-[var(--ink-muted)]'
                    }`}
                    aria-hidden="true"
                  />
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </aside>

        <main id="main-content" tabIndex={-1} className="min-w-0 focus:outline-none">
          {children}
        </main>
      </div>
    </div>
  );
}
