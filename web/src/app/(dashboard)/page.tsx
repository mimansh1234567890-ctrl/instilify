"use client";

import { motion } from "framer-motion";
import {
  TrendingUp,
  DollarSign,
  Users,
  Megaphone,
  ArrowUpRight,
  ArrowDownRight,
  Sparkles,
  Zap,
  Eye,
  BarChart3,
} from "lucide-react";
import { cn, formatCurrency, formatNumber } from "@/lib/utils";

// ── Animation variants ──
const container = {
  hidden: { opacity: 0 },
  show: {
    opacity: 1,
    transition: { staggerChildren: 0.06 },
  },
};

const item = {
  hidden: { opacity: 0, y: 20 },
  show: { opacity: 1, y: 0, transition: { type: "spring" as const, stiffness: 300, damping: 25 } },
};

// ── Stat Card ──
function StatCard({
  title,
  value,
  change,
  changeType,
  icon: Icon,
  gradient,
}: {
  title: string;
  value: string;
  change: string;
  changeType: "up" | "down";
  icon: any;
  gradient: string;
}) {
  return (
    <motion.div variants={item} className="glass-card p-6 hover:border-white/10 transition-all group">
      <div className="flex items-start justify-between">
        <div>
          <p className="text-sm text-[var(--text-tertiary)]">{title}</p>
          <p className="mt-2 text-3xl font-bold text-[var(--text-primary)]">{value}</p>
          <div className="mt-2 flex items-center gap-1">
            {changeType === "up" ? (
              <ArrowUpRight className="h-4 w-4 text-emerald-400" />
            ) : (
              <ArrowDownRight className="h-4 w-4 text-red-400" />
            )}
            <span
              className={cn(
                "text-sm font-medium",
                changeType === "up" ? "text-emerald-400" : "text-red-400"
              )}
            >
              {change}
            </span>
            <span className="text-xs text-[var(--text-tertiary)]">vs last month</span>
          </div>
        </div>
        <div className={cn("flex h-12 w-12 items-center justify-center rounded-xl", gradient)}>
          <Icon className="h-6 w-6 text-white" />
        </div>
      </div>
    </motion.div>
  );
}

// ── Campaign Row ──
function CampaignRow({
  title,
  brand,
  budget,
  status,
  creators,
}: {
  title: string;
  brand: string;
  budget: number;
  status: string;
  creators: number;
}) {
  const statusColors: Record<string, string> = {
    ACTIVE: "bg-emerald-500/20 text-emerald-400",
    DRAFT: "bg-yellow-500/20 text-yellow-400",
    COMPLETED: "bg-blue-500/20 text-blue-400",
    REVIEW: "bg-violet-500/20 text-violet-400",
  };

  return (
    <motion.div
      variants={item}
      className="flex items-center justify-between rounded-xl p-4 hover:bg-white/5 transition-all cursor-pointer group"
    >
      <div className="flex items-center gap-4">
        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-violet-500/10">
          <Megaphone className="h-5 w-5 text-violet-400" />
        </div>
        <div>
          <p className="text-sm font-medium text-[var(--text-primary)] group-hover:text-[var(--accent-primary)] transition-colors">
            {title}
          </p>
          <p className="text-xs text-[var(--text-tertiary)]">{brand}</p>
        </div>
      </div>
      <div className="flex items-center gap-6">
        <div className="text-right hidden sm:block">
          <p className="text-sm font-medium text-[var(--text-primary)]">
            {formatCurrency(budget)}
          </p>
          <p className="text-xs text-[var(--text-tertiary)]">{creators} creators</p>
        </div>
        <span
          className={cn(
            "rounded-full px-3 py-1 text-xs font-medium",
            statusColors[status] || "bg-gray-500/20 text-gray-400"
          )}
        >
          {status}
        </span>
      </div>
    </motion.div>
  );
}

// ── Quick Action ──
function QuickAction({
  label,
  icon: Icon,
  gradient,
}: {
  label: string;
  icon: any;
  gradient: string;
}) {
  return (
    <motion.button
      variants={item}
      whileHover={{ scale: 1.03, y: -2 }}
      whileTap={{ scale: 0.97 }}
      className="glass-card flex flex-col items-center gap-3 p-5 hover:border-white/15 transition-all cursor-pointer"
    >
      <div className={cn("flex h-11 w-11 items-center justify-center rounded-xl", gradient)}>
        <Icon className="h-5 w-5 text-white" />
      </div>
      <span className="text-xs font-medium text-[var(--text-secondary)]">{label}</span>
    </motion.button>
  );
}

