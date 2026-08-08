"use client";

import { motion, type Variants } from "framer-motion";
import {
  Sparkles, Shield, BarChart3, Users, Rocket,
  ArrowRight, Star, CheckCircle2, Download, Smartphone,
  Lock, MessageSquare, Wallet, Target, Award, ChevronDown, Play, Apple,
} from "lucide-react";
import { useState } from "react";
import { PUBLISHED, contact, earlyAccessMail, social, store } from "@/lib/site";

/* ─── Custom Logo SVG ─── */
const InstilifyLogo = ({ size = 32, className = "" }: { size?: number; className?: string }) => (
  <svg width={size} height={size} viewBox="0 0 40 40" fill="none" className={className}>
    {/* Geometric prism / crystal mark */}
    <defs>
      <linearGradient id="logoGrad1" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#00d4ff" />
        <stop offset="100%" stopColor="#a855f7" />
      </linearGradient>
      <linearGradient id="logoGrad2" x1="100%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stopColor="#a855f7" />
        <stop offset="50%" stopColor="#00d4ff" />
        <stop offset="100%" stopColor="#f59e0b" />
      </linearGradient>
    </defs>
    {/* Left facet */}
    <path d="M20 2L6 12L6 28L20 38L20 2Z" fill="url(#logoGrad1)" opacity="0.9" />
    {/* Right facet */}
    <path d="M20 2L34 12L34 28L20 38L20 2Z" fill="url(#logoGrad2)" opacity="0.7" />
    {/* Center line / refraction */}
    <path d="M20 8L12 14L12 26L20 32L28 26L28 14L20 8Z" fill="white" opacity="0.15" />
    {/* Inner diamond */}
    <path d="M20 14L16 18L16 22L20 26L24 22L24 18L20 14Z" fill="white" opacity="0.25" />
  </svg>
);

/* ─── Wordmark ─── */
const InstilifyWordmark = ({ className = "" }: { className?: string }) => (
  <span className={`font-extrabold tracking-tight ${className}`}>
    <span className="text-white">instili</span>
    <span className="bg-gradient-to-r from-[#00d4ff] to-[#a855f7] bg-clip-text text-transparent">fy</span>
  </span>
);

/* ─── Animations ─── */
// Framer's `ease` takes a cubic-bezier 4-tuple; a bare array literal widens
// to number[] and fails to match. Annotating as Variants types it correctly.
const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];

const fadeUp: Variants = {
  hidden: { opacity: 0, y: 30 },
  visible: (i: number) => ({
    opacity: 1, y: 0,
    transition: { delay: i * 0.1, duration: 0.6, ease: EASE_OUT }
  }),
};
const stagger: Variants = { visible: { transition: { staggerChildren: 0.08 } } };

/* ─── Data ─── */
const FEATURES = [
  { icon: Sparkles, title: "AI-Powered Matching", desc: "50+ signal analysis to match perfect creators with your brand goals, audience, and budget.", color: "from-[#00d4ff] to-[#0ea5e9]" },
  { icon: Target, title: "Campaign Management", desc: "Create, track, and optimize campaigns with real-time dashboards, milestones, and workflows.", color: "from-[#a855f7] to-[#7c3aed]" },
  { icon: Shield, title: "Secure Escrow", desc: "Bank-grade escrow. Funds released only after both parties approve deliverables.", color: "from-[#10b981] to-[#059669]" },
  { icon: MessageSquare, title: "Real-Time Chat", desc: "Built-in messaging with file sharing, voice notes, and AI caption suggestions.", color: "from-[#f43f5e] to-[#e11d48]" },
  { icon: Wallet, title: "Smart Payments", desc: "Automated invoicing, GST-ready tax docs, multi-currency payouts — UPI, bank, PayPal.", color: "from-[#f59e0b] to-[#d97706]" },
  { icon: BarChart3, title: "Deep Analytics", desc: "Cross-platform analytics across Instagram, YouTube, TikTok with ROI tracking.", color: "from-[#3b82f6] to-[#2563eb]" },
  { icon: Users, title: "CRM & Pipeline", desc: "Full CRM with contact stages, deal tracking, automated follow-ups for agencies.", color: "from-[#14b8a6] to-[#0d9488]" },
  { icon: Award, title: "Media Kit Builder", desc: "Auto-generated shareable media kits with verified metrics and rate cards.", color: "from-[#ec4899] to-[#db2777]" },
  { icon: Lock, title: "Smart Contracts", desc: "AI-generated contracts with milestone payments, content rights, dispute resolution.", color: "from-[#ef4444] to-[#dc2626]" },
];

