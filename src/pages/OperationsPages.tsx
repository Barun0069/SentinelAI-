import { FormEvent, useCallback, useEffect, useState } from 'react';
import {
  Bot,
  Check,
  ClipboardCopy,
  Download,
  FileCode2,
  Pause,
  Play,
  RotateCcw,
  Send,
} from 'lucide-react';
import { DigitalTwinSvg } from '../components/DigitalTwinSvg';
import { apiRequest, downloadReportWithAuth } from '../services/api';
import {
  AgentLogRecord,
  ChatMessage,
  Machine,
  MachineStatus,
  MaintenanceTask,
  ReportRecord,
  TaskStatus,
  UserProfile,
} from '../types/sentinel';

interface OperationsProps {
  page:
    | 'digital-twin'
    | 'maintenance'
    | 'assistant'
    | 'agents'
    | 'reports'
    | 'users'
    | 'profile'
    | 'settings'
    | 'codebase';
  user: UserProfile;
  machines: Machine[];
  tasks: MaintenanceTask[];
  agentLogs: AgentLogRecord[];
  reports: ReportRecord[];
  onRefreshAll: () => Promise<void>;
}

interface TwinSimResponse {
  failureProbability: number;
  anomalyScore: number;
  healthStatus: MachineStatus;
  abnormalFeatures: string[];
  baselineDelta: {
    temperature: number;
    vibration: number;
    pressure: number;
    rpm: number;
  };
}

