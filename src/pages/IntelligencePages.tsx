import { ChangeEvent, FormEvent, useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Upload } from 'lucide-react';
import { apiRequest } from '../services/api';
import {
  AnomalyRecord,
  DatasetMeta,
  ExplanationRecord,
  Machine,
  ModelVersion,
  PageId,
  PredictionRecord,
  UserProfile,
} from '../types/sentinel';

interface IntelligenceProps {
  page:
    | 'datasets'
    | 'dataset-explorer'
    | 'models'
    | 'predictions'
    | 'anomalies'
    | 'explainability'
    | 'rul';
  user: UserProfile;
  machines: Machine[];
  datasets: DatasetMeta[];
  models: ModelVersion[];
  predictions: PredictionRecord[];
  anomalies: AnomalyRecord[];
  explanations: ExplanationRecord[];
  onRefreshAll: () => Promise<void>;
  onNavigate: (page: PageId) => void;
}

interface RulEvalPayload {
  dataset: string;
  maxRulCap: number;
  maeCycles: number;
  rmseCycles: number;
  curve: { cycle: number; actualRul: number; predictedRul: number }[];
  limitations: string;
}

export function IntelligencePages({
  page,
  user,
  machines,
  datasets,
  models,
  predictions,
  anomalies,
  explanations,
  onRefreshAll,
  onNavigate,
}: IntelligenceProps) {
  const [selectedDatasetId, setSelectedDatasetId] = useState<number>(datasets[0]?.id || 1);
  const [trainAlgo, setTrainAlgo] = useState<ModelVersion['algorithm']>('xgboost');
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [predMachineId, setPredMachineId] = useState<number>(machines[0]?.id || 1);
  const [predTemp, setPredTemp] = useState<number>(88);
  const [predVib, setPredVib] = useState<number>(6.2);
  const [predPres, setPredPres] = useState<number>(138);
  const [predRpm, setPredRpm] = useState<number>(1380);
  const [predHours, setPredHours] = useState<number>(4200);

  const [rulData, setRulData] = useState<RulEvalPayload | null>(null);

  useEffect(() => {
    if (page === 'rul' && !rulData) {
      apiRequest<RulEvalPayload>('/api/rul/evaluate')
        .then(setRulData)
        .catch(() => undefined);
    }
  }, [page, rulData]);

  const canModify = user.role === 'ADMIN' || user.role === 'ENGINEER';
  const activeDataset = datasets.find((d) => d.id === selectedDatasetId) || datasets[0];

  const handleCsvUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setBusy(true);
    try {
      const csvContent = await file.text();
      const uploaded = await apiRequest<DatasetMeta>('/api/datasets/upload', {
        method: 'POST',
        body: JSON.stringify({ name: file.name, csvContent }),
      });
      setSelectedDatasetId(uploaded.id);
      setStatusMsg(`Uploaded ${uploaded.name} (${uploaded.rowCount} rows, inferred ${uploaded.datasetType}).`);
      await onRefreshAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  const handleTrainModel = async () => {
    if (!activeDataset) return;
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const trained = await apiRequest<ModelVersion>('/api/models/train', {
        method: 'POST',
        body: JSON.stringify({ datasetId: activeDataset.id, algorithm: trainAlgo }),
      });
      setStatusMsg(
        `Trained ${trained.modelName} (${trained.versionTag}) — F1 ${trained.metrics.f1Score}, ROC-AUC ${trained.metrics.rocAuc}`
      );
      await onRefreshAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Model training failed');
    } finally {
      setBusy(false);
    }
  };

  const handleRunPrediction = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await apiRequest<{ prediction: PredictionRecord }>('/api/predictions/run', {
        method: 'POST',
        body: JSON.stringify({
          machineId: predMachineId,
          temperature: predTemp,
          vibration: predVib,
          pressure: predPres,
          rpm: predRpm,
          operatingHours: predHours,
        }),
      });
      setStatusMsg(
        `Prediction #${res.prediction.id}: ${(res.prediction.failureProbability * 100).toFixed(1)}% failure probability (${res.prediction.failureCategory}). SHAP values computed.`
      );
      await onRefreshAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Prediction failed');
    } finally {
      setBusy(false);
    }
  };

  const handleRunAnomaly = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await apiRequest<AnomalyRecord>('/api/anomalies/detect', {
        method: 'POST',
        body: JSON.stringify({
          machineId: predMachineId,
          temperature: predTemp,
          vibration: predVib,
          pressure: predPres,
          rpm: predRpm,
        }),
      });
      setStatusMsg(`Anomaly scan: ${res.severity} (score ${res.anomalyScore}).`);
      await onRefreshAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Anomaly scan failed');
    } finally {
      setBusy(false);
    }
  };

  if (page === 'datasets') {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold">Dataset Management</h1>
            <p className="text-sm text-slate-400">
              Upload CSV equipment logs. AI4I classification and C-MAPSS RUL schemas remain strictly separated.
            </p>
          </div>
          {canModify && (
            <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-sm font-medium text-white cursor-pointer">
              <Upload className="w-4 h-4" />
              <span>{busy ? 'Uploading...' : 'Upload CSV Dataset'}</span>
              <input type="file" accept=".csv" onChange={handleCsvUpload} className="hidden" />
            </label>
          )}
        </div>

        {statusMsg && <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/30 p-3 text-sm text-emerald-200">{statusMsg}</div>}
        {errorMsg && <div className="rounded-lg border border-red-500/30 bg-red-950/30 p-3 text-sm text-red-200">{errorMsg}</div>}

        <div className="rounded-lg border border-slate-800 bg-[#0F172A] overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-800 text-xs text-slate-400">
                <th className="py-3 px-4">Dataset Name</th>
                <th className="py-3 px-4">Pipeline Type</th>
                <th className="py-3 px-4 text-right">Rows</th>
                <th className="py-3 px-4 text-right">Columns</th>
                <th className="py-3 px-4 text-right">Missing</th>
                <th className="py-3 px-4 text-right">Duplicates</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {datasets.map((ds) => (
                <tr key={ds.id} className="hover:bg-slate-800/30">
                  <td className="py-3 px-4 font-mono text-xs text-cyan-300">{ds.name}</td>
                  <td className="py-3 px-4 text-xs font-mono">{ds.datasetType}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{ds.rowCount}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{ds.columnCount}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{ds.missingValuesCount}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{ds.duplicateRowsCount}</td>
                  <td className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedDatasetId(ds.id);
                        onNavigate('dataset-explorer');
                      }}
                      className="text-xs text-cyan-400 hover:underline"
                    >
                      Explore
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (page === 'dataset-explorer' && activeDataset) {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-mono text-cyan-400">{activeDataset.datasetType} · {activeDataset.rowCount} rows</p>
            <h1 className="text-2xl font-semibold">{activeDataset.name}</h1>
          </div>
          <select
            value={activeDataset.id}
            onChange={(e) => setSelectedDatasetId(Number(e.target.value))}
            className="px-3 py-2 rounded-lg bg-[#0F172A] border border-slate-800 text-sm"
          >
            {datasets.map((d) => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </select>
        </div>

        <div className="rounded-lg border border-slate-800 bg-[#0F172A] p-5 space-y-3">
          <h2 className="text-sm font-semibold">Numeric Column Summary</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs font-mono">
            {Object.entries(activeDataset.numericSummary).map(([col, stats]) => (
              <div key={col} className="rounded border border-slate-800 bg-[#0B1120] p-3 space-y-1">
                <p className="text-cyan-300 truncate">{col}</p>
                <p className="text-slate-400 tabular-nums">mean {stats.mean} · std {stats.std}</p>
                <p className="text-slate-500 tabular-nums">min {stats.min} · max {stats.max}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-lg border border-slate-800 bg-[#0F172A] overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs font-mono">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                {activeDataset.columns.map((c) => (
                  <th key={c} className="py-2.5 px-3 whitespace-nowrap">{c}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {activeDataset.previewRows.map((row, i) => (
                <tr key={i}>
                  {activeDataset.columns.map((c) => (
                    <td key={c} className="py-2 px-3 tabular-nums whitespace-nowrap">{String(row[c] ?? '')}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (page === 'models') {
    const latestModel = models[0];
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold">ML Model Management &amp; Benchmarking</h1>
            <p className="text-sm text-slate-400">Train and evaluate classifiers with 80/20 holdout splits and class-imbalance weighting.</p>
          </div>
          {canModify && (
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={trainAlgo}
                onChange={(e) => setTrainAlgo(e.target.value as ModelVersion['algorithm'])}
                className="px-3 py-2 rounded-lg bg-[#0F172A] border border-slate-800 text-sm"
              >
                <option value="logistic_regression">Logistic Regression</option>
                <option value="random_forest">Random Forest</option>
                <option value="gradient_boosting">Gradient Boosting</option>
                <option value="xgboost">XGBoost</option>
              </select>
              <button
                type="button"
                disabled={busy}
                onClick={handleTrainModel}
                className="px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-60 text-sm font-medium text-white whitespace-nowrap"
              >
                {busy ? 'Training...' : 'Train & Evaluate'}
              </button>
            </div>
          )}
        </div>

        {statusMsg && <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/30 p-3 text-sm text-emerald-200">{statusMsg}</div>}
        {errorMsg && <div className="rounded-lg border border-red-500/30 bg-red-950/30 p-3 text-sm text-red-200">{errorMsg}</div>}

        <div className="rounded-lg border border-slate-800 bg-[#0F172A] overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-800 text-xs text-slate-400">
                <th className="py-3 px-4">Model</th>
                <th className="py-3 px-4">Version</th>
                <th className="py-3 px-4 text-right">Accuracy</th>
                <th className="py-3 px-4 text-right">Precision</th>
                <th className="py-3 px-4 text-right">Recall</th>
                <th className="py-3 px-4 text-right">F1</th>
                <th className="py-3 px-4 text-right">ROC-AUC</th>
                <th className="py-3 px-4 text-right">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 font-mono text-xs">
              {models.map((m) => (
                <tr key={m.id}>
                  <td className="py-3 px-4 text-slate-200 font-sans font-medium">{m.modelName}</td>
                  <td className="py-3 px-4 text-cyan-300">{m.versionTag}</td>
                  <td className="py-3 px-4 text-right tabular-nums">{m.metrics.accuracy}</td>
                  <td className="py-3 px-4 text-right tabular-nums">{m.metrics.precision}</td>
                  <td className="py-3 px-4 text-right tabular-nums">{m.metrics.recall}</td>
                  <td className="py-3 px-4 text-right tabular-nums font-semibold text-emerald-400">{m.metrics.f1Score}</td>
                  <td className="py-3 px-4 text-right tabular-nums">{m.metrics.rocAuc}</td>
                  <td className="py-3 px-4 text-right tabular-nums text-slate-400">{m.metrics.trainingTimeMs} ms</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {latestModel && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-lg border border-slate-800 bg-[#0F172A] p-5 space-y-3">
              <h2 className="text-sm font-semibold">Latest Holdout Confusion Matrix ({latestModel.versionTag})</h2>
              <div className="grid grid-cols-2 gap-3 text-center font-mono text-sm">
                <div className="p-4 rounded bg-[#0B1120] border border-slate-800">
                  <p className="text-xs text-slate-400">True Negative</p>
                  <p className="text-xl font-semibold tabular-nums">{latestModel.metrics.confusionMatrix[0][0]}</p>
                </div>
                <div className="p-4 rounded bg-[#0B1120] border border-slate-800">
                  <p className="text-xs text-slate-400">False Positive</p>
                  <p className="text-xl font-semibold tabular-nums text-amber-400">{latestModel.metrics.confusionMatrix[0][1]}</p>
                </div>
                <div className="p-4 rounded bg-[#0B1120] border border-slate-800">
                  <p className="text-xs text-slate-400">False Negative</p>
                  <p className="text-xl font-semibold tabular-nums text-red-400">{latestModel.metrics.confusionMatrix[1][0]}</p>
                </div>
                <div className="p-4 rounded bg-[#0B1120] border border-slate-800">
                  <p className="text-xs text-slate-400">True Positive</p>
                  <p className="text-xl font-semibold tabular-nums text-emerald-400">{latestModel.metrics.confusionMatrix[1][1]}</p>
                </div>
              </div>
            </div>

            <div className="rounded-lg border border-slate-800 bg-[#0F172A] p-5 space-y-3">
              <h2 className="text-sm font-semibold">Precision-Recall Curve</h2>
              <div className="h-52">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={latestModel.metrics.prCurve}>
                    <CartesianGrid stroke="#1E293B" strokeDasharray="3 3" />
                    <XAxis dataKey="recall" stroke="#64748B" fontSize={11} />
                    <YAxis domain={[0, 1]} stroke="#64748B" fontSize={11} />
                    <Tooltip contentStyle={{ backgroundColor: '#0F172A', borderColor: '#334155', fontSize: 12 }} />
                    <Line type="monotone" dataKey="precision" stroke="#06B6D4" strokeWidth={2} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  if (page === 'predictions' || page === 'anomalies') {
    const isPred = page === 'predictions';
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold">{isPred ? 'Failure Risk Prediction' : 'Isolation Forest Anomaly Detection'}</h1>
          <p className="text-sm text-slate-400">
            {isPred
              ? 'Execute supervised failure probability scoring using trained ML weights and automatically compute SHAP drivers.'
              : 'Statistical anomaly detection identifies operating envelope excursions and is explicitly separated from confirmed failure.'}
          </p>
        </div>

        {statusMsg && <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/30 p-3 text-sm text-emerald-200">{statusMsg}</div>}
        {errorMsg && <div className="rounded-lg border border-red-500/30 bg-red-950/30 p-3 text-sm text-red-200">{errorMsg}</div>}

        {canModify && (
          <form onSubmit={isPred ? handleRunPrediction : handleRunAnomaly} className="rounded-lg border border-slate-800 bg-[#0F172A] p-5 grid grid-cols-2 sm:grid-cols-6 gap-4 items-end">
            <label className="text-xs space-y-1">
              <span className="text-slate-400">Machine</span>
              <select value={predMachineId} onChange={(e) => setPredMachineId(Number(e.target.value))} className="w-full px-2.5 py-2 rounded bg-[#0B1120] border border-slate-800 text-sm">
                {machines.map((m) => (
                  <option key={m.id} value={m.id}>{m.machineCode}</option>
                ))}
              </select>
            </label>
            <label className="text-xs space-y-1">
              <span className="text-slate-400">Temp (°C)</span>
              <input type="number" step="0.1" value={predTemp} onChange={(e) => setPredTemp(Number(e.target.value))} className="w-full px-2.5 py-2 rounded bg-[#0B1120] border border-slate-800 text-sm font-mono" />
            </label>
            <label className="text-xs space-y-1">
              <span className="text-slate-400">Vibration</span>
              <input type="number" step="0.1" value={predVib} onChange={(e) => setPredVib(Number(e.target.value))} className="w-full px-2.5 py-2 rounded bg-[#0B1120] border border-slate-800 text-sm font-mono" />
            </label>
            <label className="text-xs space-y-1">
              <span className="text-slate-400">Pressure</span>
              <input type="number" step="0.5" value={predPres} onChange={(e) => setPredPres(Number(e.target.value))} className="w-full px-2.5 py-2 rounded bg-[#0B1120] border border-slate-800 text-sm font-mono" />
            </label>
            <label className="text-xs space-y-1">
              <span className="text-slate-400">RPM</span>
              <input type="number" step="10" value={predRpm} onChange={(e) => setPredRpm(Number(e.target.value))} className="w-full px-2.5 py-2 rounded bg-[#0B1120] border border-slate-800 text-sm font-mono" />
            </label>
            <button type="submit" disabled={busy} className="px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-sm font-medium text-white">
              {busy ? 'Running...' : isPred ? 'Run Prediction' : 'Scan Anomaly'}
            </button>
          </form>
        )}

        <div className="rounded-lg border border-slate-800 bg-[#0F172A] overflow-x-auto">
          {isPred ? (
            <table className="w-full text-left border-collapse text-xs font-mono">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="py-3 px-4">ID</th>
                  <th className="py-3 px-4">Machine</th>
                  <th className="py-3 px-4">Model</th>
                  <th className="py-3 px-4 text-right">Failure Prob</th>
                  <th className="py-3 px-4 text-right">Confidence</th>
                  <th className="py-3 px-4">Outcome</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {predictions.map((p) => (
                  <tr key={p.id}>
                    <td className="py-3 px-4">#{p.id}</td>
                    <td className="py-3 px-4 text-cyan-300">MCH-{String(p.machineId).padStart(3, '0')}</td>
                    <td className="py-3 px-4 text-slate-300">{p.modelName}</td>
                    <td className="py-3 px-4 text-right tabular-nums font-semibold">{(p.failureProbability * 100).toFixed(1)}%</td>
                    <td className="py-3 px-4 text-right tabular-nums">{(p.confidenceScore * 100).toFixed(1)}%</td>
                    <td className={`py-3 px-4 ${p.predictedClass === 1 ? 'text-red-400' : 'text-emerald-400'}`}>{p.failureCategory}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-left border-collapse text-xs font-mono">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="py-3 px-4">Machine</th>
                  <th className="py-3 px-4 text-right">Score</th>
                  <th className="py-3 px-4">Severity</th>
                  <th className="py-3 px-4">Abnormal Parameters</th>
                  <th className="py-3 px-4 font-sans">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {anomalies.map((a) => (
                  <tr key={a.id}>
                    <td className="py-3 px-4 text-cyan-300">MCH-{String(a.machineId).padStart(3, '0')}</td>
                    <td className="py-3 px-4 text-right tabular-nums">{a.anomalyScore}</td>
                    <td className={`py-3 px-4 ${a.severity === 'HIGH' ? 'text-red-400' : a.severity === 'MEDIUM' ? 'text-amber-400' : 'text-emerald-400'}`}>{a.severity}</td>
                    <td className="py-3 px-4 text-slate-300">{a.abnormalFeatures.join(', ') || 'None'}</td>
                    <td className="py-3 px-4 font-sans text-slate-400">{a.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    );
  }

  if (page === 'explainability') {
    const latestExp = explanations[0];
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold">Explainable AI (SHAP Feature Attributions)</h1>
          <p className="text-sm text-slate-400">
            Positive SHAP bars push failure risk upward; negative values push risk downward relative to the base model expectation.
          </p>
        </div>

        {latestExp ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 rounded-lg border border-slate-800 bg-[#0F172A] p-5 space-y-4">
              <div className="flex items-center justify-between text-xs">
                <h2 className="text-sm font-semibold">Local Prediction Contribution (Prediction #{latestExp.predictionId})</h2>
                <span className="font-mono text-slate-400">Base value: {latestExp.baseValue}</span>
              </div>
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={latestExp.topContributors} layout="vertical" margin={{ left: 40 }}>
                    <CartesianGrid stroke="#1E293B" strokeDasharray="3 3" />
                    <XAxis type="number" stroke="#64748B" fontSize={11} />
                    <YAxis type="category" dataKey="feature" stroke="#94A3B8" fontSize={11} width={135} />
                    <Tooltip contentStyle={{ backgroundColor: '#0F172A', borderColor: '#334155', fontSize: 12 }} />
                    <Bar dataKey="shapValue" name="SHAP Contribution">
                      {latestExp.topContributors.map((entry) => (
                        <Cell key={entry.feature} fill={entry.shapValue >= 0 ? '#EF4444' : '#10B981'} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="lg:col-span-5 rounded-lg border border-slate-800 bg-[#0F172A] p-5 space-y-4">
              <h2 className="text-sm font-semibold">Attribution Breakdown</h2>
              <p className="text-sm text-slate-300 leading-relaxed">{latestExp.summaryText}</p>
              <div className="divide-y divide-slate-800 text-xs font-mono">
                {latestExp.topContributors.map((c) => (
                  <div key={c.feature} className="py-2.5 flex items-center justify-between">
                    <span className="text-slate-300">{c.feature}</span>
                    <span className={c.shapValue >= 0 ? 'text-red-400' : 'text-emerald-400'}>
                      {c.shapValue >= 0 ? '+' : ''}
                      {c.shapValue}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <p className="text-sm text-slate-400">Run a prediction first to inspect SHAP values.</p>
        )}
      </div>
    );
  }

  // Remaining Useful Life (C-MAPSS Module)
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Remaining Useful Life (NASA C-MAPSS Module)</h1>
        <p className="text-sm text-slate-400">
          Independent turbofan cycle-degradation module kept strictly separate from AI4I classification models.
        </p>
      </div>

      {rulData && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="rounded-lg border border-slate-800 bg-[#0F172A] p-4">
              <p className="text-xs text-slate-400">Mean Absolute Error (MAE)</p>
              <p className="text-2xl font-semibold font-mono tabular-nums text-cyan-300">{rulData.maeCycles} cycles</p>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#0F172A] p-4">
              <p className="text-xs text-slate-400">Root Mean Squared Error (RMSE)</p>
              <p className="text-2xl font-semibold font-mono tabular-nums">{rulData.rmseCycles} cycles</p>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#0F172A] p-4">
              <p className="text-xs text-slate-400">Piecewise RUL Cap</p>
              <p className="text-2xl font-semibold font-mono tabular-nums">{rulData.maxRulCap} cycles</p>
            </div>
          </div>

          <div className="rounded-lg border border-slate-800 bg-[#0F172A] p-5 space-y-4">
            <h2 className="text-sm font-semibold">Actual vs. Predicted RUL Degradation Curve ({rulData.dataset})</h2>
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={rulData.curve}>
                  <CartesianGrid stroke="#1E293B" strokeDasharray="3 3" />
                  <XAxis dataKey="cycle" stroke="#64748B" fontSize={11} />
                  <YAxis stroke="#64748B" fontSize={11} />
                  <Tooltip contentStyle={{ backgroundColor: '#0F172A', borderColor: '#334155', fontSize: 12 }} />
                  <Line type="monotone" dataKey="actualRul" name="Actual RUL (cycles)" stroke="#10B981" strokeWidth={2} />
                  <Line type="monotone" dataKey="predictedRul" name="Predicted RUL (cycles)" stroke="#38BDF8" strokeWidth={2} />
                </LineChart>
              </ResponsiveContainer>
            </div>
            <p className="text-xs text-amber-300/90">{rulData.limitations}</p>
          </div>
        </>
      )}
    </div>
  );
}
