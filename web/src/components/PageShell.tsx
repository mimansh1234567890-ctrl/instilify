"use client";

import { motion } from "framer-motion";
import Link from "next/link";
import type { ReactNode } from "react";

/**
 * The frame every marketing page after the landing page sits in.
 *
 * One shell rather than a header and footer copied four times: the nav is the
 * thing most likely to drift, and a stale link on a page a stranger lands on is
 * the cheapest possible way to look unfinished.
 */
export function PageShell({
  eyebrow,
  title,
  intro,
  children,
}: {
  eyebrow: string;
  title: string;
  intro: string;
  children: ReactNode;
}) {
  return (
    <main className="min-h-screen bg-[var(--ink)] text-[var(--paper)]">
      <nav className="sticky top-0 z-50 backdrop-blur-xl bg-[var(--ink)]/80 border-b border-[var(--paper)]/[0.06]">
        <div className="mx-auto max-w-6xl px-6 h-16 flex items-center justify-between">
          <Link href="/" className="font-black tracking-tight text-lg">
            Instilify
          </Link>
          <div className="flex items-center gap-6 text-sm text-[var(--paper)]/50">
            <Link href="/features" className="hover:text-[var(--paper)] transition-colors">Features</Link>
            <Link href="/security" className="hover:text-[var(--paper)] transition-colors">Security</Link>
            <Link href="/pricing" className="hover:text-[var(--paper)] transition-colors">Pricing</Link>
            <Link href="/about" className="hover:text-[var(--paper)] transition-colors">About</Link>
          </div>
        </div>
      </nav>

      <header className="px-6 pt-24 pb-16 border-b border-[var(--paper)]/[0.04]">
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
          className="mx-auto max-w-3xl text-center"
        >
          <p className="text-xs font-bold text-[#E0402F] tracking-[0.2em] uppercase mb-4">{eyebrow}</p>
          <h1 className="text-4xl md:text-5xl font-black tracking-tight text-balance">{title}</h1>
          <p className="mt-5 text-[var(--paper)]/45 leading-relaxed">{intro}</p>
        </motion.div>
      </header>

      <div className="px-6 py-20">
        <div className="mx-auto max-w-5xl">{children}</div>
      </div>

      <footer className="px-6 py-12 border-t border-[var(--paper)]/[0.06] text-sm text-[var(--paper)]/35">
        <div className="mx-auto max-w-5xl flex flex-col sm:flex-row gap-4 justify-between">
          <span>© {new Date().getFullYear()} Instilify</span>
          <div className="flex gap-6">
            <Link href="/features" className="hover:text-[var(--paper)]/70 transition-colors">Features</Link>
            <Link href="/security" className="hover:text-[var(--paper)]/70 transition-colors">Security</Link>
            <Link href="/pricing" className="hover:text-[var(--paper)]/70 transition-colors">Pricing</Link>
            <Link href="/about" className="hover:text-[var(--paper)]/70 transition-colors">About</Link>
            <Link href="/privacy" className="hover:text-[var(--paper)]/70 transition-colors">Privacy</Link>
            <Link href="/terms" className="hover:text-[var(--paper)]/70 transition-colors">Terms</Link>
            <Link href="/support" className="hover:text-[var(--paper)]/70 transition-colors">Support</Link>
          </div>
        </div>
      </footer>
    </main>
  );
}

/** A titled block with a short body. Every one is a claim, so keep them checkable. */
export function Item({ title, children }: { title: string; children: ReactNode }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-80px" }}
      transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
      className="p-7 rounded-2xl bg-[var(--paper)]/[0.02] border border-[var(--paper)]/[0.05]"
    >
      <h2 className="text-lg font-semibold mb-2.5">{title}</h2>
      <p className="text-sm text-[var(--paper)]/45 leading-relaxed">{children}</p>
    </motion.div>
  );
}

export function Grid({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-1 md:grid-cols-2 gap-5">{children}</div>;
}
