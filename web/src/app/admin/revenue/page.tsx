"use client";

import { useEffect, useState } from 'react';
import { adminApi } from '@/lib/api';
import { AlertTriangle, DollarSign, Download } from 'lucide-react';

export default function AdminRevenue() {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    adminApi.getRevenue()
      .then(setData)
      .catch(err => setError(err.message));
  }, []);

  if (error) {
    return (
      <div className="p-4 bg-red-500/10 border border-red-500/20 text-red-400 rounded-xl flex items-start gap-3">
        <AlertTriangle className="w-5 h-5 mt-0.5 shrink-0" />
        <div>
          <h3 className="font-semibold text-red-300">Failed to load revenue data</h3>
          <p className="text-sm mt-1">{error}</p>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="animate-pulse space-y-6">
        <div className="h-40 bg-neutral-900 rounded-xl border border-neutral-800" />
        <div className="h-64 bg-neutral-900 rounded-xl border border-neutral-800" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-bold text-neutral-100">Revenue Breakdown</h2>
        <button className="flex items-center gap-2 px-4 py-2 bg-neutral-800 hover:bg-neutral-700 text-neutral-200 rounded-lg transition-colors text-sm font-medium">
          <Download className="w-4 h-4" />
          Export CSV
        </button>
      </div>

      {/* Primary KPI */}
      <div className="bg-gradient-to-br from-blue-500/20 to-blue-600/5 border border-blue-500/20 rounded-2xl p-8">
        <div className="flex items-center gap-4 mb-2">
          <div className="p-2 bg-blue-500/20 text-blue-400 rounded-lg">
            <DollarSign className="w-5 h-5" />
          </div>
          <span className="text-blue-200 font-medium">Total Platform Fees Collected</span>
        </div>
        <div className="text-5xl font-bold text-blue-50 tracking-tight">
          {data.total ? `$${data.total.toLocaleString()}` : '0.00'}
        </div>
        <div className="mt-4 text-blue-300/80 text-sm">
          Across {data.transactionCount || 0} lifetime transactions
        </div>
      </div>

      {/* Advanced Data Dump */}
      <div className="bg-neutral-900 border border-neutral-800 rounded-2xl overflow-hidden shadow-sm">
        <div className="px-6 py-5 border-b border-neutral-800">
          <h2 className="text-lg font-semibold">Ledger & Revenue Dump</h2>
        </div>
        <div className="p-6 bg-neutral-950 font-mono text-sm text-neutral-400 overflow-x-auto">
          <pre>{JSON.stringify(data, null, 2)}</pre>
        </div>
      </div>
    </div>
  );
}