export default function DashboardPage() {
  // Mock data — will be replaced with API calls via TanStack Query
  const stats = [
    {
      title: "Total Revenue",
      value: formatCurrency(47250),
      change: "+12.5%",
      changeType: "up" as const,
      icon: DollarSign,
      gradient: "bg-gradient-to-br from-emerald-500 to-emerald-700",
    },
    {
      title: "Active Campaigns",
      value: "24",
      change: "+3",
      changeType: "up" as const,
      icon: Megaphone,
      gradient: "bg-gradient-to-br from-violet-500 to-violet-700",
    },
    {
      title: "Total Creators",
      value: formatNumber(1847),
      change: "+8.2%",
      changeType: "up" as const,
      icon: Users,
      gradient: "bg-gradient-to-br from-blue-500 to-blue-700",
    },
    {
      title: "Avg. Engagement",
      value: "4.7%",
      change: "-0.3%",
      changeType: "down" as const,
      icon: TrendingUp,
      gradient: "bg-gradient-to-br from-amber-500 to-amber-700",
    },
  ];

  const campaigns = [
    { title: "Summer Fashion Drop 2026", brand: "Nike India", budget: 15000, status: "ACTIVE", creators: 8 },
    { title: "Tech Review Series", brand: "Samsung", budget: 25000, status: "ACTIVE", creators: 12 },
    { title: "Wellness Campaign Q3", brand: "Nykaa", budget: 8000, status: "REVIEW", creators: 5 },
    { title: "Gaming Launch Event", brand: "Riot Games", budget: 50000, status: "DRAFT", creators: 0 },
    { title: "Beauty Unboxing Series", brand: "L'Oréal", budget: 12000, status: "COMPLETED", creators: 15 },
  ];

  return (
    <motion.div variants={container} initial="hidden" animate="show" className="space-y-8">
      {/* ── Welcome ── */}
      <motion.div variants={item} className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-[var(--text-primary)]">
            Good evening, <span className="gradient-brand-text">Mimansh</span> 👋
          </h1>
          <p className="mt-1 text-sm text-[var(--text-tertiary)]">
            Here&apos;s what&apos;s happening with your campaigns today.
          </p>
        </div>
        <div className="hidden lg:flex items-center gap-2 glass-card px-4 py-2.5">
          <Sparkles className="h-4 w-4 text-violet-400" />
          <span className="text-sm text-[var(--text-secondary)]">AI: 3 new creator matches found</span>
        </div>
      </motion.div>

      {/* ── Stats Grid ── */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map((stat) => (
          <StatCard key={stat.title} {...stat} />
        ))}
      </div>

      {/* ── Quick Actions ── */}
      <motion.div variants={item}>
        <h3 className="mb-4 text-sm font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
          Quick Actions
        </h3>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
          <QuickAction label="Create Campaign" icon={Megaphone} gradient="bg-gradient-to-br from-violet-500 to-violet-700" />
          <QuickAction label="Find Creators" icon={Users} gradient="bg-gradient-to-br from-emerald-500 to-emerald-700" />
          <QuickAction label="AI Match" icon={Sparkles} gradient="bg-gradient-to-br from-amber-500 to-amber-700" />
          <QuickAction label="View Analytics" icon={BarChart3} gradient="bg-gradient-to-br from-blue-500 to-blue-700" />
          <QuickAction label="Send Invoice" icon={DollarSign} gradient="bg-gradient-to-br from-pink-500 to-pink-700" />
          <QuickAction label="Automations" icon={Zap} gradient="bg-gradient-to-br from-cyan-500 to-cyan-700" />
        </div>
      </motion.div>

      {/* ── Main Content Grid ── */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* ── Recent Campaigns ── */}
        <motion.div variants={item} className="glass-card p-6 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-base font-semibold text-[var(--text-primary)]">Recent Campaigns</h3>
            <button className="text-sm text-[var(--accent-primary)] hover:underline">View all</button>
          </div>
          <div className="space-y-1">
            {campaigns.map((campaign) => (
              <CampaignRow key={campaign.title} {...campaign} />
            ))}
          </div>
        </motion.div>

        {/* ── Activity Feed ── */}
        <motion.div variants={item} className="glass-card p-6">
          <h3 className="mb-4 text-base font-semibold text-[var(--text-primary)]">Activity</h3>
          <div className="space-y-4">
            {[
              { text: "New application from @priya_creates", time: "2m ago", color: "bg-violet-500" },
              { text: "Milestone approved — Nike Campaign", time: "15m ago", color: "bg-emerald-500" },
              { text: "₹25,000 escrow released", time: "1h ago", color: "bg-blue-500" },
              { text: "Contract signed by @rahul.photo", time: "2h ago", color: "bg-amber-500" },
              { text: "New review received (⭐ 4.8)", time: "3h ago", color: "bg-pink-500" },
              { text: "Campaign \"Tech Review\" went live", time: "5h ago", color: "bg-cyan-500" },
            ].map((activity, i) => (
              <div key={i} className="flex items-start gap-3 group cursor-pointer">
                <div className={cn("mt-1.5 h-2 w-2 rounded-full shrink-0", activity.color)} />
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-[var(--text-secondary)] group-hover:text-[var(--text-primary)] transition-colors">
                    {activity.text}
                  </p>
                  <p className="text-xs text-[var(--text-tertiary)]">{activity.time}</p>
                </div>
              </div>
            ))}
          </div>
        </motion.div>
      </div>

      {/* ── Revenue Chart Placeholder ── */}
      <motion.div variants={item} className="glass-card p-6">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-base font-semibold text-[var(--text-primary)]">Revenue Overview</h3>
          <div className="flex gap-2">
            {["7D", "1M", "3M", "1Y"].map((period) => (
              <button
                key={period}
                className={cn(
                  "rounded-lg px-3 py-1 text-xs font-medium transition-all",
                  period === "1M"
                    ? "bg-white/10 text-white"
                    : "text-[var(--text-tertiary)] hover:text-[var(--text-secondary)]"
                )}
              >
                {period}
              </button>
            ))}
          </div>
        </div>
        {/* Chart area */}
        <div className="flex h-64 items-center justify-center rounded-xl border border-dashed border-[var(--border-default)]">
          <div className="text-center">
            <BarChart3 className="mx-auto h-8 w-8 text-[var(--text-tertiary)]" />
            <p className="mt-2 text-sm text-[var(--text-tertiary)]">Revenue chart will render here</p>
            <p className="text-xs text-[var(--text-tertiary)]">Powered by Recharts</p>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}
