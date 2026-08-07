"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/stores/auth";
import {
  LayoutDashboard,
  Search,
  Megaphone,
  MessageSquare,
  Users,
  FileText,
  Wallet,
  BarChart3,
  Calendar,
  Settings,
  ChevronLeft,
  Bell,
  Sparkles,
  LogOut,
  Command,
  ChevronsUpDown,
  Bot,
} from "lucide-react";
import { useState } from "react";

const creatorNav = [
  { label: "Home", href: "/", icon: LayoutDashboard },
  { label: "Discover", href: "/discover", icon: Search },
  { label: "Campaigns", href: "/campaigns", icon: Megaphone },
  { label: "Messages", href: "/messages", icon: MessageSquare, badge: true },
  { label: "CRM", href: "/crm", icon: Users },
  { label: "Contracts", href: "/contracts", icon: FileText },
  { label: "Finance", href: "/finance", icon: Wallet },
  { label: "Analytics", href: "/analytics", icon: BarChart3 },
  { label: "Calendar", href: "/calendar", icon: Calendar },
];

const bottomNav = [
  { label: "Settings", href: "/settings", icon: Settings },
];

export function Sidebar() {
  const pathname = usePathname();
  const { user, logout } = useAuthStore();
  const [collapsed, setCollapsed] = useState(false);

  return (
    <motion.aside
      initial={false}
      animate={{ width: collapsed ? 72 : 260 }}
      transition={{ type: "spring", stiffness: 300, damping: 30 }}
      className="glass-sidebar fixed left-0 top-0 z-40 flex h-screen flex-col"
    >
      {/* ── Logo ── */}
      <div className="flex h-16 items-center gap-3 px-5">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg gradient-brand">
          <Sparkles className="h-4 w-4 text-white" />
        </div>
        <AnimatePresence>
          {!collapsed && (
            <motion.span
              initial={{ opacity: 0, x: -10 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -10 }}
              className="text-lg font-bold gradient-brand-text"
            >
              Instilify
            </motion.span>
          )}
        </AnimatePresence>
      </div>

      {/* ── Command Palette Trigger ── */}
      <div className="px-3 mb-2">
        <button
          className={cn(
            "flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm",
            "text-[var(--text-tertiary)] hover:text-[var(--text-secondary)]",
            "border border-[var(--border-default)] hover:border-[var(--border-default)]",
            "transition-all duration-200 hover:bg-white/5"
          )}
        >
          <Search className="h-4 w-4 shrink-0" />
          {!collapsed && (
            <>
              <span className="flex-1 text-left">Search...</span>
              <kbd className="flex items-center gap-0.5 rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-mono">
                <Command className="h-3 w-3" />K
              </kbd>
            </>
          )}
        </button>
      </div>

      {/* ── Navigation ── */}
      <nav className="flex-1 overflow-y-auto px-3 py-2">
        <div className="space-y-1">
          {creatorNav.map((item) => {
            const isActive =
              pathname === item.href ||
              (item.href !== "/" && pathname.startsWith(item.href));
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "group relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-all duration-200",
                  isActive
                    ? "bg-white/10 text-white"
                    : "text-[var(--text-tertiary)] hover:bg-white/5 hover:text-[var(--text-secondary)]"
                )}
              >
                {isActive && (
                  <motion.div
                    layoutId="sidebar-active"
                    className="absolute left-0 top-1/2 -translate-y-1/2 h-5 w-[3px] rounded-r-full gradient-brand"
                    transition={{ type: "spring", stiffness: 380, damping: 30 }}
                  />
                )}
                <item.icon
                  className={cn(
                    "h-[18px] w-[18px] shrink-0 transition-colors",
                    isActive ? "text-[var(--accent-primary)]" : ""
                  )}
                />
                <AnimatePresence>
                  {!collapsed && (
                    <motion.span
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                    >
                      {item.label}
                    </motion.span>
                  )}
                </AnimatePresence>
                {item.badge && !collapsed && (
                  <span className="ml-auto flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--accent-secondary)] px-1.5 text-[10px] font-bold text-white">
                    3
                  </span>
                )}
              </Link>
            );
          })}
        </div>

        {/* ── AI Assistant ── */}
        <div className="mt-6 px-1">
          {!collapsed && (
            <p className="mb-2 px-2 text-[10px] font-semibold uppercase tracking-widest text-[var(--text-tertiary)]">
              AI
            </p>
          )}
          <button
            className={cn(
              "flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium",
              "text-[var(--text-tertiary)] hover:bg-white/5 hover:text-[var(--text-secondary)]",
              "transition-all duration-200 border border-dashed border-[var(--border-default)]"
            )}
          >
            <Bot className="h-[18px] w-[18px] shrink-0 text-violet-400" />
            {!collapsed && <span>AI Assistant</span>}
          </button>
        </div>

        {/* ── Bottom Nav ── */}
        <div className="mt-6 space-y-1">
          {!collapsed && (
            <p className="mb-2 px-2 text-[10px] font-semibold uppercase tracking-widest text-[var(--text-tertiary)]">
              System
            </p>
          )}
          {bottomNav.map((item) => {
            const isActive = pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-all duration-200",
                  isActive
                    ? "bg-white/10 text-white"
                    : "text-[var(--text-tertiary)] hover:bg-white/5 hover:text-[var(--text-secondary)]"
                )}
              >
                <item.icon className="h-[18px] w-[18px] shrink-0" />
                {!collapsed && <span>{item.label}</span>}
              </Link>
            );
          })}
        </div>
      </nav>

      {/* ── Collapse Toggle ── */}
      <div className="border-t border-white/5 px-3 py-2">
        <button
          onClick={() => setCollapsed(!collapsed)}
          className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-[var(--text-tertiary)] hover:bg-white/5 hover:text-[var(--text-secondary)] transition-all"
        >
          <ChevronLeft
            className={cn(
              "h-4 w-4 shrink-0 transition-transform duration-300",
              collapsed && "rotate-180"
            )}
          />
          {!collapsed && <span>Collapse</span>}
        </button>
      </div>

      {/* ── User Profile ── */}
      <div className="border-t border-white/5 p-3">
        <div className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-white/5 transition-all cursor-pointer">
          <div className="relative h-8 w-8 shrink-0">
            {user?.avatarUrl ? (
              <img
                src={user.avatarUrl}
                alt={user.name}
                className="h-8 w-8 rounded-full object-cover ring-2 ring-white/10"
              />
            ) : (
              <div className="flex h-8 w-8 items-center justify-center rounded-full gradient-brand text-xs font-bold text-white">
                {user?.name?.[0]?.toUpperCase() || "U"}
              </div>
            )}
            <div className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-[var(--bg-sidebar)] bg-emerald-400" />
          </div>
          {!collapsed && (
            <div className="flex-1 min-w-0">
              <p className="truncate text-sm font-medium text-white">
                {user?.name || "Guest"}
              </p>
              <p className="truncate text-[11px] text-[var(--text-tertiary)]">
                {user?.role || "Creator"}
              </p>
            </div>
          )}
          {!collapsed && (
            <ChevronsUpDown className="h-4 w-4 shrink-0 text-[var(--text-tertiary)]" />
          )}
        </div>
      </div>
    </motion.aside>
  );
}
