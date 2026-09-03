"use client";

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

import { brandApi, brandToken, type Me } from '@/lib/brand-api';

/**
 * The shell every brand page sits in, and the gate in front of them.
 *
 * The gate is a convenience, not a boundary. Every endpoint behind it is
 * guarded on the server, and this only stops somebody landing on a page that
 * would render empty and then 401 — the same reason `useRole` exists in the
 * mobile app.
 */
export default function BrandLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [checked, setChecked] = useState(false);

  const isLogin = pathname?.startsWith('/brand/login');

  useEffect(() => {
    // The login page returns below before `checked` is ever read, so it needs
    // no flag — and setting one here synchronously is a cascading render.
    if (isLogin) return;

    if (!brandToken.get()) {
      router.replace('/brand/login');
      return;
    }

    let cancelled = false;
    brandApi
      .me()
      .then((who) => {
        if (!cancelled) setMe(who);
      })
      .catch(() => {
        // `request` already redirects on a 401. Anything else — a dead network
        // — must not sign somebody out, so this only stops the spinner.
      })
      .finally(() => {
        if (!cancelled) setChecked(true);
      });

    return () => {
      cancelled = true;
    };
  }, [isLogin, router]);

  if (isLogin) return <>{children}</>;

  if (!checked) {
    return (
      <div className="min-h-screen bg-neutral-950 flex items-center justify-center">
        <p className="text-neutral-500 text-sm">Loading…</p>
      </div>
    );
  }

  const nav = [
    { href: '/brand', label: 'Campaigns' },
  ];

  return (
    <div className="min-h-screen bg-neutral-950 text-neutral-100">
      <header className="border-b border-neutral-800 sticky top-0 bg-neutral-950/90 backdrop-blur z-10">
        <div className="max-w-6xl mx-auto px-6 h-14 flex items-center justify-between gap-6">
          <div className="flex items-center gap-6">
            <Link href="/brand" className="font-semibold tracking-tight">
              Instilify
            </Link>
            <nav className="flex items-center gap-4">
              {nav.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`text-sm transition-colors ${
                    pathname === item.href
                      ? 'text-neutral-100'
                      : 'text-neutral-400 hover:text-neutral-200'
                  }`}
                >
                  {item.label}
                </Link>
              ))}
            </nav>
          </div>

          <div className="flex items-center gap-4">
            {me && <span className="text-sm text-neutral-400">{me.name}</span>}
            <button
              onClick={() => brandApi.logout()}
              className="text-sm text-neutral-400 hover:text-neutral-200 transition-colors"
            >
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-6 py-8">{children}</main>
    </div>
  );
}
