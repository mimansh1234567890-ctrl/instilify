"use client";

import { useEffect, useState } from 'react';
import { adminApi } from '@/lib/api';
import { AlertTriangle, ShieldCheck, RefreshCw } from 'lucide-react';

export default function AdminIntegrity() {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const runCheck = async () => {
    setLoading(true);
    setError('');
    try {
      const result = await adminApi.getIntegrity();
      setData(result);
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    runCheck();
  }, []);

  if (error) {
    return (
      <div className="space-y-6">
        <div className="flex justify-between items-center">
          <h2 className="text-2xl font-bold text-neutral-100">Database Integrity</h2>
          <button onClick={runCheck} className="px-4 py-2 bg-neutral-800 rounded-lg text-sm font-medium flex items-center gap-2">
            <RefreshCw className="w-4 h-4" /> Retry Check
          </button>
        </div>
        <div className="p-4 bg-red-500/10 border border-red-500/20 text-red-400 rounded-xl flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 mt-0.5 shrink-0" />
          <div>
            <h3 className="font-semibold text-red-300">Failed to run reconciliation check</h3>
            <p className="text-sm mt-1">{error}</p>
          </div>
        </div>
      </div>
    );
  }

  if (!data && loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-24 bg-neutral-900 rounded-xl border border-neutral-800" />
        <div className="h-64 bg-neutral-900 rounded-xl border border-neutral-800" />
      </div>
    );
  }

  const isHealthy = data?.driftCount === 0 && data?.negativeAccounts === 0;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-bold text-neutral-100">Database Integrity Check</h2>
        <button 
          onClick={runCheck}
          disabled={loading}
          className="flex items-center gap-2 px-4 py-2 bg-neutral-800 hover:bg-neutral-700 text-neutral-200 rounded-lg transition-colors text-sm font-medium disabled:opacity-50"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          Run Sweep
        </button>
      </div>

      <div className={`border rounded-2xl p-6 ${isHealthy ? 'bg-emerald-500/10 border-emerald-500/20' : 'bg-red-500/10 border-red-500/20'}`}>
        <div className="flex items-center gap-4">
          <div className={`p-3 rounded-full ${isHealthy ? 'bg-emerald-500/20 text-emerald-400' : 'bg-red-500/20 text-red-400'}`}>
            {isHealthy ? <ShieldCheck className="w-8 h-8" /> : <AlertTriangle className="w-8 h-8" />}
          </div>
          <div>
            <h3 className={`text-xl font-bold ${isHealthy ? 'text-emerald-300' : 'text-red-300'}`}>
              {isHealthy ? 'System Health Normal' : 'Anomalies Detected'}
            </h3>
            <p className={isHealthy ? 'text-emerald-400/80' : 'text-red-400/80'}>
              {isHealthy 
                ? 'No cache drifts, negative accounts, or orphaned terminal escrows found across the platform.'
                : 'The reconciliation engine has identified ledger discrepancies.'}
            </p>
          </div>
        </div>
      </div>

      {/* Advanced Data Dump */}
      <div className="bg-neutral-900 border border-neutral-800 rounded-2xl overflow-hidden shadow-sm">
        <div className="px-6 py-5 border-b border-neutral-800">
          <h2 className="text-lg font-semibold">Integrity Sweep Results</h2>
        </div>
        <div className="p-6 bg-neutral-950 font-mono text-sm text-neutral-400 overflow-x-auto">
          <pre>{JSON.stringify(data, null, 2)}</pre>
        </div>
      </div>
    </div>
  );
}
