"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { useAuthStore } from "@/stores/auth";
import { Eye, EyeOff, Sparkles, ArrowRight, User, Building2, Users } from "lucide-react";
import { cn } from "@/lib/utils";

const roles = [
  { value: "CREATOR", label: "Creator", desc: "I create content & partner with brands", icon: User },
  { value: "BRAND", label: "Brand", desc: "I run campaigns & hire creators", icon: Building2 },
  { value: "AGENCY", label: "Agency", desc: "I manage brands & creator rosters", icon: Users },
];

export default function RegisterPage() {
  const router = useRouter();
  const { register, isLoading, error, clearError } = useAuthStore();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState("CREATOR");
  const [showPassword, setShowPassword] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await register({ name, email, password, role });
      router.push("/");
    } catch {}
  };

  return (
    <div className="flex min-h-screen">
      {/* ── Left: Branding ── */}
      <div className="hidden lg:flex lg:w-1/2 relative overflow-hidden gradient-dark items-center justify-center">
        <div className="absolute top-1/3 right-1/4 h-96 w-96 rounded-full bg-emerald-500/20 blur-[120px]" />
        <div className="absolute bottom-1/4 left-1/3 h-72 w-72 rounded-full bg-violet-600/15 blur-[100px]" />
        <div className="relative z-10 max-w-md px-12">
          <div className="flex items-center gap-3 mb-8">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl gradient-brand">
              <Sparkles className="h-5 w-5 text-white" />
            </div>
            <span className="text-2xl font-bold gradient-brand-text">Instilify</span>
          </div>
          <h1 className="text-4xl font-bold text-white leading-tight">
            Join the future of
            <br />
            <span className="gradient-brand-text">Creator Commerce</span>
          </h1>
          <p className="mt-4 text-lg text-[var(--text-tertiary)]">
            Everything you need to run your creator economy business. AI-powered, escrow-protected, enterprise-grade.
          </p>
          <div className="mt-10 space-y-3">
            {["AI-powered creator matching", "Escrow-protected payments", "Enterprise-grade security"].map((feature) => (
              <div key={feature} className="flex items-center gap-3">
                <div className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-500/20">
                  <svg className="h-3.5 w-3.5 text-emerald-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                  </svg>
                </div>
                <span className="text-sm text-[var(--text-secondary)]">{feature}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* ── Right: Form ── */}
      <div className="flex flex-1 items-center justify-center px-6 py-12">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, type: "spring" }}
          className="w-full max-w-md"
        >
          <div className="flex items-center gap-3 mb-8 lg:hidden">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl gradient-brand">
              <Sparkles className="h-5 w-5 text-white" />
            </div>
            <span className="text-2xl font-bold gradient-brand-text">Instilify</span>
          </div>

          <h2 className="text-2xl font-bold text-[var(--text-primary)]">Create your account</h2>
          <p className="mt-2 text-sm text-[var(--text-tertiary)]">Start your journey in 30 seconds</p>

          {/* Role Selection */}
          <div className="mt-6 grid grid-cols-3 gap-3">
            {roles.map((r) => (
              <button
                key={r.value}
                type="button"
                onClick={() => setRole(r.value)}
                className={cn(
                  "flex flex-col items-center gap-2 rounded-xl border p-4 text-center transition-all",
                  role === r.value
                    ? "border-[var(--accent-primary)] bg-[var(--accent-primary)]/5"
                    : "border-[var(--border-default)] hover:border-[var(--border-default)] hover:bg-[var(--bg-tertiary)]"
                )}
              >
                <r.icon className={cn("h-5 w-5", role === r.value ? "text-[var(--accent-primary)]" : "text-[var(--text-tertiary)]")} />
                <span className={cn("text-xs font-medium", role === r.value ? "text-[var(--accent-primary)]" : "text-[var(--text-secondary)]")}>
                  {r.label}
                </span>
              </button>
            ))}
          </div>

          {/* Social login */}
          <div className="mt-6 grid grid-cols-2 gap-3">
            <button className="flex items-center justify-center gap-2 rounded-xl border border-[var(--border-default)] px-4 py-2.5 text-sm font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] transition-all">
              <svg className="h-5 w-5" viewBox="0 0 24 24"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" /><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" /><path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" /><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" /></svg>
              Google
            </button>
            <button className="flex items-center justify-center gap-2 rounded-xl border border-[var(--border-default)] px-4 py-2.5 text-sm font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] transition-all">
              <svg className="h-5 w-5" fill="currentColor" viewBox="0 0 24 24"><path d="M12 2C6.477 2 2 6.477 2 12c0 4.42 2.865 8.17 6.839 9.49.5.092.682-.217.682-.482 0-.237-.008-.866-.013-1.7-2.782.603-3.369-1.34-3.369-1.34-.454-1.156-1.11-1.463-1.11-1.463-.908-.62.069-.608.069-.608 1.003.07 1.531 1.03 1.531 1.03.892 1.529 2.341 1.087 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.11-4.555-4.943 0-1.091.39-1.984 1.029-2.683-.103-.253-.446-1.27.098-2.647 0 0 .84-.269 2.75 1.025A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.294 2.747-1.025 2.747-1.025.546 1.377.203 2.394.1 2.647.64.699 1.028 1.592 1.028 2.683 0 3.842-2.339 4.687-4.566 4.935.359.309.678.919.678 1.852 0 1.336-.012 2.415-.012 2.743 0 .267.18.578.688.48C19.138 20.167 22 16.418 22 12c0-5.523-4.477-10-10-10z" /></svg>
              GitHub
            </button>
          </div>

          <div className="my-5 flex items-center gap-4">
            <div className="flex-1 border-t border-[var(--border-default)]" />
            <span className="text-xs text-[var(--text-tertiary)]">or</span>
            <div className="flex-1 border-t border-[var(--border-default)]" />
          </div>

          {error && (
            <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}
              className="mb-4 rounded-xl bg-red-500/10 border border-red-500/20 p-3 text-sm text-red-400">
              {error}
            </motion.div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="text-sm font-medium text-[var(--text-secondary)]">Full Name</label>
              <input type="text" value={name} onChange={(e) => { setName(e.target.value); clearError(); }}
                placeholder="John Doe" required
                className="mt-1.5 w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-secondary)] px-4 py-3 text-sm text-[var(--text-primary)] placeholder-[var(--text-tertiary)] outline-none focus:border-[var(--accent-secondary)] focus:ring-1 focus:ring-[var(--accent-secondary)] transition-all" />
            </div>
            <div>
              <label className="text-sm font-medium text-[var(--text-secondary)]">Email</label>
              <input type="email" value={email} onChange={(e) => { setEmail(e.target.value); clearError(); }}
                placeholder="you@company.com" required
                className="mt-1.5 w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-secondary)] px-4 py-3 text-sm text-[var(--text-primary)] placeholder-[var(--text-tertiary)] outline-none focus:border-[var(--accent-secondary)] focus:ring-1 focus:ring-[var(--accent-secondary)] transition-all" />
            </div>
            <div>
              <label className="text-sm font-medium text-[var(--text-secondary)]">Password</label>
              <div className="relative mt-1.5">
                <input type={showPassword ? "text" : "password"} value={password}
                  onChange={(e) => { setPassword(e.target.value); clearError(); }}
                  placeholder="Min. 8 characters" required minLength={8}
                  className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-secondary)] px-4 py-3 pr-12 text-sm text-[var(--text-primary)] placeholder-[var(--text-tertiary)] outline-none focus:border-[var(--accent-secondary)] focus:ring-1 focus:ring-[var(--accent-secondary)] transition-all" />
                <button type="button" onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)] hover:text-[var(--text-secondary)]">
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <motion.button whileHover={{ scale: 1.01 }} whileTap={{ scale: 0.99 }} disabled={isLoading} type="submit"
              className={cn(
                "flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold text-white transition-all",
                "gradient-brand shadow-lg hover:shadow-xl",
                isLoading && "opacity-70 cursor-not-allowed"
              )}>
              {isLoading ? (
                <div className="h-5 w-5 animate-spin rounded-full border-2 border-white/20 border-t-white" />
              ) : (
                <>Create Account <ArrowRight className="h-4 w-4" /></>
              )}
            </motion.button>
          </form>

          <p className="mt-6 text-center text-sm text-[var(--text-tertiary)]">
            Already have an account?{" "}
            <Link href="/login" className="font-medium text-[var(--accent-primary)] hover:underline">Sign in</Link>
          </p>
          <p className="mt-4 text-center text-xs text-[var(--text-tertiary)]">
            By creating an account, you agree to our{" "}
            <a href="#" className="underline">Terms of Service</a> and{" "}
            <a href="#" className="underline">Privacy Policy</a>
          </p>
        </motion.div>
      </div>
    </div>
  );
}
