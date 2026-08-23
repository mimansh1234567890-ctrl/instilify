"use client";

import { useEffect, useState } from 'react';
import { adminApi } from '@/lib/api';
import { Users, AlertTriangle, TrendingUp } from 'lucide-react';

export default function AdminOverview() {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    adminApi.getOverview()
      .then(setData)
      .catch(err => setError(err.message));
  }, []);

  if (error) {
    return (
      <div className="p-4 bg-red-500/10 border border-red-500/20 text-red-400 rounded-xl flex items-start gap-3">
        <AlertTriangle className="w-5 h-5 mt-0.5 shrink-0" />
        <div>
          <h3 className="font-semibold text-red-300">Failed to load overview</h3>
          <p className="text-sm mt-1">{error}</p>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 animate-pulse">
        {[1,2,3].map(i => (
          <div key={i} className="h-32 bg-neutral-900 rounded-xl border border-neutral-800" />
        ))}
      </div>
    );
  }

  // The backend overview structure is expected to return something like:
  // { users: { active: 100, banned: 2 }, escrows: { totalValue: 50000, stuck: 1 }, recentActivity: [...] }
  // We'll map whatever is available gracefully.
  const stats = [
    { label: 'Total Escrow Value', value: data.escrows?.totalValue ? `$${data.escrows.totalValue.toLocaleString()}` : '---', icon: TrendingUp, color: 'text-emerald-500', bg: 'bg-emerald-500/10' },
    { label: 'Stuck Escrows', value: data.escrows?.stuck ?? '0', icon: AlertTriangle, color: 'text-amber-500', bg: 'bg-amber-500/10' },
    { label: 'Active Users', value: data.users?.active ?? '---', icon: Users, color: 'text-blue-500', bg: 'bg-blue-500/10' }
  ];

  return (
    <div className="space-y-8">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {stats.map((s, i) => (
          <div key={i} className="bg-neutral-900 border border-neutral-800 rounded-2xl p-6 shadow-sm">
            <div className="flex items-center gap-4 mb-4">
              <div className={`p-3 rounded-xl ${s.bg} ${s.color}`}>
                <s.icon className="w-6 h-6" />
              </div>
              <div className="text-neutral-400 font-medium">{s.label}</div>
            </div>
            <div className="text-3xl font-bold text-neutral-100">{s.value}</div>
          </div>
        ))}
      </div>

      <div className="bg-neutral-900 border border-neutral-800 rounded-2xl overflow-hidden shadow-sm">
        <div className="px-6 py-5 border-b border-neutral-800 flex justify-between items-center">
          <h2 className="text-lg font-semibold">Raw Diagnostic Snapshot</h2>
        </div>
        <div className="p-6 bg-neutral-950 font-mono text-sm text-neutral-400 overflow-x-auto">
          <pre>{JSON.stringify(data, null, 2)}</pre>
        </div>
      </div>
    </div>
  );
}
