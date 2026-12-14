import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  Bot,
  Box,
  Cpu,
  Database,
  FileSpreadsheet,
  FileText,
  FolderCode,
  Gauge,
  LayoutDashboard,
  Lightbulb,
  LogOut,
  MessageSquare,
  RefreshCw,
  Settings,
  Shield,
  Timer,
  User,
  Users,
  Wrench,
} from 'lucide-react';
import { AuthPages } from './pages/AuthPages';
import { IntelligencePages } from './pages/IntelligencePages';
import { MonitoringPages } from './pages/MonitoringPages';
import { OperationsPages } from './pages/OperationsPages';
import { apiRequest, setSessionToken } from './services/api';
import {
  AgentLogRecord,
  AnomalyRecord,
  DatasetMeta,
  ExplanationRecord,
  Machine,
  MaintenanceTask,
  ModelVersion,
  PageId,
  PredictionRecord,
  ReportRecord,
  SensorReading,
  UserProfile,
} from './types/sentinel';

const NAV_GROUPS: {
  group: string;
  items: { id: PageId; label: string; icon: typeof LayoutDashboard; adminOnly?: boolean }[];
}[] = [
  {
    group: 'Operations',
    items: [
      { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { id: 'machines', label: 'Machine Registry', icon: Cpu },
      { id: 'sensors', label: 'Sensor Monitoring', icon: Activity },
      { id: 'digital-twin', label: '2D Digital Twin', icon: Box },
    ],
  },
  {
    group: 'Intelligence & ML',
    items: [
      { id: 'datasets', label: 'Dataset Management', icon: Database },
      { id: 'dataset-explorer', label: 'Dataset Explorer', icon: FileSpreadsheet },
      { id: 'models', label: 'Model Management', icon: Gauge },
      { id: 'predictions', label: 'Failure Prediction', icon: AlertOctagon },
      { id: 'anomalies', label: 'Anomaly Detection', icon: Shield },
      { id: 'explainability', label: 'Explainable AI', icon: Lightbulb },
      { id: 'rul', label: 'Remaining Useful Life', icon: Timer },
    ],
  },
  {
    group: 'Agents & Maintenance',
    items: [
      { id: 'agents', label: 'Agent Monitoring', icon: Bot },
      { id: 'maintenance', label: 'Maintenance Tasks', icon: Wrench },
      { id: 'assistant', label: 'AI Assistant', icon: MessageSquare },
      { id: 'reports', label: 'Reports & Export', icon: FileText },
    ],
  },
  {
    group: 'Administration',
    items: [
      { id: 'users', label: 'User Management', icon: Users, adminOnly: true },
      { id: 'profile', label: 'User Profile', icon: User },
      { id: 'settings', label: 'System Settings', icon: Settings },
      { id: 'codebase', label: 'Project Files', icon: FolderCode },
    ],
  },
];

export default function App() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [activePage, setActivePage] = useState<PageId>('dashboard');
  const [selectedMachineId, setSelectedMachineId] = useState<number>(1);
  const [syncing, setSyncing] = useState(false);
  const [liveStreaming, setLiveStreaming] = useState(false);

  const [machines, setMachines] = useState<Machine[]>([]);
  const [readings, setReadings] = useState<SensorReading[]>([]);
  const [datasets, setDatasets] = useState<DatasetMeta[]>([]);
  const [models, setModels] = useState<ModelVersion[]>([]);
  const [predictions, setPredictions] = useState<PredictionRecord[]>([]);
  const [anomalies, setAnomalies] = useState<AnomalyRecord[]>([]);
  const [explanations, setExplanations] = useState<ExplanationRecord[]>([]);
  const [tasks, setTasks] = useState<MaintenanceTask[]>([]);
  const [agentLogs, setAgentLogs] = useState<AgentLogRecord[]>([]);
  const [reports, setReports] = useState<ReportRecord[]>([]);

  const refreshAll = useCallback(async () => {
    setSyncing(true);
    try {
      const [m, r, d, md, p, a, e, t, al, rp] = await Promise.all([
        apiRequest<Machine[]>('/api/machines'),
        apiRequest<SensorReading[]>('/api/sensors/readings'),
        apiRequest<DatasetMeta[]>('/api/datasets'),
        apiRequest<ModelVersion[]>('/api/models'),
        apiRequest<PredictionRecord[]>('/api/predictions'),
        apiRequest<AnomalyRecord[]>('/api/anomalies'),
        apiRequest<ExplanationRecord[]>('/api/explainability'),
        apiRequest<MaintenanceTask[]>('/api/maintenance/tasks'),
        apiRequest<AgentLogRecord[]>('/api/agents/logs'),
        apiRequest<ReportRecord[]>('/api/reports'),
      ]);
      setMachines(m);
      setReadings(r);
      setDatasets(d);
      setModels(md);
      setPredictions(p);
      setAnomalies(a);
      setExplanations(e);
      setTasks(t);
      setAgentLogs(al);
      setReports(rp);
    } finally {
      setSyncing(false);
    }
  }, []);

  useEffect(() => {
    if (user) {
      refreshAll();
    }
  }, [user, refreshAll]);

  useEffect(() => {
    if (!user || !liveStreaming) return;
    const timer = setInterval(() => {
      apiRequest<SensorReading>('/api/sensors/simulate-tick', {
        method: 'POST',
        body: JSON.stringify({ machineId: selectedMachineId }),
      })
        .then((newReading) => {
          setReadings((prev) => [...prev.slice(-119), newReading]);
        })
        .catch(() => setLiveStreaming(false));
    }, 2000);
    return () => clearInterval(timer);
  }, [user, liveStreaming, selectedMachineId]);

  if (!user) {
    return <AuthPages onAuthenticated={(profile) => setUser(profile)} />;
  }

  const handleLogout = () => {
    setLiveStreaming(false);
    setSessionToken(null);
    setUser(null);
  };

  const activeNavLabel =
    NAV_GROUPS.flatMap((g) => g.items).find((i) => i.id === activePage)?.label ||
    (activePage === 'machine-details' ? 'Machine Details' : 'Dashboard');

  return (
    <div className="min-h-screen bg-[#0B1120] text-slate-100 flex">
      {/* Sidebar Navigation (260px) */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col border-r border-slate-800/90 bg-[#0F172A] shrink-0">
        <div className="h-16 px-5 flex items-center border-b border-slate-800/90">
          <span className="text-lg font-semibold tracking-tight text-slate-100 whitespace-nowrap">
            SentinelAI
          </span>
        </div>

        <nav className="flex-1 overflow-y-auto p-3 space-y-5" aria-label="Primary Navigation">
          {NAV_GROUPS.map((group) => (
            <div key={group.group} className="space-y-1">
              <p className="px-3 text-[11px] font-medium text-slate-500">{group.group}</p>
              {group.items
                .filter((item) => !item.adminOnly || user.role === 'ADMIN')
                .map((item) => {
                  const Icon = item.icon;
                  const active =
                    activePage === item.id ||
                    (item.id === 'machines' && activePage === 'machine-details');
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setActivePage(item.id)}
                      className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-cyan-500/10 text-cyan-300'
                          : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/50'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
            </div>
          ))}
        </nav>

        <div className="p-4 border-t border-slate-800/90 flex items-center justify-between gap-2 text-xs">
          <div className="min-w-0">
            <p className="font-medium text-slate-200 truncate">{user.fullName}</p>
            <p className="font-mono text-[11px] text-slate-400 truncate">{user.role}</p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            title="Sign out"
            className="p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 shrink-0"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 px-6 border-b border-slate-800/90 bg-[#0B1120] flex items-center justify-between gap-8 shrink-0">
          <div className="flex items-center gap-2 text-sm min-w-0">
            <span className="text-slate-400 whitespace-nowrap">SentinelAI</span>
            <span className="text-slate-600" aria-hidden="true">/</span>
            <span className="text-slate-100 font-medium truncate">{activeNavLabel}</span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={refreshAll}
              disabled={syncing}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-60 text-white whitespace-nowrap shrink-0 transition-colors"
            >
              <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
              <span>{syncing ? 'Syncing...' : 'Sync Telemetry'}</span>
            </button>
          </div>
        </header>

        {/* Mobile Nav Strip */}
        <div className="lg:hidden px-4 py-2.5 border-b border-slate-800 bg-[#0F172A] flex items-center gap-2 overflow-x-auto">
          {NAV_GROUPS.flatMap((g) => g.items).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActivePage(item.id)}
              className={`px-3 py-1.5 rounded text-xs font-medium whitespace-nowrap shrink-0 ${
                activePage === item.id ? 'bg-cyan-500/15 text-cyan-300' : 'text-slate-400'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <main className="flex-1 px-6 py-8 max-w-7xl w-full mx-auto">
          {(activePage === 'dashboard' ||
            activePage === 'machines' ||
            activePage === 'machine-details' ||
            activePage === 'sensors') && (
            <MonitoringPages
              page={activePage}
              user={user}
              machines={machines}
              readings={readings}
              predictions={predictions}
              anomalies={anomalies}
              tasks={tasks}
              agentLogs={agentLogs}
              selectedMachineId={selectedMachineId}
              onSelectMachine={(id, target) => {
                setSelectedMachineId(id);
                if (target) setActivePage(target);
              }}
              onRefreshAll={refreshAll}
              liveStreaming={liveStreaming}
              onToggleStream={() => setLiveStreaming((v) => !v)}
            />
          )}

          {(activePage === 'datasets' ||
            activePage === 'dataset-explorer' ||
            activePage === 'models' ||
            activePage === 'predictions' ||
            activePage === 'anomalies' ||
            activePage === 'explainability' ||
            activePage === 'rul') && (
            <IntelligencePages
              page={activePage}
              user={user}
              machines={machines}
              datasets={datasets}
              models={models}
              predictions={predictions}
              anomalies={anomalies}
              explanations={explanations}
              onRefreshAll={refreshAll}
              onNavigate={setActivePage}
            />
          )}

          {(activePage === 'digital-twin' ||
            activePage === 'maintenance' ||
            activePage === 'assistant' ||
            activePage === 'agents' ||
            activePage === 'reports' ||
            activePage === 'users' ||
            activePage === 'profile' ||
            activePage === 'settings' ||
            activePage === 'codebase') && (
            <OperationsPages
              page={activePage}
              user={user}
              machines={machines}
              tasks={tasks}
              agentLogs={agentLogs}
              reports={reports}
              onRefreshAll={refreshAll}
            />
          )}
        </main>
      </div>
    </div>
  );
}
