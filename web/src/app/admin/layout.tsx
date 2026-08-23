"use client";

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Shield, LayoutDashboard, DollarSign, Activity, LogOut } from 'lucide-react';
import { adminApi } from '@/lib/api';

const NAV_ITEMS = [
  { name: 'Overview', href: '/admin', icon: LayoutDashboard },
  { name: 'Revenue', href: '/admin/revenue', icon: DollarSign },
  { name: 'Integrity & Books', href: '/admin/integrity', icon: Shield },
];

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [authorized, setAuthorized] = useState(false);

  useEffect(() => {
    if (pathname === '/admin/login') {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setAuthorized(true);
      return;
    }

    const token = localStorage.getItem('admin_token');
    if (!token) {
      router.replace('/admin/login');
    } else {
      setAuthorized(true);
    }
  }, [pathname, router]);

  if (!authorized) {
    return <div className="min-h-screen bg-neutral-950 flex items-center justify-center"><div className="animate-pulse w-8 h-8 rounded-full bg-blue-500" /></div>;
  }

  if (pathname === '/admin/login') {
    return <>{children}</>;
  }

  return (
    <div className="flex min-h-screen bg-neutral-950 text-neutral-100 font-sans">
      {/* Sidebar */}
      <div className="w-64 bg-neutral-900 border-r border-neutral-800 p-4 flex flex-col">
        <div className="flex items-center gap-2 mb-8 px-2">
          <Activity className="w-6 h-6 text-blue-500" />
          <span className="font-bold text-lg tracking-tight">Instilify Ops</span>
        </div>

        <nav className="flex-1 space-y-1">
          {NAV_ITEMS.map((item) => {
            const isActive = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-3 px-3 py-2 rounded-md transition-colors ${
                  isActive 
                    ? 'bg-blue-500/10 text-blue-500 font-medium' 
                    : 'text-neutral-400 hover:text-neutral-100 hover:bg-neutral-800'
                }`}
              >
                <item.icon className="w-5 h-5" />
                {item.name}
              </Link>
            );
          })}
        </nav>

        <button 
          onClick={() => adminApi.logout()}
          className="flex items-center gap-3 px-3 py-2 text-neutral-400 hover:text-red-400 hover:bg-red-500/10 rounded-md transition-colors mt-auto"
        >
          <LogOut className="w-5 h-5" />
          Sign Out
        </button>
      </div>

      {/* Main Content */}
      <main className="flex-1 flex flex-col overflow-hidden">
        <header className="h-16 border-b border-neutral-800 flex items-center px-8 shrink-0 bg-neutral-900/50 backdrop-blur">
          <h1 className="text-xl font-semibold capitalize">
            {NAV_ITEMS.find(n => n.href === pathname)?.name || 'Dashboard'}
          </h1>
        </header>
        <div className="flex-1 overflow-auto p-8">
          {children}
        </div>
      </main>
    </div>
  );
}