const STATS = [
  { value: "50K+", label: "Creators" },
  { value: "2K+", label: "Brands" },
  { value: "₹15Cr+", label: "Processed" },
  { value: "99.9%", label: "Uptime" },
];

const TESTIMONIALS = [
  { name: "Priya Sharma", role: "Creator · 1.2M followers", text: "Instilify completely changed how I work with brands. The escrow system gives me confidence, and the AI suggestions help me write better captions.", avatar: "P", rating: 5 },
  { name: "Rohit Mehta", role: "Marketing Head · Nike India", text: "We reduced our campaign management time by 70%. The analytics dashboard alone is worth switching to Instilify.", avatar: "R", rating: 5 },
  { name: "Aisha Khan", role: "Agency CEO · InfluencerHub", text: "Managing 200+ creators across 50 brands was chaos. Instilify's CRM and pipeline tools brought order to everything.", avatar: "A", rating: 5 },
];

const FAQS = [
  { q: "What is Instilify?", a: "Instilify is the AI-powered operating system for the creator economy. It helps brands, agencies, and creators manage campaigns, payments, contracts, analytics, and communication from one app." },
  { q: "Is Instilify free for creators?", a: "Yes! Creators can sign up and use Instilify for free. We charge a small platform fee only when a payment is processed through our escrow system." },
  { q: "How is this different from influencer marketplaces?", a: "Marketplaces just connect brands with creators. Instilify is a complete business OS — campaign management, contracts, escrow payments, CRM, analytics, content library, and AI tools — all in one app." },
  { q: "Is my payment secure?", a: "Absolutely. We use bank-grade encryption and RBI-compliant escrow accounts. Your money is held securely and only released when both parties approve." },
  { q: "Which platforms are supported?", a: "Instagram, YouTube, TikTok, Twitter/X, and more. Our AI can pull analytics from all major platforms and provide unified insights." },
  { q: "Is it available on iOS and Android?", a: "Yes! Instilify is available on both the Apple App Store and Google Play Store. Download it today and get started in minutes." },
];

const PLANS = [
  { name: "Creator", price: "Free", period: "forever", desc: "Everything you need as a creator", features: ["Unlimited campaigns", "Media Kit builder", "Escrow payments", "Basic analytics", "Chat & messaging", "Portfolio showcase"], cta: "Download Free", popular: false },
  { name: "Pro", price: "₹999", period: "/month", desc: "For serious creators and small brands", features: ["Everything in Creator", "Advanced analytics", "AI assistant", "Priority matching", "Team members (3)", "Content library", "Custom contracts"], cta: "Start Free Trial", popular: true },
  { name: "Agency", price: "₹4,999", period: "/month", desc: "For agencies managing multiple brands", features: ["Everything in Pro", "Unlimited team members", "CRM & pipeline", "White-label reports", "API access", "Dedicated support", "Custom integrations"], cta: "Contact Sales", popular: false },
];