export function OperationsPages({
  page,
  user,
  machines,
  tasks,
  agentLogs,
  reports,
  onRefreshAll,
}: OperationsProps) {
  const canEngineer = user.role === 'ADMIN' || user.role === 'ENGINEER';

  // Digital Twin state
  const [twinMachineId, setTwinMachineId] = useState<number>(machines[0]?.id || 1);
  const [twinRunning, setTwinRunning] = useState(false);
  const [twinSpeed, setTwinSpeed] = useState(1);
  const [twinTemp, setTwinTemp] = useState(72);
  const [twinVib, setTwinVib] = useState(2.8);
  const [twinPres, setTwinPres] = useState(112);
  const [twinRpm, setTwinRpm] = useState(1520);
  const [twinResult, setTwinResult] = useState<TwinSimResponse>({
    failureProbability: 0.14,
    anomalyScore: 0.16,
    healthStatus: 'HEALTHY',
    abnormalFeatures: [],
    baselineDelta: { temperature: 4, vibration: 0.4, pressure: 4, rpm: 40 },
  });

  // Assistant state
  const [chatHistory, setChatHistory] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatBusy, setChatBusy] = useState(false);

  // Agents & Reports state
  const [agentBusy, setAgentBusy] = useState(false);
  const [agentNotice, setAgentNotice] = useState<string | null>(null);

  // Users & Settings state
  const [usersList, setUsersList] = useState<UserProfile[]>([]);
  const [settingsState, setSettingsState] = useState<{
    simulationIntervalMs: number;
    anomalyThreshold: number;
    failureAlertThreshold: number;
    groqModel: string;
    groqConfigured?: boolean;
    geminiConfigured?: boolean;
  } | null>(null);

  // Codebase inspector state
  const [codeFiles, setCodeFiles] = useState<{ path: string; category: string; sizeBytes: number }[]>([]);
  const [selectedCodePath, setSelectedCodePath] = useState('backend/app/main.py');
  const [selectedCodeContent, setSelectedCodeContent] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);

  const runTwinSimulation = useCallback(
    async (temp: number, vib: number, pres: number, rpm: number) => {
      try {
        const res = await apiRequest<TwinSimResponse>('/api/digital-twin/simulate', {
          method: 'POST',
          body: JSON.stringify({
            machineId: twinMachineId,
            temperature: temp,
            vibration: vib,
            pressure: pres,
            rpm,
            operatingHours: 3420,
          }),
        });
        setTwinResult(res);
      } catch {
        // Technicians can inspect visual twin state without write mutation
      }
    },
    [twinMachineId]
  );

  useEffect(() => {
    if (!twinRunning || page !== 'digital-twin') return;
    const interval = setInterval(() => {
      const nextTemp = Number(Math.min(110, Math.max(55, twinTemp + (Math.random() - 0.42) * 2.2)).toFixed(1));
      const nextVib = Number(Math.min(11, Math.max(1.2, twinVib + (Math.random() - 0.42) * 0.45)).toFixed(2));
      setTwinTemp(nextTemp);
      setTwinVib(nextVib);
      runTwinSimulation(nextTemp, nextVib, twinPres, twinRpm);
    }, Math.max(600, 2000 / twinSpeed));
    return () => clearInterval(interval);
  }, [twinRunning, twinSpeed, twinTemp, twinVib, twinPres, twinRpm, page, runTwinSimulation]);

  useEffect(() => {
    if (page === 'assistant') {
      apiRequest<ChatMessage[]>('/api/assistant/history').then(setChatHistory).catch(() => undefined);
    }
    if (page === 'users' && user.role === 'ADMIN') {
      apiRequest<UserProfile[]>('/api/users').then(setUsersList).catch(() => undefined);
    }
    if (page === 'settings') {
      apiRequest<NonNullable<typeof settingsState>>('/api/settings').then(setSettingsState).catch(() => undefined);
    }
    if (page === 'codebase') {
      apiRequest<{ files: typeof codeFiles }>('/api/v1/phase1/files')
        .then((res) => setCodeFiles(res.files))
        .catch(() => undefined);
      apiRequest<{ content: string }>(`/api/v1/phase1/file?path=${encodeURIComponent(selectedCodePath)}`)
        .then((res) => setSelectedCodeContent(res.content))
        .catch(() => undefined);
    }
  }, [page, user.role, selectedCodePath]);

  const handleTaskUpdate = async (taskId: number, status: TaskStatus, actionTaken?: string) => {
    await apiRequest(`/api/maintenance/tasks/${taskId}`, {
      method: 'PUT',
      body: JSON.stringify({ status, actionTaken }),
    });
    await onRefreshAll();
  };

  const handleSendChat = async (e: FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim()) return;
    setChatBusy(true);
    try {
      await apiRequest<ChatMessage>('/api/assistant/chat', {
        method: 'POST',
        body: JSON.stringify({ message: chatInput }),
      });
      setChatInput('');
      const updated = await apiRequest<ChatMessage[]>('/api/assistant/history');
      setChatHistory(updated);
    } finally {
      setChatBusy(false);
    }
  };

  const handleRunAgentPipeline = async () => {
    setAgentBusy(true);
    setAgentNotice(null);
    try {
      const res = await apiRequest<{ workflowRunId: string; workflowStatus: string }>('/api/agents/workflow/run', {
        method: 'POST',
        body: JSON.stringify({
          machineId: machines[0]?.id || 1,
          temperature: 91.5,
          vibration: 7.4,
          pressure: 148,
          rpm: 1320,
          operatingHours: 5100,
        }),
      });
      setAgentNotice(`Workflow ${res.workflowRunId} ${res.workflowStatus}: draft maintenance task & report created.`);
      await onRefreshAll();
    } finally {
      setAgentBusy(false);
    }
  };

  if (page === 'digital-twin') {
    const selected = machines.find((m) => m.id === twinMachineId) || machines[0];
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold">Interactive 2D Digital Twin</h1>
            <p className="text-sm text-slate-400">
              Adjust operating parameters to simulate overload scenarios. Isolated from actual physical records.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={twinMachineId}
              onChange={(e) => setTwinMachineId(Number(e.target.value))}
              className="px-3 py-2 rounded-lg bg-[#0F172A] border border-slate-800 text-sm"
            >
              {machines.map((m) => (
                <option key={m.id} value={m.id}>{m.machineCode} — {m.name}</option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setTwinRunning((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-sm font-medium text-white"
            >
              {twinRunning ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              <span>{twinRunning ? 'Pause' : 'Start Simulation'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setTwinRunning(false);
                setTwinTemp(68);
                setTwinVib(2.4);
                setTwinPres(108);
                setTwinRpm(1480);
                runTwinSimulation(68, 2.4, 108, 1480);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-700 hover:bg-slate-800 text-sm text-slate-200"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Reset</span>
            </button>
          </div>
        </div>

        <DigitalTwinSvg
          machineCode={selected?.machineCode || 'MCH-001'}
          machineName={selected?.name || 'Industrial Asset'}
          temperature={twinTemp}
          vibration={twinVib}
          pressure={twinPres}
          rpm={twinRpm}
          failureProbability={twinResult.failureProbability}
          anomalyScore={twinResult.anomalyScore}
          healthStatus={twinResult.healthStatus}
          running={twinRunning}
          speedMultiplier={twinSpeed}
        />

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 rounded-lg border border-slate-800 bg-[#0F172A] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">Operating Parameter Controls</h2>
              <label className="text-xs text-slate-400 flex items-center gap-2">
                <span>Speed</span>
                <select value={twinSpeed} onChange={(e) => setTwinSpeed(Number(e.target.value))} className="bg-[#0B1120] border border-slate-800 rounded px-2 py-1">
                  <option value={0.5}>0.5x</option>
                  <option value={1}>1x</option>
                  <option value={2}>2x</option>
                </select>
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <label className="space-y-1.5">
                <div className="flex justify-between"><span>Temperature</span><span className="font-mono">{twinTemp} °C</span></div>
                <input type="range" min={50} max={115} step={0.5} value={twinTemp} onChange={(e) => { const v = Number(e.target.value); setTwinTemp(v); runTwinSimulation(v, twinVib, twinPres, twinRpm); }} className="w-full accent-cyan-500" />
              </label>
              <label className="space-y-1.5">
                <div className="flex justify-between"><span>Vibration</span><span className="font-mono">{twinVib} mm/s</span></div>
                <input type="range" min={1} max={12} step={0.1} value={twinVib} onChange={(e) => { const v = Number(e.target.value); setTwinVib(v); runTwinSimulation(twinTemp, v, twinPres, twinRpm); }} className="w-full accent-cyan-500" />
              </label>
              <label className="space-y-1.5">
                <div className="flex justify-between"><span>Pressure</span><span className="font-mono">{twinPres} bar</span></div>
                <input type="range" min={65} max={175} step={1} value={twinPres} onChange={(e) => { const v = Number(e.target.value); setTwinPres(v); runTwinSimulation(twinTemp, twinVib, v, twinRpm); }} className="w-full accent-cyan-500" />
              </label>
              <label className="space-y-1.5">
                <div className="flex justify-between"><span>Rotor Speed</span><span className="font-mono">{twinRpm} RPM</span></div>
                <input type="range" min={600} max={2800} step={20} value={twinRpm} onChange={(e) => { const v = Number(e.target.value); setTwinRpm(v); runTwinSimulation(twinTemp, twinVib, twinPres, v); }} className="w-full accent-cyan-500" />
              </label>
            </div>
          </div>

          <div className="lg:col-span-5 rounded-lg border border-slate-800 bg-[#0F172A] p-5 space-y-3">
            <h2 className="text-sm font-semibold">Baseline vs. Simulated Delta</h2>
            <div className="divide-y divide-slate-800 text-xs font-mono">
              <div className="py-2 flex justify-between"><span>Temp Delta</span><span>{twinResult.baselineDelta.temperature >= 0 ? '+' : ''}{twinResult.baselineDelta.temperature} °C</span></div>
              <div className="py-2 flex justify-between"><span>Vibration Delta</span><span>{twinResult.baselineDelta.vibration >= 0 ? '+' : ''}{twinResult.baselineDelta.vibration} mm/s</span></div>
              <div className="py-2 flex justify-between"><span>Pressure Delta</span><span>{twinResult.baselineDelta.pressure >= 0 ? '+' : ''}{twinResult.baselineDelta.pressure} bar</span></div>
              <div className="py-2 flex justify-between"><span>RPM Delta</span><span>{twinResult.baselineDelta.rpm >= 0 ? '+' : ''}{twinResult.baselineDelta.rpm} RPM</span></div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (page === 'maintenance') {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold">Maintenance Task Management</h1>
          <p className="text-sm text-slate-400">
            Agent recommendations start as <span className="font-mono">PENDING</span> and require Engineer or Admin approval before technician execution.
          </p>
        </div>

        <div className="rounded-lg border border-slate-800 bg-[#0F172A] overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-800 text-xs text-slate-400">
                <th className="py-3 px-4">Task</th>
                <th className="py-3 px-4">Priority</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Source</th>
                <th className="py-3 px-4 text-right">Workflow Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {tasks.map((t) => (
                <tr key={t.id}>
                  <td className="py-3 px-4">
                    <p className="font-medium text-slate-100">{t.title}</p>
                    <p className="text-xs text-slate-400">{t.description}</p>
                  </td>
                  <td className="py-3 px-4 font-mono text-xs">{t.priority}</td>
                  <td className="py-3 px-4 font-mono text-xs text-cyan-300">{t.status}</td>
                  <td className="py-3 px-4 text-xs text-slate-400">{t.recommendedByAgent ? 'Agent Draft' : 'Manual'}</td>
                  <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                    {canEngineer && t.status === 'PENDING' && (
                      <button type="button" onClick={() => handleTaskUpdate(t.id, 'APPROVED')} className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-xs text-white">
                        Approve
                      </button>
                    )}
                    {t.status === 'APPROVED' && (
                      <button type="button" onClick={() => handleTaskUpdate(t.id, 'IN_PROGRESS')} className="px-2.5 py-1 rounded bg-cyan-600 hover:bg-cyan-500 text-xs text-white">
                        Start Work
                      </button>
                    )}
                    {(t.status === 'IN_PROGRESS' || t.status === 'APPROVED') && (
                      <button type="button" onClick={() => handleTaskUpdate(t.id, 'COMPLETED', 'Inspection & lubrication verified')} className="px-2.5 py-1 rounded border border-slate-700 hover:bg-slate-800 text-xs text-slate-200">
                        Mark Complete
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (page === 'assistant') {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold">SentinelAI Diagnostic Assistant</h1>
          <p className="text-sm text-slate-400">
            Grounded strictly on stored machine health, predictions, SHAP attributions, and maintenance tasks.
          </p>
        </div>

        <div className="rounded-lg border border-slate-800 bg-[#0F172A] flex flex-col h-[520px]">
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {chatHistory.length === 0 ? (
              <div className="text-sm text-slate-400 space-y-2">
                <p>Ask a diagnostic question grounded in your SentinelAI data, such as:</p>
                <p className="font-mono text-xs text-cyan-300">&quot;Which machines currently require inspection and what did SHAP identify?&quot;</p>
              </div>
            ) : (
              chatHistory.map((msg, i) => (
                <div key={i} className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}>
                  <div className={`max-w-2xl rounded-lg px-4 py-3 text-sm whitespace-pre-wrap ${msg.role === 'user' ? 'bg-cyan-600 text-white' : 'bg-[#0B1120] border border-slate-800 text-slate-200'}`}>
                    {msg.content}
                  </div>
                  <span className="text-[11px] font-mono text-slate-500 mt-1">{msg.modelUsed}</span>
                </div>
              ))
            )}
          </div>

          <form onSubmit={handleSendChat} className="p-4 border-t border-slate-800 flex items-center gap-3">
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder="Ask about machine health, SHAP drivers, anomalies, or tasks..."
              className="flex-1 px-3.5 py-2.5 rounded-lg bg-[#0B1120] border border-slate-800 text-sm focus:outline-none focus:border-cyan-500"
            />
            <button type="submit" disabled={chatBusy} className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-sm font-medium text-white">
              <Send className="w-4 h-4" />
              <span>{chatBusy ? 'Thinking...' : 'Ask'}</span>
            </button>
          </form>
        </div>
      </div>
    );
  }

  if (page === 'agents') {
    const pipelineAgents = [
      '1. Data Intelligence Agent',
      '2. Anomaly Detection Agent',
      '3. Failure Prediction Agent',
      '4. Explainability Agent',
      '5. Maintenance Intelligence Agent',
      '6. Report Generation Agent',
    ];
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold">Six-Agent LangGraph Orchestration</h1>
            <p className="text-sm text-slate-400">Sequential deterministic ML + SHAP pipeline with conditional validation and audit logging.</p>
          </div>
          {canEngineer && (
            <button type="button" disabled={agentBusy} onClick={handleRunAgentPipeline} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-sm font-medium text-white">
              <Bot className="w-4 h-4" />
              <span>{agentBusy ? 'Running 6-Agent Graph...' : 'Execute Multi-Agent Pipeline'}</span>
            </button>
          )}
        </div>

        {agentNotice && <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/30 p-3 text-sm text-emerald-200">{agentNotice}</div>}

        <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
          {pipelineAgents.map((name) => (
            <div key={name} className="rounded-lg border border-slate-800 bg-[#0F172A] p-3 text-xs font-medium text-slate-200">
              {name}
            </div>
          ))}
        </div>

        <div className="rounded-lg border border-slate-800 bg-[#0F172A] overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs font-mono">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="py-3 px-4">Run ID</th>
                <th className="py-3 px-4">Step</th>
                <th className="py-3 px-4">Agent</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Duration</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {agentLogs.slice(0, 18).map((log) => (
                <tr key={log.id}>
                  <td className="py-2.5 px-4 text-cyan-300">{log.workflowRunId}</td>
                  <td className="py-2.5 px-4 tabular-nums">{log.stepOrder}</td>
                  <td className="py-2.5 px-4 font-sans text-slate-200">{log.agentName}</td>
                  <td className="py-2.5 px-4 text-emerald-400">{log.status}</td>
                  <td className="py-2.5 px-4 text-right tabular-nums">{log.durationMs} ms</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (page === 'reports') {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold">Technical Reports &amp; Analytics</h1>
            <p className="text-sm text-slate-400">Generate and download structured equipment health summaries.</p>
          </div>
          {canEngineer && (
            <button
              type="button"
              onClick={async () => {
                await apiRequest('/api/reports/generate', {
                  method: 'POST',
                  body: JSON.stringify({ machineId: machines[0]?.id || 1 }),
                });
                await onRefreshAll();
              }}
              className="px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-sm font-medium text-white"
            >
              Generate Health Report
            </button>
          )}
        </div>

        <div className="rounded-lg border border-slate-800 bg-[#0F172A] divide-y divide-slate-800">
          {reports.length === 0 ? (
            <p className="p-5 text-sm text-slate-400">No reports generated yet. Click Generate Health Report or run the 6-Agent pipeline.</p>
          ) : (
            reports.map((rep) => (
              <div key={rep.id} className="p-4 flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-medium">{rep.title}</p>
                  <p className="text-xs font-mono text-slate-400">{rep.filename}</p>
                </div>
                <button
                  type="button"
                  onClick={() => downloadReportWithAuth(rep.id, rep.filename)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 hover:bg-slate-800 text-xs text-cyan-300"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download</span>
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    );
  }

  if (page === 'users') {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-semibold">User &amp; Role Management</h1>
        {user.role !== 'ADMIN' ? (
          <p className="text-sm text-amber-300">Administrator privileges are required to manage system users.</p>
        ) : (
          <div className="rounded-lg border border-slate-800 bg-[#0F172A] overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-800 text-xs text-slate-400">
                  <th className="py-3 px-4">Name</th>
                  <th className="py-3 px-4">Email</th>
                  <th className="py-3 px-4">Department</th>
                  <th className="py-3 px-4">Role</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {usersList.map((u) => (
                  <tr key={u.id}>
                    <td className="py-3 px-4 font-medium">{u.fullName}</td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-300">{u.email}</td>
                    <td className="py-3 px-4 text-slate-400">{u.department}</td>
                    <td className="py-3 px-4">
                      <select
                        value={u.role}
                        onChange={async (e) => {
                          await apiRequest(`/api/users/${u.id}/role`, {
                            method: 'PUT',
                            body: JSON.stringify({ role: e.target.value }),
                          });
                          const refreshed = await apiRequest<UserProfile[]>('/api/users');
                          setUsersList(refreshed);
                        }}
                        className="px-2.5 py-1 rounded bg-[#0B1120] border border-slate-800 text-xs font-mono"
                      >
                        <option value="ADMIN">ADMIN</option>
                        <option value="ENGINEER">ENGINEER</option>
                        <option value="MAINTENANCE_TECHNICIAN">MAINTENANCE_TECHNICIAN</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }

  if (page === 'profile') {
    return (
      <div className="space-y-6 max-w-2xl">
        <h1 className="text-2xl font-semibold">User Profile</h1>
        <div className="rounded-lg border border-slate-800 bg-[#0F172A] p-6 space-y-3 text-sm">
          <div className="flex justify-between py-2 border-b border-slate-800"><span className="text-slate-400">Full Name</span><span className="font-medium">{user.fullName}</span></div>
          <div className="flex justify-between py-2 border-b border-slate-800"><span className="text-slate-400">Email</span><span className="font-mono">{user.email}</span></div>
          <div className="flex justify-between py-2 border-b border-slate-800"><span className="text-slate-400">Role</span><span className="font-mono text-cyan-300">{user.role}</span></div>
          <div className="flex justify-between py-2"><span className="text-slate-400">Department</span><span>{user.department}</span></div>
        </div>
      </div>
    );
  }

  if (page === 'settings') {
    return (
      <div className="space-y-6 max-w-2xl">
        <h1 className="text-2xl font-semibold">System Settings</h1>
        {settingsState && (
          <div className="rounded-lg border border-slate-800 bg-[#0F172A] p-6 space-y-4 text-sm">
            <div className="flex justify-between py-2 border-b border-slate-800">
              <span className="text-slate-400">Groq Cloud API Status</span>
              <span className="font-mono">{settingsState.groqConfigured ? 'Configured (Server-side)' : 'Fallback Mode'}</span>
            </div>
            <div className="flex justify-between py-2 border-b border-slate-800">
              <span className="text-slate-400">Active LLM Model</span>
              <span className="font-mono text-cyan-300">{settingsState.groqModel}</span>
            </div>
            <div className="flex justify-between py-2 border-b border-slate-800">
              <span className="text-slate-400">Anomaly Alert Threshold</span>
              <span className="font-mono tabular-nums">{settingsState.anomalyThreshold}</span>
            </div>
            <div className="flex justify-between py-2">
              <span className="text-slate-400">Failure Alert Threshold</span>
              <span className="font-mono tabular-nums">{settingsState.failureAlertThreshold}</span>
            </div>
          </div>
        )}
      </div>
    );
  }

  // Codebase Explorer for sentinelai/
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">SentinelAI Python/React Project Explorer</h1>
        <p className="text-sm text-slate-400">Browse all generated FastAPI, SQLAlchemy, ML/DL, LangGraph, and documentation files in <span className="font-mono">sentinelai/</span>.</p>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 rounded-lg border border-slate-800 bg-[#0F172A] max-h-[540px] overflow-y-auto divide-y divide-slate-800/70">
          {codeFiles.map((f) => (
            <button
              key={f.path}
              type="button"
              onClick={() => setSelectedCodePath(f.path)}
              className={`w-full px-4 py-2.5 text-left flex items-center justify-between text-xs ${selectedCodePath === f.path ? 'bg-cyan-500/10 text-cyan-300' : 'text-slate-300 hover:bg-slate-800/40'}`}
            >
              <span className="inline-flex items-center gap-2 min-w-0">
                <FileCode2 className="w-3.5 h-3.5 shrink-0" />
                <span className="font-mono truncate">{f.path}</span>
              </span>
              <span className="font-mono text-slate-500 shrink-0">{f.sizeBytes} B</span>
            </button>
          ))}
        </div>
        <div className="lg:col-span-7 rounded-lg border border-slate-800 bg-[#0F172A] overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
            <span className="text-xs font-mono text-slate-200 truncate">sentinelai/{selectedCodePath}</span>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(selectedCodeContent);
                setCopiedCode(true);
                setTimeout(() => setCopiedCode(false), 1500);
              }}
              className="inline-flex items-center gap-1.5 text-xs text-cyan-400"
            >
              {copiedCode ? <Check className="w-3.5 h-3.5" /> : <ClipboardCopy className="w-3.5 h-3.5" />}
              <span>{copiedCode ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
          <pre className="p-4 text-xs font-mono text-slate-200 max-h-[500px] overflow-auto leading-relaxed">
            {selectedCodeContent}
          </pre>
        </div>
      </div>
    </div>
  );
}
