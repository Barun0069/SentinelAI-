import { FormEvent, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Play, Plus, Square, Trash2 } from 'lucide-react';
import { apiRequest } from '../services/api';
import {
  AgentLogRecord,
  AnomalyRecord,
  Machine,
  MaintenanceTask,
  PageId,
  PredictionRecord,
  SensorReading,
  UserProfile,
} from '../types/sentinel';

interface MonitoringProps {
  page: 'dashboard' | 'machines' | 'machine-details' | 'sensors';
  user: UserProfile;
  machines: Machine[];
  readings: SensorReading[];
  predictions: PredictionRecord[];
  anomalies: AnomalyRecord[];
  tasks: MaintenanceTask[];
  agentLogs: AgentLogRecord[];
  selectedMachineId: number;
  onSelectMachine: (id: number, targetPage?: PageId) => void;
  onRefreshAll: () => Promise<void>;
  liveStreaming: boolean;
  onToggleStream: () => void;
}

export function MonitoringPages({
  page,
  user,
  machines,
  readings,
  predictions,
  anomalies,
  tasks,
  agentLogs,
  selectedMachineId,
  onSelectMachine,
  onRefreshAll,
  liveStreaming,
  onToggleStream,
}: MonitoringProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | Machine['status']>('ALL');
  const [showAddForm, setShowAddForm] = useState(false);
  const [newCode, setNewCode] = useState('');
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState('CNC Machining');
  const [newManufacturer, setNewManufacturer] = useState('Siemens Industrial');
  const [newLocation, setNewLocation] = useState('Bay C · Line 02');
  const [formError, setFormError] = useState<string | null>(null);

  const selectedMachine = useMemo(
    () => machines.find((m) => m.id === selectedMachineId) || machines[0],
    [machines, selectedMachineId]
  );

  const filteredMachines = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return machines.filter((m) => {
      if (statusFilter !== 'ALL' && m.status !== statusFilter) return false;
      if (q && !m.machineCode.toLowerCase().includes(q) && !m.name.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [machines, searchTerm, statusFilter]);

  const machineReadings = useMemo(() => {
    const list = readings.filter((r) => !selectedMachine || r.machineId === selectedMachine.id);
    return list.slice(-24).map((r) => ({
      ...r,
      timeLabel: new Date(r.recordedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
    }));
  }, [readings, selectedMachine]);

  const healthCounts = useMemo(() => {
    const healthy = machines.filter((m) => m.status === 'HEALTHY').length;
    const warning = machines.filter((m) => m.status === 'WARNING').length;
    const critical = machines.filter((m) => m.status === 'CRITICAL').length;
    return [
      { name: 'Healthy', value: healthy, color: '#10B981' },
      { name: 'Warning', value: warning, color: '#F59E0B' },
      { name: 'Critical', value: critical, color: '#EF4444' },
    ];
  }, [machines]);

  const handleAddMachine = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    try {
      await apiRequest('/api/machines', {
        method: 'POST',
        body: JSON.stringify({
          machineCode: newCode,
          name: newName,
          category: newCategory,
          manufacturer: newManufacturer,
          location: newLocation,
          operatingHours: 0,
          status: 'HEALTHY',
        }),
      });
      setNewCode('');
      setNewName('');
      setShowAddForm(false);
      await onRefreshAll();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to add machine');
    }
  };

  const handleDeleteMachine = async (id: number) => {
    try {
      await apiRequest(`/api/machines/${id}`, { method: 'DELETE' });
      await onRefreshAll();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to delete machine');
    }
  };

  if (page === 'dashboard') {
    const healthyCount = machines.filter((m) => m.status === 'HEALTHY').length;
    const warningCount = machines.filter((m) => m.status === 'WARNING').length;
    const criticalCount = machines.filter((m) => m.status === 'CRITICAL').length;
    const pendingTasksCount = tasks.filter((t) => t.status === 'PENDING' || t.status === 'APPROVED').length;
    const latestAgentStatus = agentLogs[0]?.status || 'IDLE';

    return (
      <div className="space-y-8">
        <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs text-slate-400">
              Industrial Control Room · Synthetic Demo &amp; Simulated Telemetry Active
            </p>
            <h1 className="text-2xl font-semibold tracking-tight">Fleet Health Overview</h1>
          </div>

          <div className="flex items-center gap-3">
            <select
              aria-label="Filter dashboard telemetry by machine"
              value={selectedMachine?.id || ''}
              onChange={(e) => onSelectMachine(Number(e.target.value))}
              className="px-3 py-2 rounded-lg bg-[#0F172A] border border-slate-800 text-sm text-slate-100"
            >
              {machines.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.machineCode} — {m.name}
                </option>
              ))}
            </select>
          </div>
        </section>

        {/* 8 KPI Cards */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            { label: 'Total Machines', val: machines.length, sub: 'Registered fleet' },
            { label: 'Healthy Machines', val: healthyCount, sub: 'Within baseline', tone: 'text-emerald-400' },
            { label: 'Warning Machines', val: warningCount, sub: 'Monitor thresholds', tone: 'text-amber-400' },
            { label: 'Critical Machines', val: criticalCount, sub: 'Immediate inspection', tone: 'text-red-400' },
            { label: 'Active Anomalies', val: anomalies.filter((a) => a.isAnomaly).length, sub: 'Isolation Forest' },
            { label: 'Predictions Generated', val: predictions.length, sub: 'Supervised ML' },
            { label: 'Pending Maintenance', val: pendingTasksCount, sub: 'Awaiting completion' },
            { label: 'Agent Workflow', val: latestAgentStatus, sub: `${agentLogs.length} step logs` },
          ].map((kpi) => (
            <div key={kpi.label} className="rounded-lg border border-slate-800 bg-[#0F172A] p-4 space-y-1.5">
              <p className="text-xs text-slate-400">{kpi.label}</p>
              <p className={`text-2xl font-semibold font-mono tabular-nums ${kpi.tone || 'text-slate-100'}`}>
                {kpi.val}
              </p>
              <p className="text-xs text-slate-500">{kpi.sub}</p>
            </div>
          ))}
        </section>

        {/* Sensor Trend Charts */}
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-lg border border-slate-800 bg-[#0F172A] p-5 space-y-4">
            <div className="flex items-center justify-between text-xs">
              <h2 className="text-sm font-semibold text-slate-100">Temperature &amp; Vibration Trend</h2>
              <span className="text-slate-400 font-mono">{selectedMachine?.machineCode} · SIMULATED</span>
            </div>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={machineReadings}>
                  <CartesianGrid stroke="#1E293B" strokeDasharray="3 3" />
                  <XAxis dataKey="timeLabel" stroke="#64748B" fontSize={11} />
                  <YAxis stroke="#64748B" fontSize={11} />
                  <Tooltip contentStyle={{ backgroundColor: '#0F172A', borderColor: '#334155', fontSize: 12 }} />
                  <Line type="monotone" dataKey="temperature" name="Temp (°C)" stroke="#38BDF8" strokeWidth={2} dot={false} />
                  <Line type="monotone" dataKey="vibration" name="Vibration (mm/s)" stroke="#F59E0B" strokeWidth={2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-lg border border-slate-800 bg-[#0F172A] p-5 space-y-4">
            <div className="flex items-center justify-between text-xs">
              <h2 className="text-sm font-semibold text-slate-100">Pressure &amp; RPM Telemetry</h2>
              <span className="text-slate-400 font-mono">{selectedMachine?.machineCode} · SIMULATED</span>
            </div>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={machineReadings}>
                  <CartesianGrid stroke="#1E293B" strokeDasharray="3 3" />
                  <XAxis dataKey="timeLabel" stroke="#64748B" fontSize={11} />
                  <YAxis stroke="#64748B" fontSize={11} />
                  <Tooltip contentStyle={{ backgroundColor: '#0F172A', borderColor: '#334155', fontSize: 12 }} />
                  <Line type="monotone" dataKey="pressure" name="Pressure (bar)" stroke="#06B6D4" strokeWidth={2} dot={false} />
                  <Line type="monotone" dataKey="rpm" name="RPM" stroke="#818CF8" strokeWidth={2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-lg border border-slate-800 bg-[#0F172A] p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-100">Machine Health Distribution</h2>
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={healthCounts} dataKey="value" nameKey="name" innerRadius={48} outerRadius={80} paddingAngle={3}>
                    {healthCounts.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={{ backgroundColor: '#0F172A', borderColor: '#334155', fontSize: 12 }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-lg border border-slate-800 bg-[#0F172A] p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-100">Recent Anomaly Scores</h2>
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={anomalies.slice(0, 8)}>
                  <CartesianGrid stroke="#1E293B" strokeDasharray="3 3" />
                  <XAxis dataKey="severity" stroke="#64748B" fontSize={11} />
                  <YAxis domain={[0, 1]} stroke="#64748B" fontSize={11} />
                  <Tooltip contentStyle={{ backgroundColor: '#0F172A', borderColor: '#334155', fontSize: 12 }} />
                  <Bar dataKey="anomalyScore" name="Anomaly Score" fill="#06B6D4" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </section>
      </div>
    );
  }

  if (page === 'machines') {
    const canModify = user.role === 'ADMIN' || user.role === 'ENGINEER';
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold">Industrial Machine Registry</h1>
            <p className="text-sm text-slate-400">Manage monitored equipment metadata and sensor envelopes.</p>
          </div>
          {canModify && (
            <button
              type="button"
              onClick={() => setShowAddForm((v) => !v)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-sm font-medium text-white whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>{showAddForm ? 'Close Form' : 'Add Machine'}</span>
            </button>
          )}
        </div>

        {formError && (
          <div className="rounded-lg border border-red-500/40 bg-red-950/30 p-3 text-sm text-red-200">{formError}</div>
        )}

        {showAddForm && (
          <form onSubmit={handleAddMachine} className="rounded-lg border border-slate-800 bg-[#0F172A] p-5 grid grid-cols-1 sm:grid-cols-3 gap-4">
            <input
              required
              value={newCode}
              onChange={(e) => setNewCode(e.target.value)}
              placeholder="Code (e.g. MCH-005)"
              className="px-3 py-2 rounded-lg bg-[#0B1120] border border-slate-800 text-sm"
            />
            <input
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Machine Name"
              className="px-3 py-2 rounded-lg bg-[#0B1120] border border-slate-800 text-sm"
            />
            <input
              required
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
              placeholder="Category"
              className="px-3 py-2 rounded-lg bg-[#0B1120] border border-slate-800 text-sm"
            />
            <input
              value={newManufacturer}
              onChange={(e) => setNewManufacturer(e.target.value)}
              placeholder="Manufacturer"
              className="px-3 py-2 rounded-lg bg-[#0B1120] border border-slate-800 text-sm"
            />
            <input
              value={newLocation}
              onChange={(e) => setNewLocation(e.target.value)}
              placeholder="Location"
              className="px-3 py-2 rounded-lg bg-[#0B1120] border border-slate-800 text-sm"
            />
            <button type="submit" className="px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-sm font-medium text-white">
              Save Machine
            </button>
          </form>
        )}

        <div className="flex flex-wrap items-center justify-between gap-4">
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search by machine code or name..."
            className="w-full sm:w-72 px-3.5 py-2 rounded-lg bg-[#0F172A] border border-slate-800 text-sm"
          />
          <div className="flex items-center gap-1 p-1 bg-[#0F172A] border border-slate-800 rounded-lg">
            {(['ALL', 'HEALTHY', 'WARNING', 'CRITICAL'] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setStatusFilter(s)}
                className={`px-3 py-1 rounded text-xs font-medium ${statusFilter === s ? 'bg-slate-800 text-slate-100' : 'text-slate-400'}`}
              >
                {s}
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-lg border border-slate-800 bg-[#0F172A] overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-800 text-xs text-slate-400">
                <th className="py-3 px-4">Code</th>
                <th className="py-3 px-4">Equipment</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4">Location</th>
                <th className="py-3 px-4 text-right">Hours</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {filteredMachines.map((m) => (
                <tr key={m.id} className="hover:bg-slate-800/30">
                  <td className="py-3 px-4 font-mono text-cyan-300">{m.machineCode}</td>
                  <td className="py-3 px-4 font-medium">{m.name}</td>
                  <td className="py-3 px-4 text-slate-400">{m.category}</td>
                  <td className="py-3 px-4 text-slate-400">{m.location}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{m.operatingHours}</td>
                  <td className="py-3 px-4 font-mono text-xs">
                    <span
                      className={
                        m.status === 'CRITICAL'
                          ? 'text-red-400'
                          : m.status === 'WARNING'
                            ? 'text-amber-400'
                            : 'text-emerald-400'
                      }
                    >
                      {m.status}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right space-x-3 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => onSelectMachine(m.id, 'machine-details')}
                      className="text-xs text-cyan-400 hover:underline"
                    >
                      Inspect
                    </button>
                    {user.role === 'ADMIN' && (
                      <button
                        type="button"
                        onClick={() => handleDeleteMachine(m.id)}
                        className="text-xs text-red-400 hover:text-red-300 inline-flex items-center gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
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

  if (page === 'machine-details' && selectedMachine) {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-mono text-cyan-400">{selectedMachine.machineCode}</p>
            <h1 className="text-2xl font-semibold">{selectedMachine.name}</h1>
          </div>
          <button
            type="button"
            onClick={() => onSelectMachine(selectedMachine.id, 'digital-twin')}
            className="px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-sm font-medium text-white"
          >
            Open in 2D Digital Twin
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
          <div className="rounded-lg border border-slate-800 bg-[#0F172A] p-4 space-y-1">
            <p className="text-xs text-slate-400">Category &amp; OEM</p>
            <p className="font-medium">{selectedMachine.category} · {selectedMachine.manufacturer}</p>
          </div>
          <div className="rounded-lg border border-slate-800 bg-[#0F172A] p-4 space-y-1">
            <p className="text-xs text-slate-400">Location &amp; Installed</p>
            <p className="font-medium">{selectedMachine.location} · {selectedMachine.installationDate}</p>
          </div>
          <div className="rounded-lg border border-slate-800 bg-[#0F172A] p-4 space-y-1">
            <p className="text-xs text-slate-400">Operating Hours &amp; Status</p>
            <p className="font-mono font-semibold">{selectedMachine.operatingHours} hrs · {selectedMachine.status}</p>
          </div>
        </div>

        <div className="rounded-lg border border-slate-800 bg-[#0F172A] p-5 space-y-3">
          <h2 className="text-sm font-semibold">Configured Threshold Envelope</h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs font-mono">
            <div>Temp Warn/Crit: {selectedMachine.thresholds.tempWarn}/{selectedMachine.thresholds.tempCrit} °C</div>
            <div>Vib Warn/Crit: {selectedMachine.thresholds.vibWarn}/{selectedMachine.thresholds.vibCrit} mm/s</div>
            <div>Pressure Range: {selectedMachine.thresholds.pressureMin}–{selectedMachine.thresholds.pressureMax} bar</div>
            <div>Max RPM: {selectedMachine.thresholds.rpmMax}</div>
          </div>
        </div>
      </div>
    );
  }

  // Sensor Monitoring Page
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Live Sensor Monitoring</h1>
          <p className="text-sm text-slate-400">
            All stream packets are explicitly tagged <span className="font-mono text-cyan-300">SIMULATED</span> and separated from physical plant telemetry.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <select
            value={selectedMachine?.id || ''}
            onChange={(e) => onSelectMachine(Number(e.target.value))}
            className="px-3 py-2 rounded-lg bg-[#0F172A] border border-slate-800 text-sm"
          >
            {machines.map((m) => (
              <option key={m.id} value={m.id}>{m.machineCode} — {m.name}</option>
            ))}
          </select>

          <button
            type="button"
            onClick={onToggleStream}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium text-white whitespace-nowrap ${
              liveStreaming ? 'bg-amber-600 hover:bg-amber-500' : 'bg-cyan-600 hover:bg-cyan-500'
            }`}
          >
            {liveStreaming ? <Square className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            <span>{liveStreaming ? 'Pause Simulated Stream' : 'Start Simulated Stream'}</span>
          </button>
        </div>
      </div>

      <div className="rounded-lg border border-slate-800 bg-[#0F172A] overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs font-mono">
          <thead>
            <tr className="border-b border-slate-800 text-slate-400">
              <th className="py-3 px-4">Timestamp</th>
              <th className="py-3 px-4">Source</th>
              <th className="py-3 px-4 text-right">Temp (°C)</th>
              <th className="py-3 px-4 text-right">Vibration (mm/s)</th>
              <th className="py-3 px-4 text-right">Pressure (bar)</th>
              <th className="py-3 px-4 text-right">RPM</th>
              <th className="py-3 px-4 text-right">State</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {[...machineReadings].reverse().slice(0, 18).map((r) => (
              <tr key={r.id}>
                <td className="py-2.5 px-4 text-slate-400">{r.timeLabel}</td>
                <td className="py-2.5 px-4 text-cyan-300">{r.dataSource}</td>
                <td className="py-2.5 px-4 text-right tabular-nums">{r.temperature}</td>
                <td className="py-2.5 px-4 text-right tabular-nums">{r.vibration}</td>
                <td className="py-2.5 px-4 text-right tabular-nums">{r.pressure}</td>
                <td className="py-2.5 px-4 text-right tabular-nums">{r.rpm}</td>
                <td className={`py-2.5 px-4 text-right ${r.isAbnormal ? 'text-amber-400' : 'text-emerald-400'}`}>
                  {r.isAbnormal ? 'Abnormal' : 'Normal'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