export default function Home() {
  const [openFaq, setOpenFaq] = useState<number | null>(null);

  return (
    <div className="min-h-screen bg-black text-white overflow-x-hidden">
      {/* ═══ NAVBAR ═══ */}
      <nav className="fixed top-0 left-0 right-0 z-50 border-b border-white/[0.04]">
        <div className="mx-auto max-w-7xl px-6 backdrop-blur-2xl bg-black/70">
          <div className="flex h-16 items-center justify-between">
            <div className="flex items-center gap-2.5">
              <InstilifyLogo size={30} />
              <InstilifyWordmark className="text-lg" />
            </div>
            <div className="hidden md:flex items-center gap-8">
              <a href="#features" className="text-sm text-white/40 hover:text-white transition-colors">Features</a>
              <a href="#how-it-works" className="text-sm text-white/40 hover:text-white transition-colors">How It Works</a>
              <a href="#pricing" className="text-sm text-white/40 hover:text-white transition-colors">Pricing</a>
              <a href="#testimonials" className="text-sm text-white/40 hover:text-white transition-colors">Reviews</a>
              <a href="#faq" className="text-sm text-white/40 hover:text-white transition-colors">FAQ</a>
            </div>
            <a href="#download" className="inline-flex items-center gap-2 px-5 py-2 rounded-full bg-gradient-to-r from-[#00d4ff] to-[#a855f7] text-sm font-semibold text-white hover:opacity-90 transition-opacity">
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Download App</span>
              <span className="sm:hidden">Get App</span>
            </a>
          </div>
        </div>
      </nav>

      {/* ═══ HERO ═══ */}
      <section className="relative pt-36 pb-24 px-6 overflow-hidden">
        {/* Ambient glows */}
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[900px] h-[600px] bg-gradient-to-b from-[#00d4ff]/10 via-[#a855f7]/5 to-transparent rounded-full blur-[120px] pointer-events-none" />
        <div className="absolute top-32 right-[5%] w-64 h-64 bg-[#a855f7]/8 rounded-full blur-[100px] pointer-events-none" />
        <div className="absolute top-48 left-[5%] w-64 h-64 bg-[#00d4ff]/8 rounded-full blur-[100px] pointer-events-none" />

        {/* Grid pattern */}
        <div className="absolute inset-0 opacity-[0.015]" style={{ backgroundImage: 'linear-gradient(rgba(255,255,255,0.1) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.1) 1px, transparent 1px)', backgroundSize: '60px 60px' }} />

        <motion.div initial="hidden" animate="visible" variants={stagger} className="relative mx-auto max-w-5xl text-center">
          {/* Badge */}
          <motion.div variants={fadeUp} custom={0} className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full border border-white/[0.06] bg-white/[0.03] text-sm text-white/50 mb-8">
            <span className="w-2 h-2 rounded-full bg-[#00d4ff] animate-pulse" />
            Now in Public Beta — Join 50K+ Creators
          </motion.div>

          {/* Logo */}
          <motion.div variants={fadeUp} custom={0.5} className="flex justify-center mb-8">
            <InstilifyLogo size={64} />
          </motion.div>

          <motion.h1 variants={fadeUp} custom={1} className="text-5xl md:text-[5rem] font-black tracking-tight leading-[0.95] mb-6">
            <span className="block text-white">The Operating System</span>
            <span className="block bg-gradient-to-r from-[#00d4ff] via-[#a855f7] to-[#f59e0b] bg-clip-text text-transparent">for Creator Commerce</span>
          </motion.h1>

          <motion.p variants={fadeUp} custom={2} className="text-lg md:text-xl text-white/35 max-w-2xl mx-auto mb-12 leading-relaxed font-light">
            AI-powered platform for brands, agencies, and creators to manage campaigns, payments, contracts, and analytics — all from one app.
          </motion.p>

          <motion.div variants={fadeUp} custom={3} className="flex flex-col sm:flex-row items-center justify-center gap-4">
            <a href="#download" className="group inline-flex items-center gap-3 px-8 py-4 rounded-2xl bg-gradient-to-r from-[#00d4ff] to-[#a855f7] text-base font-bold text-white hover:shadow-lg hover:shadow-[#00d4ff]/20 transition-all">
              <Download className="w-5 h-5" />
              {PUBLISHED ? "Download for Free" : "Get Early Access"}
              <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
            </a>
            <a href="#features" className="inline-flex items-center gap-2 px-8 py-4 rounded-2xl border border-white/[0.08] text-base font-semibold text-white/70 hover:text-white hover:border-white/[0.15] hover:bg-white/[0.03] transition-all">
              <Play className="w-4 h-4" />
              See How It Works
            </a>
          </motion.div>

          {/* Stats */}
          <motion.div variants={fadeUp} custom={4} className="mt-20 grid grid-cols-2 md:grid-cols-4 gap-8 max-w-3xl mx-auto">
            {STATS.map((stat, i) => (
              <div key={i} className="text-center">
                <div className="text-3xl md:text-4xl font-black bg-gradient-to-r from-[#00d4ff] to-[#a855f7] bg-clip-text text-transparent">{stat.value}</div>
                <div className="text-xs text-white/25 mt-1.5 uppercase tracking-widest font-medium">{stat.label}</div>
              </div>
            ))}
          </motion.div>
        </motion.div>
      </section>

      {/* ═══ FEATURES ═══ */}
      <section id="features" className="py-28 px-6 border-t border-white/[0.04]">
        <div className="mx-auto max-w-7xl">
          <motion.div initial="hidden" whileInView="visible" viewport={{ once: true }} variants={stagger} className="text-center mb-20">
            <motion.p variants={fadeUp} custom={0} className="text-xs font-bold text-[#00d4ff] tracking-[0.2em] uppercase mb-4">Everything You Need</motion.p>
            <motion.h2 variants={fadeUp} custom={1} className="text-4xl md:text-5xl font-black tracking-tight">
              One App. Complete Business.
            </motion.h2>
            <motion.p variants={fadeUp} custom={2} className="text-white/35 mt-5 max-w-xl mx-auto font-light">
              Stop juggling 10 tools. Instilify replaces your marketplace, CRM, invoicing, contracts, and analytics — all in one premium mobile app.
            </motion.p>
          </motion.div>

          <motion.div initial="hidden" whileInView="visible" viewport={{ once: true }} variants={stagger} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {FEATURES.map((feature, i) => (
              <motion.div key={i} variants={fadeUp} custom={i} className="group p-7 rounded-2xl bg-white/[0.02] border border-white/[0.04] hover:border-white/[0.08] hover:bg-white/[0.03] transition-all duration-500">
                <div className={`w-11 h-11 rounded-xl bg-gradient-to-br ${feature.color} flex items-center justify-center mb-5 group-hover:scale-110 transition-transform duration-300`}>
                  <feature.icon className="w-5 h-5 text-white" />
                </div>
                <h3 className="text-base font-bold mb-2">{feature.title}</h3>
                <p className="text-sm text-white/35 leading-relaxed">{feature.desc}</p>
              </motion.div>
            ))}
          </motion.div>
        </div>
      </section>

      {/* ═══ HOW IT WORKS ═══ */}
      <section id="how-it-works" className="py-28 px-6 border-t border-white/[0.04]">
        <div className="mx-auto max-w-4xl">
          <motion.div initial="hidden" whileInView="visible" viewport={{ once: true }} variants={stagger} className="text-center mb-20">
            <motion.p variants={fadeUp} custom={0} className="text-xs font-bold text-[#a855f7] tracking-[0.2em] uppercase mb-4">Simple & Powerful</motion.p>
            <motion.h2 variants={fadeUp} custom={1} className="text-4xl md:text-5xl font-black tracking-tight">How It Works</motion.h2>
          </motion.div>

          <motion.div initial="hidden" whileInView="visible" viewport={{ once: true }} variants={stagger} className="space-y-6">
            {[
              { step: "01", title: "Download & Sign Up", desc: "Get the app from App Store or Play Store. Create your account in 30 seconds — as a Creator, Brand, or Agency.", gradient: "from-[#00d4ff] to-[#0ea5e9]" },
              { step: "02", title: "Set Up Your Profile", desc: "Connect your social accounts. Our AI auto-generates your Media Kit with verified metrics and rate cards.", gradient: "from-[#a855f7] to-[#7c3aed]" },
              { step: "03", title: "Discover & Match", desc: "Brands discover creators through AI matching. Creators receive personalized campaign invites.", gradient: "from-[#f59e0b] to-[#d97706]" },
              { step: "04", title: "Campaign & Contract", desc: "Create campaigns, set milestones, and generate smart contracts. Terms are agreed before any work begins.", gradient: "from-[#10b981] to-[#059669]" },
              { step: "05", title: "Create & Deliver", desc: "Upload content through the Content Library. Track milestones and get real-time feedback.", gradient: "from-[#f43f5e] to-[#e11d48]" },
              { step: "06", title: "Get Paid Securely", desc: "Payment released from escrow after approval. Instant payouts to UPI, bank, or PayPal. GST invoices auto-generated.", gradient: "from-[#3b82f6] to-[#2563eb]" },
            ].map((item, i) => (
              <motion.div key={i} variants={fadeUp} custom={i} className="flex gap-5 items-start p-6 rounded-2xl bg-white/[0.015] border border-white/[0.04] hover:border-white/[0.08] transition-all group">
                <div className={`flex-shrink-0 w-12 h-12 rounded-xl bg-gradient-to-br ${item.gradient} flex items-center justify-center group-hover:scale-110 transition-transform`}>
                  <span className="text-sm font-black text-white">{item.step}</span>
                </div>
                <div>
                  <h3 className="text-lg font-bold mb-1">{item.title}</h3>
                  <p className="text-sm text-white/35 leading-relaxed">{item.desc}</p>
                </div>
              </motion.div>
            ))}
          </motion.div>
        </div>
      </section>

      {/* ═══ PRICING ═══ */}
      <section id="pricing" className="py-28 px-6 border-t border-white/[0.04]">
        <div className="mx-auto max-w-6xl">
          <motion.div initial="hidden" whileInView="visible" viewport={{ once: true }} variants={stagger} className="text-center mb-20">
            <motion.p variants={fadeUp} custom={0} className="text-xs font-bold text-[#f59e0b] tracking-[0.2em] uppercase mb-4">Pricing</motion.p>
            <motion.h2 variants={fadeUp} custom={1} className="text-4xl md:text-5xl font-black tracking-tight">Simple, Transparent Pricing</motion.h2>
            <motion.p variants={fadeUp} custom={2} className="text-white/35 mt-5 font-light">Start free. Upgrade when you need more.</motion.p>
          </motion.div>

          <motion.div initial="hidden" whileInView="visible" viewport={{ once: true }} variants={stagger} className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {PLANS.map((plan, i) => (
              <motion.div key={i} variants={fadeUp} custom={i} className={`relative p-8 rounded-2xl border ${plan.popular ? "border-[#a855f7]/30 bg-gradient-to-b from-[#a855f7]/[0.06] to-transparent" : "border-white/[0.04] bg-white/[0.015]"}`}>
                {plan.popular && (
                  <div className="absolute -top-3 left-1/2 -translate-x-1/2 px-4 py-1 rounded-full bg-gradient-to-r from-[#00d4ff] to-[#a855f7] text-[10px] font-bold uppercase tracking-wider">
                    Most Popular
                  </div>
                )}
                <h3 className="text-lg font-bold">{plan.name}</h3>
                <p className="text-xs text-white/30 mt-1">{plan.desc}</p>
                <div className="mt-6 mb-6">
                  <span className="text-4xl font-black">{plan.price}</span>
                  <span className="text-white/25 text-sm ml-1">{plan.period}</span>
                </div>
                <ul className="space-y-3 mb-8">
                  {plan.features.map((feature, j) => (
                    <li key={j} className="flex items-center gap-2.5 text-sm text-white/50">
                      <CheckCircle2 className="w-4 h-4 text-[#00d4ff] flex-shrink-0" />
                      {feature}
                    </li>
                  ))}
                </ul>
                <a href="#download" className={`block text-center py-3 rounded-xl font-semibold text-sm transition-all ${plan.popular ? "bg-gradient-to-r from-[#00d4ff] to-[#a855f7] text-white hover:shadow-lg hover:shadow-[#a855f7]/20" : "border border-white/[0.06] text-white/60 hover:text-white hover:bg-white/[0.03]"}`}>
                  {plan.cta}
                </a>
              </motion.div>
            ))}
          </motion.div>
        </div>
      </section>

      {/* ═══ TESTIMONIALS ═══ */}
      <section id="testimonials" className="py-28 px-6 border-t border-white/[0.04]">
        <div className="mx-auto max-w-6xl">
          <motion.div initial="hidden" whileInView="visible" viewport={{ once: true }} variants={stagger} className="text-center mb-20">
            <motion.p variants={fadeUp} custom={0} className="text-xs font-bold text-[#00d4ff] tracking-[0.2em] uppercase mb-4">Testimonials</motion.p>
            <motion.h2 variants={fadeUp} custom={1} className="text-4xl md:text-5xl font-black tracking-tight">Loved by Creators & Brands</motion.h2>
          </motion.div>

          <motion.div initial="hidden" whileInView="visible" viewport={{ once: true }} variants={stagger} className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {TESTIMONIALS.map((t, i) => (
              <motion.div key={i} variants={fadeUp} custom={i} className="p-7 rounded-2xl bg-white/[0.02] border border-white/[0.04]">
                <div className="flex gap-0.5 mb-5">
                  {Array.from({ length: t.rating }).map((_, j) => (
                    <Star key={j} className="w-4 h-4 fill-[#f59e0b] text-[#f59e0b]" />
                  ))}
                </div>
                <p className="text-white/50 text-sm leading-relaxed mb-6">&ldquo;{t.text}&rdquo;</p>
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#00d4ff]/15 to-[#a855f7]/15 border border-white/[0.06] flex items-center justify-center text-sm font-bold text-[#00d4ff]">
                    {t.avatar}
                  </div>
                  <div>
                    <div className="text-sm font-semibold">{t.name}</div>
                    <div className="text-xs text-white/25">{t.role}</div>
                  </div>
                </div>
              </motion.div>
            ))}
          </motion.div>
        </div>
      </section>

      {/* ═══ FAQ ═══ */}
      <section id="faq" className="py-28 px-6 border-t border-white/[0.04]">
        <div className="mx-auto max-w-3xl">
          <motion.div initial="hidden" whileInView="visible" viewport={{ once: true }} variants={stagger} className="text-center mb-20">
            <motion.p variants={fadeUp} custom={0} className="text-xs font-bold text-[#a855f7] tracking-[0.2em] uppercase mb-4">FAQ</motion.p>
            <motion.h2 variants={fadeUp} custom={1} className="text-4xl md:text-5xl font-black tracking-tight">Common Questions</motion.h2>
          </motion.div>

          <motion.div initial="hidden" whileInView="visible" viewport={{ once: true }} variants={stagger} className="space-y-2">
            {FAQS.map((faq, i) => (
              <motion.div key={i} variants={fadeUp} custom={i} className="rounded-xl border border-white/[0.04] bg-white/[0.015] overflow-hidden">
                <button onClick={() => setOpenFaq(openFaq === i ? null : i)} className="w-full flex items-center justify-between p-5 text-left hover:bg-white/[0.02] transition-colors">
                  <span className="font-semibold text-sm pr-4">{faq.q}</span>
                  <ChevronDown className={`w-4 h-4 text-white/25 flex-shrink-0 transition-transform duration-300 ${openFaq === i ? "rotate-180" : ""}`} />
                </button>
                {openFaq === i && (
                  <div className="px-5 pb-5 -mt-1">
                    <p className="text-sm text-white/35 leading-relaxed">{faq.a}</p>
                  </div>
                )}
              </motion.div>
            ))}
          </motion.div>
        </div>
      </section>

      {/* ═══ DOWNLOAD CTA ═══ */}
      <section id="download" className="py-28 px-6 border-t border-white/[0.04]">
        <div className="mx-auto max-w-4xl">
          <motion.div initial="hidden" whileInView="visible" viewport={{ once: true }} variants={stagger} className="relative rounded-3xl overflow-hidden">
            <div className="absolute inset-0 bg-gradient-to-br from-[#00d4ff]/[0.08] via-[#a855f7]/[0.06] to-[#f59e0b]/[0.04]" />
            <div className="absolute inset-0 bg-black/50 backdrop-blur-3xl" />
            <div className="absolute top-0 right-0 w-72 h-72 bg-[#a855f7]/10 rounded-full blur-[100px]" />
            <div className="absolute bottom-0 left-0 w-72 h-72 bg-[#00d4ff]/10 rounded-full blur-[100px]" />
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-40 h-40 bg-[#f59e0b]/10 rounded-full blur-[80px]" />

            <div className="relative p-14 md:p-20 text-center">
              <motion.div variants={fadeUp} custom={0} className="flex justify-center mb-6">
                <InstilifyLogo size={48} />
              </motion.div>
              <motion.h2 variants={fadeUp} custom={1} className="text-4xl md:text-5xl font-black tracking-tight mb-4">
                {PUBLISHED ? "Download" : "Coming soon to"} <InstilifyWordmark className="text-4xl md:text-5xl" />
              </motion.h2>
              <motion.p variants={fadeUp} custom={2} className="text-white/35 max-w-lg mx-auto mb-10 font-light">
                {PUBLISHED
                  ? "Free to start — no credit card required."
                  : "Instilify is launching on iOS and Android. Tell us where to send your invite and you will be among the first in."}
              </motion.p>

              <motion.div variants={fadeUp} custom={3} className="flex flex-col sm:flex-row items-center justify-center gap-4">
                <a
                  href={PUBLISHED ? store.ios : undefined}
                  {...(PUBLISHED ? { target: "_blank", rel: "noreferrer" } : { "aria-disabled": true })}
                  className={`flex items-center gap-3 px-7 py-4 rounded-2xl bg-white/[0.06] border border-white/[0.06] transition-all group ${PUBLISHED ? "hover:bg-white/[0.1]" : "opacity-60 cursor-default"}`}>
                  <Apple className="w-8 h-8 text-white" />
                  <div className="text-left">
                    <div className="text-[9px] text-white/35 uppercase tracking-[0.15em] leading-none">
                      {PUBLISHED ? "Download on the" : "Coming soon to the"}
                    </div>
                    <div className="text-lg font-bold leading-tight">App Store</div>
                  </div>
                </a>
                <a
                  href={PUBLISHED ? store.android : undefined}
                  {...(PUBLISHED ? { target: "_blank", rel: "noreferrer" } : { "aria-disabled": true })}
                  className={`flex items-center gap-3 px-7 py-4 rounded-2xl bg-white/[0.06] border border-white/[0.06] transition-all group ${PUBLISHED ? "hover:bg-white/[0.1]" : "opacity-60 cursor-default"}`}>
                  <svg className="w-8 h-8" viewBox="0 0 24 24" fill="none"><path d="M3.5 20.5V3.5C3.5 2.91 3.82 2.39 4.31 2.12L13.19 11L4.31 19.88C3.82 19.61 3.5 19.09 3.5 18.5V20.5Z" fill="#4CAF50"/><path d="M16.19 8L5.5 1.5L14.69 10.69L16.19 8Z" fill="#F44336"/><path d="M20.5 11C21.03 11.27 21.03 12.73 20.5 13L17.5 14.5L15.5 12.5L17.5 10.5L20.5 11Z" fill="#FFC107"/><path d="M5.5 22.5L16.19 16L14.69 13.31L5.5 22.5Z" fill="#2196F3"/></svg>
                  <div className="text-left">
                    <div className="text-[9px] text-white/35 uppercase tracking-[0.15em] leading-none">{PUBLISHED ? "Get it on" : "Coming soon to"}</div>
                    <div className="text-lg font-bold leading-tight">Google Play</div>
                  </div>
                </a>
              </motion.div>

              {!PUBLISHED && (
                <motion.div variants={fadeUp} custom={4} className="mt-8">
                  <a
                    href={earlyAccessMail}
                    className="inline-flex items-center gap-2 px-7 py-3.5 rounded-2xl bg-gradient-to-r from-[#00d4ff] to-[#a855f7] text-sm font-bold text-white hover:shadow-lg hover:shadow-[#00d4ff]/20 transition-all">
                    <Smartphone className="w-4 h-4" />
                    Email me at launch
                  </a>
                  <p className="mt-3 text-xs text-white/25">
                    Opens your mail app — no form, no tracking.
                  </p>
                </motion.div>
              )}
            </div>
          </motion.div>
        </div>
      </section>

      {/* ═══ FOOTER ═══ */}
      <footer className="py-16 px-6 border-t border-white/[0.04]">
        <div className="mx-auto max-w-7xl">
          <div className="grid grid-cols-2 md:grid-cols-5 gap-8 mb-12">
            <div className="col-span-2">
              <div className="flex items-center gap-2.5 mb-4">
                <InstilifyLogo size={28} />
                <InstilifyWordmark className="text-base" />
              </div>
              <p className="text-sm text-white/25 max-w-xs leading-relaxed">
                The AI-Powered Creator Commerce Operating System. Manage your entire creator business from one app.
              </p>
            </div>
            <div>
              <h4 className="text-xs font-bold uppercase tracking-widest text-white/40 mb-4">Product</h4>
              <ul className="space-y-2.5 text-sm text-white/25">
                <li><a href="#features" className="hover:text-white transition-colors">Features</a></li>
                <li><a href="#pricing" className="hover:text-white transition-colors">Pricing</a></li>
                <li><a href="#download" className="hover:text-white transition-colors">Download</a></li>
                <li><span className="text-white/15">Changelog<span className="ml-1.5 text-[10px] uppercase tracking-wider">soon</span></span></li>
              </ul>
            </div>
            <div>
              <h4 className="text-xs font-bold uppercase tracking-widest text-white/40 mb-4">Company</h4>
              <ul className="space-y-2.5 text-sm text-white/25">
                <li><span className="text-white/15">About<span className="ml-1.5 text-[10px] uppercase tracking-wider">soon</span></span></li>
                <li><span className="text-white/15">Careers<span className="ml-1.5 text-[10px] uppercase tracking-wider">soon</span></span></li>
                <li><span className="text-white/15">Blog<span className="ml-1.5 text-[10px] uppercase tracking-wider">soon</span></span></li>
                <li><a href={contact.sales} className="hover:text-white transition-colors">Contact</a></li>
              </ul>
            </div>
            <div>
              <h4 className="text-xs font-bold uppercase tracking-widest text-white/40 mb-4">Legal</h4>
              <ul className="space-y-2.5 text-sm text-white/25">
                <li><span className="text-white/15">Privacy Policy<span className="ml-1.5 text-[10px] uppercase tracking-wider">soon</span></span></li>
                <li><span className="text-white/15">Terms of Service<span className="ml-1.5 text-[10px] uppercase tracking-wider">soon</span></span></li>
                <li><span className="text-white/15">Refund Policy<span className="ml-1.5 text-[10px] uppercase tracking-wider">soon</span></span></li>
                <li><span className="text-white/15">DPDPA<span className="ml-1.5 text-[10px] uppercase tracking-wider">soon</span></span></li>
              </ul>
            </div>
          </div>

          <div className="flex flex-col md:flex-row items-center justify-between pt-8 border-t border-white/[0.04]">
            <p className="text-xs text-white/20">© 2026 Instilify Technologies Pvt. Ltd. All rights reserved.</p>
            <div className="flex items-center gap-5 mt-4 md:mt-0">
              {/* Twitter */}
              <a href={social.x} target="_blank" rel="noreferrer" className="text-white/15 hover:text-white transition-colors">
                <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>
              </a>
              {/* Instagram */}
              <a href={social.instagram} target="_blank" rel="noreferrer" className="text-white/15 hover:text-white transition-colors">
                <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24"><path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zM12 0C8.741 0 8.333.014 7.053.072 2.695.272.273 2.69.073 7.052.014 8.333 0 8.741 0 12c0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98C8.333 23.986 8.741 24 12 24c3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98C15.668.014 15.259 0 12 0zm0 5.838a6.162 6.162 0 100 12.324 6.162 6.162 0 000-12.324zM12 16a4 4 0 110-8 4 4 0 010 8zm6.406-11.845a1.44 1.44 0 100 2.881 1.44 1.44 0 000-2.881z"/></svg>
              </a>
              {/* LinkedIn */}
              <a href={social.linkedin} target="_blank" rel="noreferrer" className="text-white/15 hover:text-white transition-colors">
                <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24"><path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 01-2.063-2.065 2.064 2.064 0 112.063 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z"/></svg>
              </a>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
