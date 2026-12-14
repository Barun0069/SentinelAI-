export type Role = 'ADMIN' | 'ENGINEER' | 'MAINTENANCE_TECHNICIAN';
export type MachineStatus = 'HEALTHY' | 'WARNING' | 'CRITICAL' | 'MAINTENANCE';
export type TaskStatus = 'PENDING' | 'APPROVED' | 'IN_PROGRESS' | 'COMPLETED' | 'REJECTED';

export type PageId =
  | 'dashboard'
  | 'machines'
  | 'machine-details'
  | 'sensors'
  | 'datasets'
  | 'dataset-explorer'
  | 'predictions'
  | 'anomalies'
  | 'explainability'
  | 'rul'
  | 'digital-twin'
  | 'maintenance'
  | 'assistant'
  | 'agents'
  | 'reports'
  | 'models'
  | 'users'
  | 'profile'
  | 'settings'
  | 'codebase';

export interface UserProfile {
  id: number;
  email: string;
  fullName: string;
  role: Role;
  department: string;
  isActive?: boolean;
  createdAt?: string;
}

export interface Machine {
  id: number;
  machineCode: string;
  name: string;
  category: string;
  manufacturer: string;
  installationDate: string;
  operatingHours: number;
  status: MachineStatus;
  location: string;
  thresholds: {
    tempWarn: number;
    tempCrit: number;
    vibWarn: number;
    vibCrit: number;
    pressureMin: number;
    pressureMax: number;
    rpmMax: number;
  };
}

export interface SensorReading {
  id: number;
  machineId: number;
  temperature: number;
  vibration: number;
  pressure: number;
  rpm: number;
  operatingHours: number;
  dataSource: 'SIMULATED' | 'HISTORICAL_DEMO';
  isAbnormal: boolean;
  recordedAt: string;
}

export interface DatasetMeta {
  id: number;
  name: string;
  datasetType: 'AI4I_2020' | 'CMAPSS' | 'CUSTOM';
  rowCount: number;
  columnCount: number;
  missingValuesCount: number;
  duplicateRowsCount: number;
  columns: string[];
  numericSummary: Record<string, { mean: number; std: number; min: number; max: number }>;
  previewRows: Record<string, string | number>[];
  createdAt: string;
}

export interface ModelVersion {
  id: number;
  modelName: string;
  algorithm: 'logistic_regression' | 'random_forest' | 'gradient_boosting' | 'xgboost';
  versionTag: string;
  datasetId: number;
  metrics: {
    accuracy: number;
    precision: number;
    recall: number;
    f1Score: number;
    rocAuc: number;
    confusionMatrix: number[][];
    prCurve: { recall: number; precision: number }[];
    trainingTimeMs: number;
    trainSamples: number;
    testSamples: number;
  };
  trainedAt: string;
}

export interface PredictionRecord {
  id: number;
  machineId: number;
  modelId: number;
  modelName: string;
  failureProbability: number;
  predictedClass: number;
  failureCategory: string;
  confidenceScore: number;
  features: Record<string, number>;
  dataSource: string;
  createdAt: string;
}

export interface AnomalyRecord {
  id: number;
  machineId: number;
  anomalyScore: number;
  isAnomaly: boolean;
  severity: 'NORMAL' | 'LOW' | 'MEDIUM' | 'HIGH';
  abnormalFeatures: string[];
  details: string;
  detectedAt: string;
}

export interface ExplanationRecord {
  id: number;
  predictionId: number;
  baseValue: number;
  shapValues: Record<string, number>;
  topContributors: { feature: string; value: number; shapValue: number; direction: string }[];
  summaryText: string;
  createdAt: string;
}

export interface MaintenanceTask {
  id: number;
  machineId: number;
  title: string;
  description: string;
  priority: 'LOW' | 'MEDIUM' | 'HIGH';
  status: TaskStatus;
  recommendedByAgent: boolean;
  assignedToName: string;
  approvedByName?: string;
  actionTaken?: string;
  partsReplaced?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AgentLogRecord {
  id: number;
  workflowRunId: string;
  machineId: number;
  agentName: string;
  stepOrder: number;
  status: 'SUCCESS' | 'SKIPPED' | 'FAILED';
  durationMs: number;
  outputSummary: Record<string, unknown>;
  executedAt: string;
}

export interface ReportRecord {
  id: number;
  machineId: number;
  title: string;
  filename: string;
  summary: Record<string, unknown>;
  createdAt: string;
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  modelUsed: string;
  createdAt: string;
}
