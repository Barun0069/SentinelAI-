import { useCallback, useEffect, useState } from "react";
import { Activity, CheckCircle2, RefreshCw, Server, AlertTriangle } from "lucide-react";
import { checkBackendHealth, getSystemInfo } from "../services/api";

export default function SetupConnectivityPage() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [healthResult, setHealthResult] = useState(null);
  const [systemInfo, setSystemInfo] = useState(null);

  const runConnectivityTest = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [health, info] = await Promise.all([
        checkBackendHealth(),
        getSystemInfo(),
      ]);
      setHealthResult(health);
      setSystemInfo(info);
    } catch (err) {
      const message =
        err?.response?.data?.detail ||
        err?.message ||
        "Unable to reach FastAPI backend.";
      setError(message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    runConnectivityTest();
  }, [runConnectivityTest]);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 px-6 py-4 flex items-center justify-between gap-8">
        <span className="text-lg font-semibold tracking-tight whitespace-nowrap shrink-0">
          SentinelAI
        </span>
        <nav className="hidden md:flex items-center gap-6 text-sm text-slate-400">
          <span className="text-slate-100 font-medium whitespace-nowrap">
            Phase 1 Connectivity
          </span>
          <span className="whitespace-nowrap">Architecture</span>
          <span className="whitespace-nowrap">Modules</span>
        </nav>
        <button
          onClick={runConnectivityTest}
          disabled={loading}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-60 text-white whitespace-nowrap shrink-0 transition-colors"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          <span>{loading ? "Checking..." : "Test Connection"}</span>
        </button>
      </header>

      <main className="max-w-5xl mx-auto px-6 py-10 space-y-8">
        <section className="space-y-2">
          <p className="text-sm text-cyan-400 font-medium">
            Phase 1 · Project Initialization &amp; Environment Verification
          </p>
          <h1 className="text-3xl font-semibold tracking-tight">
            Frontend–Backend Connectivity Console
          </h1>
          <p className="text-sm text-slate-400 max-w-2xl">
            Verifies live HTTP communication, CORS headers, and JSON serialization
            between the React + Vite interface and the FastAPI server before
            connecting PostgreSQL and ML pipelines in Phases 2–7.
          </p>
        </section>

        {error && (
          <div className="rounded-lg border border-red-500/40 bg-red-950/30 p-5 flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
            <div className="space-y-1 text-sm">
              <p className="font-medium text-red-200">Backend Connection Failed</p>
              <p className="text-red-300/90">{error}</p>
              <p className="text-xs text-red-300/75 font-mono">
                Confirm FastAPI is running on http://127.0.0.1:8000 and CORS_ORIGINS includes http://127.0.0.1:5173
              </p>
            </div>
          </div>
        )}

        <section className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-5 space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Backend Status</span>
              <Server className="w-4 h-4 text-cyan-400" />
            </div>
            <div className="flex items-center gap-2 text-xl font-semibold">
              {healthResult ? (
                <>
                  <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                  <span>{healthResult.data.status}</span>
                </>
              ) : (
                <span className="text-slate-500">{loading ? "Connecting..." : "Offline"}</span>
              )}
            </div>
            <p className="text-xs text-slate-400 font-mono truncate">
              {healthResult?.baseUrl || "http://127.0.0.1:8000"}
            </p>
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-5 space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Round-Trip Latency</span>
              <Activity className="w-4 h-4 text-blue-400" />
            </div>
            <p className="text-xl font-semibold font-mono tabular-nums">
              {healthResult ? `${healthResult.latencyMs} ms` : "—"}
            </p>
            <p className="text-xs text-slate-400">
              HTTP {healthResult?.status || "—"} · /api/v1/health
            </p>
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-5 space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Active Build Phase</span>
            </div>
            <p className="text-xl font-semibold">
              {systemInfo?.phase || "Phase 1"}
            </p>
            <p className="text-xs text-slate-400">
              PostgreSQL: {healthResult?.data?.database_configured ? "Connected" : "Pending Phase 2"}
            </p>
          </div>
        </section>

        {systemInfo && (
          <section className="rounded-lg border border-slate-800 bg-slate-900/40 overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
              <h2 className="text-sm font-semibold">Initialized System Modules</h2>
              <span className="text-xs text-slate-400 font-mono">
                API Prefix: {systemInfo.api_prefix}
              </span>
            </div>
            <div className="divide-y divide-slate-800/80">
              {systemInfo.modules.map((mod) => (
                <div
                  key={mod.module}
                  className="px-5 py-3 flex items-center justify-between text-sm"
                >
                  <span className="text-slate-200">{mod.module}</span>
                  <div className="flex items-center gap-4 text-xs font-mono">
                    <span className="text-slate-400">Phase {mod.phase}</span>
                    <span
                      className={
                        mod.status === "active" ? "text-emerald-400" : "text-slate-500"
                      }
                    >
                      {mod.status}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
