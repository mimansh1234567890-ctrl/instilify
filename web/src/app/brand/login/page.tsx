"use client";

import { useState } from 'react';
import { useRouter } from 'next/navigation';

import { brandApi } from '@/lib/brand-api';

/**
 * Signing in as a brand, on a desktop.
 *
 * The same credentials as the app — this is one account that can be used from
 * either place, not a separate web login. A brand who set a password on their
 * phone signs in here with it.
 */
export default function BrandLogin() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await brandApi.login(email, password);

      /**
       * The role is checked after signing in, not before.
       *
       * A creator's credentials are valid — they just have nothing to do here,
       * and every brand endpoint would refuse them one screen later with a 403
       * and no explanation. Saying so at the door is kinder than letting them
       * find an empty dashboard.
       */
      const me = await brandApi.me();
      if (me.role !== 'BRAND') {
        brandApi.logout();
        setError(
          me.role === 'CREATOR'
            ? 'This is the brand dashboard. Creator accounts work in the Instilify app.'
            : 'This account cannot use the brand dashboard.',
        );
        return;
      }

      router.push('/brand');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not sign in');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-neutral-950 flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="mb-8 text-center">
          <h1 className="text-2xl font-semibold text-neutral-100">Instilify for brands</h1>
          <p className="text-neutral-400 mt-2 text-sm leading-relaxed">
            Briefs, applicants, contracts and payouts — on a screen big enough to read them.
          </p>
        </div>

        <form
          onSubmit={submit}
          className="bg-neutral-900 border border-neutral-800 rounded-2xl p-8 space-y-5"
        >
          {error && (
            <div
              role="alert"
              className="p-3 bg-red-500/10 border border-red-500/20 rounded-lg text-red-400 text-sm leading-relaxed"
            >
              {error}
            </div>
          )}

          <div className="space-y-2">
            <label htmlFor="email" className="text-sm font-medium text-neutral-300">
              Email
            </label>
            <input
              id="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full bg-neutral-950 border border-neutral-800 rounded-lg px-4 py-2.5 text-neutral-100 focus:outline-none focus:ring-2 focus:ring-orange-500/50"
              placeholder="you@yourbrand.com"
            />
          </div>

          <div className="space-y-2">
            <label htmlFor="password" className="text-sm font-medium text-neutral-300">
              Password
            </label>
            <input
              id="password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full bg-neutral-950 border border-neutral-800 rounded-lg px-4 py-2.5 text-neutral-100 focus:outline-none focus:ring-2 focus:ring-orange-500/50"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-orange-500 hover:bg-orange-400 disabled:opacity-50 text-neutral-950 font-semibold rounded-lg py-2.5 transition-colors"
          >
            {loading ? 'Signing in…' : 'Sign in'}
          </button>

          {/* Said rather than hidden: two-factor is enforced server-side on
              accounts that have it, and a login that simply fails with no
              explanation is the worst version of that. */}
          <p className="text-xs text-neutral-500 leading-relaxed">
            Same account as the Instilify app. If your account has two-factor turned on, finish
            signing in there — the dashboard does not prompt for a code yet.
          </p>
        </form>
      </div>
    </div>
  );
}
