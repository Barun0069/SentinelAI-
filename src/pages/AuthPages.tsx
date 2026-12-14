import { FormEvent, useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { apiRequest, setSessionToken } from '../services/api';
import { Role, UserProfile } from '../types/sentinel';

interface AuthPagesProps {
  onAuthenticated: (user: UserProfile) => void;
}

export function AuthPages({ onAuthenticated }: AuthPagesProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [needsInitialAdmin, setNeedsInitialAdmin] = useState<boolean>(false);
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<Role>('ENGINEER');
  const [department, setDepartment] = useState('Reliability Engineering');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    apiRequest<{ needsInitialAdmin: boolean }>('/api/auth/bootstrap-status')
      .then((res) => {
        setNeedsInitialAdmin(res.needsInitialAdmin);
        if (res.needsInitialAdmin) {
          setMode('register');
        }
      })
      .catch(() => undefined);
  }, []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const payload =
        mode === 'login'
          ? { email, password }
          : {
              email,
              fullName,
              password,
              role: needsInitialAdmin ? 'ADMIN' : role,
              department,
            };
      const res = await apiRequest<{ access_token: string; user: UserProfile }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setSessionToken(res.access_token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B1120] text-slate-100 flex items-center justify-center px-6 py-12">
      <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 border border-slate-800 rounded-xl bg-[#0F172A] overflow-hidden">
        <div className="lg:col-span-5 p-8 border-b lg:border-b-0 lg:border-r border-slate-800 flex flex-col justify-between bg-[#0B1120]/60">
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-cyan-400">
              <ShieldCheck className="w-5 h-5" />
              <span className="text-sm font-medium">Role-Based Access Control</span>
            </div>
            <h1 className="text-3xl font-semibold tracking-tight text-slate-100">
              SentinelAI Control Room
            </h1>
            <p className="text-sm text-slate-400 leading-relaxed">
              Autonomous Predictive Infrastructure Failure Intelligence Platform with supervised ML,
              Isolation Forest anomaly scoring, SHAP explainability, NASA C-MAPSS RUL analysis, and
              a 6-agent orchestration pipeline.
            </p>
          </div>

          <div className="pt-8 space-y-2 text-xs text-slate-400 border-t border-slate-800/80">
            <p className="font-medium text-slate-300">Supported Roles</p>
            <p>Admin · Engineer · Maintenance Technician</p>
            <p className="text-slate-500">
              Sessions are verified server-side and held strictly in browser memory.
            </p>
          </div>
        </div>

        <div className="lg:col-span-7 p-8 space-y-6">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="text-xl font-semibold text-slate-100">
                {needsInitialAdmin && mode === 'register'
                  ? 'Initialize Primary Admin Account'
                  : mode === 'login'
                    ? 'Sign In to Workspace'
                    : 'Create User Account'}
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                {needsInitialAdmin
                  ? 'First-time setup: claim the initial Administrator account to unlock the workspace.'
                  : 'Authenticate to access telemetry, ML models, and maintenance workflows.'}
              </p>
            </div>

            {!needsInitialAdmin && (
              <div className="flex items-center gap-1 p-1 bg-[#0B1120] border border-slate-800 rounded-lg shrink-0">
                <button
                  type="button"
                  onClick={() => setMode('login')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    mode === 'login' ? 'bg-slate-800 text-slate-100' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => setMode('register')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    mode === 'register' ? 'bg-slate-800 text-slate-100' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Register
                </button>
              </div>
            )}
          </div>

          {error && (
            <div role="alert" className="rounded-lg border border-red-500/40 bg-red-950/30 px-4 py-3 text-sm text-red-200">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-300" htmlFor="fullName">
                  Full Name
                </label>
                <input
                  id="fullName"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Aarav Sharma"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-[#0B1120] border border-slate-800 text-sm text-slate-100 focus:outline-none focus:border-cyan-500"
                />
              </div>
            )}

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-300" htmlFor="email">
                Work Email
              </label>
              <input
                id="email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="engineer@plant.local"
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#0B1120] border border-slate-800 text-sm text-slate-100 focus:outline-none focus:border-cyan-500"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-300" htmlFor="password">
                Password (min 8 characters)
              </label>
              <input
                id="password"
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter secure password"
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#0B1120] border border-slate-800 text-sm text-slate-100 focus:outline-none focus:border-cyan-500"
              />
            </div>

            {mode === 'register' && !needsInitialAdmin && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-300" htmlFor="role">
                    Role
                  </label>
                  <select
                    id="role"
                    value={role}
                    onChange={(e) => setRole(e.target.value as Role)}
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#0B1120] border border-slate-800 text-sm text-slate-100 focus:outline-none focus:border-cyan-500"
                  >
                    <option value="ENGINEER">Engineer</option>
                    <option value="MAINTENANCE_TECHNICIAN">Maintenance Technician</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-300" htmlFor="department">
                    Department
                  </label>
                  <input
                    id="department"
                    type="text"
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#0B1120] border border-slate-800 text-sm text-slate-100 focus:outline-none focus:border-cyan-500"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-60 text-sm font-medium text-white transition-colors"
            >
              {submitting
                ? 'Authenticating...'
                : needsInitialAdmin && mode === 'register'
                  ? 'Claim Admin Account & Enter'
                  : mode === 'login'
                    ? 'Sign In'
                    : 'Register Account'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
