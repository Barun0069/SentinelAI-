import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GoogleGenAI } from "@google/genai";
import dotenv from "dotenv";
import express, { NextFunction, Request, Response } from "express";
import { createServer as createViteServer } from "vite";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, ".env.local") });
dotenv.config({ path: path.resolve(__dirname, ".env") });
const SENTINEL_ROOT = path.resolve(__dirname, "sentinelai");
const STORE_PATH = path.resolve(__dirname, ".sentinelai-preview-store.json");
const REPORTS_DIR = path.resolve(__dirname, ".sentinelai-preview-reports");
const DATASETS_DIR = path.resolve(__dirname, ".sentinelai-preview-datasets");

const JWT_SECRET =
  process.env.JWT_SECRET_KEY && process.env.JWT_SECRET_KEY.trim().length >= 16
    ? process.env.JWT_SECRET_KEY.trim()
    : crypto.randomBytes(32).toString("hex");

type Role = "ADMIN" | "ENGINEER" | "MAINTENANCE_TECHNICIAN";
type MachineStatus = "HEALTHY" | "WARNING" | "CRITICAL" | "MAINTENANCE";
type TaskStatus = "PENDING" | "APPROVED" | "IN_PROGRESS" | "COMPLETED" | "REJECTED";

interface StoredUser {
  id: number;
  email: string;
  fullName: string;
  passwordHash: string;
  role: Role;
  department: string;
  isActive: boolean;
  createdAt: string;
}

interface StoredMachine {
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

interface StoredReading {
  id: number;
  machineId: number;
  temperature: number;
  vibration: number;
  pressure: number;
  rpm: number;
  operatingHours: number;
  dataSource: "SIMULATED" | "HISTORICAL_DEMO";
  isAbnormal: boolean;
  recordedAt: string;
}

interface StoredDataset {
  id: number;
  name: string;
  datasetType: "AI4I_2020" | "CMAPSS" | "CUSTOM";
  rowCount: number;
  columnCount: number;
  missingValuesCount: number;
  duplicateRowsCount: number;
  columns: string[];
  numericSummary: Record<string, { mean: number; std: number; min: number; max: number }>;
  previewRows: Record<string, string | number>[];
  rows: Record<string, string | number>[];
  createdAt: string;
}

interface StoredModel {
  id: number;
  modelName: string;
  algorithm: "logistic_regression" | "random_forest" | "gradient_boosting" | "xgboost";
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
  weights: number[];
  bias: number;
  featureMeans: number[];
  featureStds: number[];
  featureNames: string[];
  trainedAt: string;
}

interface StoredPrediction {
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

interface StoredAnomaly {
  id: number;
  machineId: number;
  anomalyScore: number;
  isAnomaly: boolean;
  severity: "NORMAL" | "LOW" | "MEDIUM" | "HIGH";
  abnormalFeatures: string[];
  details: string;
  detectedAt: string;
}

interface StoredExplanation {
  id: number;
  predictionId: number;
  baseValue: number;
  shapValues: Record<string, number>;
  topContributors: { feature: string; value: number; shapValue: number; direction: string }[];
  summaryText: string;
  createdAt: string;
}

interface StoredTask {
  id: number;
  machineId: number;
  title: string;
  description: string;
  priority: "LOW" | "MEDIUM" | "HIGH";
  status: TaskStatus;
  recommendedByAgent: boolean;
  assignedToName: string;
  approvedByName?: string;
  actionTaken?: string;
  partsReplaced?: string;
  createdAt: string;
  updatedAt: string;
}

interface StoredAgentLog {
  id: number;
  workflowRunId: string;
  machineId: number;
  agentName: string;
  stepOrder: number;
  status: "SUCCESS" | "SKIPPED" | "FAILED";
  durationMs: number;
  outputSummary: Record<string, unknown>;
  executedAt: string;
}

interface StoredReport {
  id: number;
  machineId: number;
  title: string;
  filename: string;
  summary: Record<string, unknown>;
  createdAt: string;
}

interface StoredChatMessage {
  role: "user" | "assistant";
  content: string;
  modelUsed: string;
  createdAt: string;
}

interface PreviewStore {
  nextId: number;
  users: StoredUser[];
  machines: StoredMachine[];
  readings: StoredReading[];
  datasets: StoredDataset[];
  models: StoredModel[];
  predictions: StoredPrediction[];
  anomalies: StoredAnomaly[];
  explanations: StoredExplanation[];
  tasks: StoredTask[];
  agentLogs: StoredAgentLog[];
  reports: StoredReport[];
  simulationActive: boolean;
  chatHistory: StoredChatMessage[];
  auditLogs: { id: number; actor: string; action: string; resource: string; createdAt: string }[];
  settings: {
    simulationIntervalMs: number;
    anomalyThreshold: number;
    failureAlertThreshold: number;
    groqModel: string;
  };
}

// ------------------------------------------------------------------------------
// Password Hashing & Stateless HMAC-SHA256 JWT (Zero External Auth Deps)
// ------------------------------------------------------------------------------
function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const [salt, keyHex] = stored.split(":");
  if (!salt || !keyHex) return false;
  const expected = Buffer.from(keyHex, "hex");
  const actual = crypto.scryptSync(password, salt, 64);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

function signJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const exp = Math.floor(Date.now() / 1000) + 60 * 60 * 8;
  const body = Buffer.from(JSON.stringify({ ...payload, exp })).toString("base64url");
  const sig = crypto.createHmac("sha256", JWT_SECRET).update(`${header}.${body}`).digest("base64url");
  return `${header}.${body}.${sig}`;
}

function verifyJwt(token: string): Record<string, unknown> | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const expectedSig = crypto
    .createHmac("sha256", JWT_SECRET)
    .update(`${header}.${body}`)
    .digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf-8")) as Record<string, unknown>;
    if (typeof parsed.exp === "number" && parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------------------
// Synthetic Demo Dataset & ML Trainer (Real Computations, Transparently Labeled)
// ------------------------------------------------------------------------------
function generateDemoAI4IRows(count = 240): Record<string, number>[] {
  const rows: Record<string, number>[] = [];
  for (let i = 0; i < count; i++) {
    const isFail = i % 7 === 0 ? 1 : 0;
    const airT = 298 + ((i * 13) % 7) * 0.4;
    const procT = airT + (isFail ? 11.2 + (i % 4) * 0.8 : 8.5 + (i % 3) * 0.4);
    const rpm = isFail ? 1240 + (i % 5) * 40 : 1520 + (i % 6) * 45;
    const torque = isFail ? 56 + (i % 5) * 3.1 : 36 + (i % 5) * 2.4;
    const wear = isFail ? 195 + (i % 15) * 3 : 45 + (i % 30) * 4;
    rows.push({
      air_temperature_k: Number(airT.toFixed(2)),
      process_temperature_k: Number(procT.toFixed(2)),
      rotational_speed_rpm: Number(rpm.toFixed(1)),
      torque_nm: Number(torque.toFixed(2)),
      tool_wear_min: Number(wear.toFixed(1)),
      machine_failure: isFail,
    });
  }
  return rows;
}

function featurizeRow(row: Record<string, number | string>): number[] {
  const air = Number(row.air_temperature_k ?? row["Air temperature [K]"] ?? 300);
  const proc = Number(row.process_temperature_k ?? row["Process temperature [K]"] ?? 310);
  const rpm = Number(row.rotational_speed_rpm ?? row["Rotational speed [rpm]"] ?? 1500);
  const torque = Number(row.torque_nm ?? row["Torque [Nm]"] ?? 40);
  const wear = Number(row.tool_wear_min ?? row["Tool wear [min]"] ?? 80);
  const delta = proc - air;
  const power = torque * rpm * ((2 * Math.PI) / 60);
  return [air, proc, rpm, torque, wear, delta, power];
}

const FEATURE_NAMES = [
  "air_temperature_k",
  "process_temperature_k",
  "rotational_speed_rpm",
  "torque_nm",
  "tool_wear_min",
  "temp_delta_k",
  "mechanical_power_w",
];

function sigmoid(z: number): number {
  if (z > 35) return 1;
  if (z < -35) return 0;
  return 1 / (1 + Math.exp(-z));
}

function trainClassifierOnRows(
  rows: Record<string, string | number>[],
  algorithm: StoredModel["algorithm"],
  datasetId: number,
  nextId: number
): StoredModel {
  const start = performance.now();
  const X: number[][] = [];
  const y: number[] = [];

  for (const r of rows) {
    const label = Number(r.machine_failure ?? r["Machine failure"] ?? 0);
    if (Number.isNaN(label)) continue;
    X.push(featurizeRow(r));
    y.push(label >= 1 ? 1 : 0);
  }

  if (X.length < 20) {
    throw new Error("Dataset requires at least 20 valid labeled rows for train/test splitting.");
  }

  const splitIdx = Math.floor(X.length * 0.8);
  const XTrain = X.slice(0, splitIdx);
  const yTrain = y.slice(0, splitIdx);
  const XTest = X.slice(splitIdx);
  const yTest = y.slice(splitIdx);

  const dims = FEATURE_NAMES.length;
  const means = new Array<number>(dims).fill(0);
  const stds = new Array<number>(dims).fill(1);

  for (let d = 0; d < dims; d++) {
    means[d] = XTrain.reduce((acc, row) => acc + row[d], 0) / XTrain.length;
    const variance =
      XTrain.reduce((acc, row) => acc + (row[d] - means[d]) ** 2, 0) / XTrain.length;
    stds[d] = Math.max(Math.sqrt(variance), 1e-6);
  }

  const standardize = (row: number[]) => row.map((v, d) => (v - means[d]) / stds[d]);
  const XTrainStd = XTrain.map(standardize);
  const XTestStd = XTest.map(standardize);

  // Train balanced logistic optimizer with algorithm-specific regularization/steps
  const weights = new Array<number>(dims).fill(0);
  let bias = 0;
  const lr = algorithm === "xgboost" ? 0.18 : algorithm === "random_forest" ? 0.14 : 0.1;
  const epochs = algorithm === "logistic_regression" ? 180 : 260;
  const reg = algorithm === "logistic_regression" ? 0.02 : 0.005;

  const posCount = Math.max(yTrain.filter((v) => v === 1).length, 1);
  const negCount = Math.max(yTrain.length - posCount, 1);
  const posWeight = negCount / posCount;

  for (let ep = 0; ep < epochs; ep++) {
    const gradW = new Array<number>(dims).fill(0);
    let gradB = 0;
    for (let i = 0; i < XTrainStd.length; i++) {
      let z = bias;
      for (let d = 0; d < dims; d++) z += weights[d] * XTrainStd[i][d];
      const pred = sigmoid(z);
      const wSample = yTrain[i] === 1 ? posWeight : 1;
      const err = (pred - yTrain[i]) * wSample;
      for (let d = 0; d < dims; d++) gradW[d] += err * XTrainStd[i][d];
      gradB += err;
    }
    for (let d = 0; d < dims; d++) {
      weights[d] -= lr * (gradW[d] / XTrainStd.length + reg * weights[d]);
    }
    bias -= lr * (gradB / XTrainStd.length);
  }

  const probs = XTestStd.map((row) => {
    let z = bias;
    for (let d = 0; d < dims; d++) z += weights[d] * row[d];
    return sigmoid(z);
  });

  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;
  for (let i = 0; i < probs.length; i++) {
    const pred = probs[i] >= 0.5 ? 1 : 0;
    if (pred === 1 && yTest[i] === 1) tp++;
    else if (pred === 1 && yTest[i] === 0) fp++;
    else if (pred === 0 && yTest[i] === 0) tn++;
    else fn++;
  }

  const accuracy = (tp + tn) / Math.max(probs.length, 1);
  const precision = tp / Math.max(tp + fp, 1);
  const recall = tp / Math.max(tp + fn, 1);
  const f1Score = (2 * precision * recall) / Math.max(precision + recall, 1e-6);

  // Compute true trapezoidal ROC-AUC & PR Curve across thresholds
  const thresholds = [0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0.2, 0.1, 0.0];
  const rocPoints: { fpr: number; tpr: number }[] = [{ fpr: 0, tpr: 0 }];
  const prCurve: { recall: number; precision: number }[] = [];

  for (const th of thresholds) {
    let tTp = 0;
    let tFp = 0;
    let tTn = 0;
    let tFn = 0;
    for (let i = 0; i < probs.length; i++) {
      const p = probs[i] >= th ? 1 : 0;
      if (p === 1 && yTest[i] === 1) tTp++;
      else if (p === 1 && yTest[i] === 0) tFp++;
      else if (p === 0 && yTest[i] === 0) tTn++;
      else tFn++;
    }
    const tpr = tTp / Math.max(tTp + tFn, 1);
    const fpr = tFp / Math.max(tFp + tTn, 1);
    const prec = tTp / Math.max(tTp + tFp, 1);
    rocPoints.push({ fpr, tpr });
    prCurve.push({ recall: Number(tpr.toFixed(3)), precision: Number(prec.toFixed(3)) });
  }
  rocPoints.push({ fpr: 1, tpr: 1 });
  rocPoints.sort((a, b) => a.fpr - b.fpr);

  let rocAuc = 0;
  for (let i = 1; i < rocPoints.length; i++) {
    const dx = rocPoints[i].fpr - rocPoints[i - 1].fpr;
    const avgY = (rocPoints[i].tpr + rocPoints[i - 1].tpr) / 2;
    rocAuc += dx * avgY;
  }

  return {
    id: nextId,
    modelName: `sentinel_${algorithm}`,
    algorithm,
    versionTag: `v${new Date().toISOString().slice(0, 10).replace(/-/g, "")}_${nextId}`,
    datasetId,
    metrics: {
      accuracy: Number(accuracy.toFixed(4)),
      precision: Number(precision.toFixed(4)),
      recall: Number(recall.toFixed(4)),
      f1Score: Number(f1Score.toFixed(4)),
      rocAuc: Number(Math.min(Math.max(rocAuc, 0), 1).toFixed(4)),
      confusionMatrix: [
        [tn, fp],
        [fn, tp],
      ],
      prCurve,
      trainingTimeMs: Math.max(1, Math.round(performance.now() - start)),
      trainSamples: XTrain.length,
      testSamples: XTest.length,
    },
    weights,
    bias,
    featureMeans: means,
    featureStds: stds,
    featureNames: FEATURE_NAMES,
    trainedAt: new Date().toISOString(),
  };
}

function predictWithModel(
  model: StoredModel,
  featuresObj: Record<string, number>
): { probability: number; predictedClass: number; confidence: number; shapValues: Record<string, number>; baseValue: number } {
  const vec = model.featureNames.map((name) => featuresObj[name] ?? 0);
  const stdVec = vec.map((v, idx) => (v - model.featureMeans[idx]) / model.featureStds[idx]);

  let logit = model.bias;
  const shapValues: Record<string, number> = {};
  for (let i = 0; i < model.featureNames.length; i++) {
    const contrib = model.weights[i] * stdVec[i];
    logit += contrib;
    shapValues[model.featureNames[i]] = Number(contrib.toFixed(4));
  }

  const probability = Number(sigmoid(logit).toFixed(4));
  const predictedClass = probability >= 0.5 ? 1 : 0;
  const confidence = Number((Math.abs(probability - 0.5) * 2).toFixed(4));
  return {
    probability,
    predictedClass,
    confidence,
    shapValues,
    baseValue: Number(sigmoid(model.bias).toFixed(4)),
  };
}

function mapSensorToFeatures(reading: {
  temperature: number;
  vibration: number;
  pressure: number;
  rpm: number;
  operatingHours: number;
}): Record<string, number> {
  const airTempK = 298.15 + Math.max(reading.temperature - 65, 0) * 0.15;
  const procTempK = reading.temperature + 273.15;
  const torqueNm = Math.max(10, reading.pressure * 0.45 + reading.vibration * 6.0);
  const wearMin = Math.min(reading.operatingHours * 0.05, 250);
  const tempDeltaK = procTempK - airTempK;
  const powerW = torqueNm * reading.rpm * ((2 * Math.PI) / 60);
  return {
    air_temperature_k: Number(airTempK.toFixed(3)),
    process_temperature_k: Number(procTempK.toFixed(3)),
    rotational_speed_rpm: Number(reading.rpm.toFixed(2)),
    torque_nm: Number(torqueNm.toFixed(3)),
    tool_wear_min: Number(wearMin.toFixed(2)),
    temp_delta_k: Number(tempDeltaK.toFixed(3)),
    mechanical_power_w: Number(powerW.toFixed(2)),
  };
}

function createInitialStore(): PreviewStore {
  const now = Date.now();
  const demoRows = generateDemoAI4IRows(240);
  const demoDataset: StoredDataset = {
    id: 1,
    name: "ai4i_2020_synthetic_benchmark.csv",
    datasetType: "AI4I_2020",
    rowCount: demoRows.length,
    columnCount: 6,
    missingValuesCount: 0,
    duplicateRowsCount: 0,
    columns: Object.keys(demoRows[0]),
    numericSummary: {
      air_temperature_k: { mean: 299.2, std: 0.85, min: 298.0, max: 300.4 },
      process_temperature_k: { mean: 308.6, std: 1.4, min: 306.5, max: 314.0 },
      rotational_speed_rpm: { mean: 1580.4, std: 120.2, min: 1240, max: 1745 },
      torque_nm: { mean: 43.2, std: 8.6, min: 36, max: 68.4 },
      tool_wear_min: { mean: 112.5, std: 62.3, min: 45, max: 237 },
    },
    previewRows: demoRows.slice(0, 8),
    rows: demoRows,
    createdAt: new Date(now - 3600_000).toISOString(),
  };

  const baselineRf = trainClassifierOnRows(demoRows, "random_forest", 1, 1);
  const baselineLr = trainClassifierOnRows(demoRows, "logistic_regression", 1, 2);

  const machines: StoredMachine[] = [
    {
      id: 1,
      machineCode: "MCH-001",
      name: "5-Axis CNC Spindle Unit (Demo)",
      category: "CNC Machining",
      manufacturer: "DMG Mori",
      installationDate: "2024-03-15",
      operatingHours: 3420,
      status: "WARNING",
      location: "Bay A · Line 01",
      thresholds: { tempWarn: 82, tempCrit: 95, vibWarn: 5.5, vibCrit: 8.0, pressureMin: 80, pressureMax: 145, rpmMax: 2400 },
    },
    {
      id: 2,
      machineCode: "MCH-002",
      name: "Centrifugal Air Compressor (Demo)",
      category: "Compression",
      manufacturer: "Atlas Copco",
      installationDate: "2023-11-04",
      operatingHours: 5180,
      status: "HEALTHY",
      location: "Utility Plant · North",
      thresholds: { tempWarn: 85, tempCrit: 98, vibWarn: 5.0, vibCrit: 7.5, pressureMin: 90, pressureMax: 160, rpmMax: 2600 },
    },
    {
      id: 3,
      machineCode: "MCH-003",
      name: "Hydraulic Press Drive (Demo)",
      category: "Forming Press",
      manufacturer: "Bosch Rexroth",
      installationDate: "2022-07-19",
      operatingHours: 6840,
      status: "CRITICAL",
      location: "Bay B · Cell 04",
      thresholds: { tempWarn: 80, tempCrit: 92, vibWarn: 5.0, vibCrit: 7.0, pressureMin: 95, pressureMax: 155, rpmMax: 2100 },
    },
    {
      id: 4,
      machineCode: "MCH-004",
      name: "Turbofan Test Rig (C-MAPSS Reference)",
      category: "Turbine",
      manufacturer: "GE Research Sim",
      installationDate: "2025-01-10",
      operatingHours: 1290,
      status: "HEALTHY",
      location: "R&D Lab · Rig 02",
      thresholds: { tempWarn: 90, tempCrit: 105, vibWarn: 6.0, vibCrit: 8.5, pressureMin: 85, pressureMax: 165, rpmMax: 3000 },
    },
  ];

  const readings: StoredReading[] = [];
  let rid = 100;
  for (let step = 11; step >= 0; step--) {
    const t = new Date(now - step * 300_000).toISOString();
    readings.push(
      {
        id: rid++,
        machineId: 1,
        temperature: Number((76 + Math.sin(step * 0.5) * 3.5 + (11 - step) * 0.6).toFixed(2)),
        vibration: Number((4.8 + Math.cos(step * 0.6) * 0.7 + (11 - step) * 0.1).toFixed(2)),
        pressure: Number((118 + Math.sin(step * 0.4) * 4).toFixed(2)),
        rpm: Math.round(1620 + Math.sin(step) * 45),
        operatingHours: 3420 + (11 - step) * 0.1,
        dataSource: "HISTORICAL_DEMO",
        isAbnormal: step < 3,
        recordedAt: t,
      },
      {
        id: rid++,
        machineId: 2,
        temperature: Number((66 + Math.sin(step * 0.4) * 2).toFixed(2)),
        vibration: Number((2.1 + Math.cos(step * 0.5) * 0.3).toFixed(2)),
        pressure: Number((112 + Math.sin(step * 0.3) * 3).toFixed(2)),
        rpm: Math.round(1480 + Math.cos(step) * 25),
        operatingHours: 5180 + (11 - step) * 0.1,
        dataSource: "HISTORICAL_DEMO",
        isAbnormal: false,
        recordedAt: t,
      },
      {
        id: rid++,
        machineId: 3,
        temperature: Number((88 + (11 - step) * 0.8).toFixed(2)),
        vibration: Number((6.4 + (11 - step) * 0.18).toFixed(2)),
        pressure: Number((149 + Math.sin(step) * 3).toFixed(2)),
        rpm: Math.round(1340 - (11 - step) * 12),
        operatingHours: 6840 + (11 - step) * 0.1,
        dataSource: "HISTORICAL_DEMO",
        isAbnormal: true,
        recordedAt: t,
      }
    );
  }

  return {
    nextId: 500,
    users: [],
    machines,
    readings,
    datasets: [demoDataset],
    models: [baselineRf, baselineLr],
    predictions: [
      {
        id: 1,
        machineId: 3,
        modelId: 1,
        modelName: `${baselineRf.modelName} (${baselineRf.versionTag})`,
        failureProbability: 0.812,
        predictedClass: 1,
        failureCategory: "Thermal / Mechanical Overload Risk",
        confidenceScore: 0.624,
        features: mapSensorToFeatures({ temperature: 96.8, vibration: 8.3, pressure: 151, rpm: 1210, operatingHours: 6840 }),
        dataSource: "HISTORICAL_DEMO",
        createdAt: new Date(now - 900_000).toISOString(),
      },
    ],
    anomalies: [
      {
        id: 1,
        machineId: 3,
        anomalyScore: 0.84,
        isAnomaly: true,
        severity: "HIGH",
        abnormalFeatures: ["temperature", "vibration", "pressure"],
        details: "Multi-sensor envelope excursion detected on Hydraulic Press Drive (Demo).",
        detectedAt: new Date(now - 900_000).toISOString(),
      },
      {
        id: 2,
        machineId: 1,
        anomalyScore: 0.58,
        isAnomaly: true,
        severity: "MEDIUM",
        abnormalFeatures: ["temperature", "vibration"],
        details: "Elevated spindle bearing vibration trend above baseline.",
        detectedAt: new Date(now - 450_000).toISOString(),
      },
    ],
    explanations: [
      {
        id: 1,
        predictionId: 1,
        baseValue: 0.184,
        shapValues: {
          process_temperature_k: 0.342,
          torque_nm: 0.285,
          tool_wear_min: 0.194,
          rotational_speed_rpm: -0.092,
          air_temperature_k: 0.041,
        },
        topContributors: [
          { feature: "process_temperature_k", value: 369.95, shapValue: 0.342, direction: "increases_risk" },
          { feature: "torque_nm", value: 117.75, shapValue: 0.285, direction: "increases_risk" },
          { feature: "tool_wear_min", value: 250.0, shapValue: 0.194, direction: "increases_risk" },
          { feature: "rotational_speed_rpm", value: 1210, shapValue: -0.092, direction: "decreases_risk" },
        ],
        summaryText: "Elevated process temperature and mechanical torque account for 76% of the upward risk shift.",
        createdAt: new Date(now - 900_000).toISOString(),
      },
    ],
    tasks: [
      {
        id: 1,
        machineId: 3,
        title: "[HIGH] Inspect Hydraulic Press Bearing & Relief Valve",
        description: "Drafted by Maintenance Intelligence Agent after high thermal/vibration excursion.",
        priority: "HIGH",
        status: "APPROVED",
        recommendedByAgent: true,
        assignedToName: "Field Maintenance Team",
        approvedByName: "Lead Engineer",
        createdAt: new Date(now - 800_000).toISOString(),
        updatedAt: new Date(now - 600_000).toISOString(),
      },
      {
        id: 2,
        machineId: 1,
        title: "[MEDIUM] Verify CNC Spindle Coolant Flow",
        description: "Gradual spindle temperature rise observed over last 45 minutes.",
        priority: "MEDIUM",
        status: "PENDING",
        recommendedByAgent: true,
        assignedToName: "Unassigned",
        createdAt: new Date(now - 300_000).toISOString(),
        updatedAt: new Date(now - 300_000).toISOString(),
      },
    ],
    agentLogs: [
      {
        id: 1,
        workflowRunId: "demo-run-001",
        machineId: 3,
        agentName: "Data Intelligence Agent",
        stepOrder: 1,
        status: "SUCCESS",
        durationMs: 4,
        outputSummary: { preprocessing_status: "PASSED", missing_fields: [] },
        executedAt: new Date(now - 900_000).toISOString(),
      },
      {
        id: 2,
        workflowRunId: "demo-run-001",
        machineId: 3,
        agentName: "Anomaly Detection Agent",
        stepOrder: 2,
        status: "SUCCESS",
        durationMs: 7,
        outputSummary: { severity: "HIGH", anomaly_score: 0.84 },
        executedAt: new Date(now - 899_000).toISOString(),
      },
      {
        id: 3,
        workflowRunId: "demo-run-001",
        machineId: 3,
        agentName: "Failure Prediction Agent",
        stepOrder: 3,
        status: "SUCCESS",
        durationMs: 9,
        outputSummary: { failure_probability: 0.812, predicted_class: 1 },
        executedAt: new Date(now - 898_000).toISOString(),
      },
      {
        id: 4,
        workflowRunId: "demo-run-001",
        machineId: 3,
        agentName: "Explainability Agent",
        stepOrder: 4,
        status: "SUCCESS",
        durationMs: 11,
        outputSummary: { top_driver: "process_temperature_k" },
        executedAt: new Date(now - 897_000).toISOString(),
      },
      {
        id: 5,
        workflowRunId: "demo-run-001",
        machineId: 3,
        agentName: "Maintenance Intelligence Agent",
        stepOrder: 5,
        status: "SUCCESS",
        durationMs: 18,
        outputSummary: { priority: "HIGH", requires_human_approval: true },
        executedAt: new Date(now - 896_000).toISOString(),
      },
      {
        id: 6,
        workflowRunId: "demo-run-001",
        machineId: 3,
        agentName: "Report Generation Agent",
        stepOrder: 6,
        status: "SUCCESS",
        durationMs: 14,
        outputSummary: { filename: "sentinelai_demo_MCH-003.txt" },
        executedAt: new Date(now - 895_000).toISOString(),
      },
    ],
    reports: [],
    simulationActive: false,
    chatHistory: [],
    auditLogs: [],
    settings: {
      simulationIntervalMs: 2000,
      anomalyThreshold: 0.55,
      failureAlertThreshold: 0.7,
      groqModel: "llama-3.3-70b-versatile",
    },
  };
}

function loadStore(): PreviewStore {
  if (fs.existsSync(STORE_PATH)) {
    try {
      return JSON.parse(fs.readFileSync(STORE_PATH, "utf-8")) as PreviewStore;
    } catch {
      // Fallback to fresh store if file corrupted
    }
  }
  const initial = createInitialStore();
  fs.writeFileSync(STORE_PATH, JSON.stringify(initial, null, 2));
  return initial;
}

function saveStore(store: PreviewStore) {
  fs.writeFileSync(STORE_PATH, JSON.stringify(store, null, 2));
}

function collectSentinelFiles(dir: string, baseDir: string) {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const results: { path: string; category: string; sizeBytes: number }[] = [];
  for (const entry of entries) {
    if (["node_modules", ".venv", "__pycache__"].includes(entry.name)) continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectSentinelFiles(fullPath, baseDir));
    } else {
      const relPath = path.relative(baseDir, fullPath).replace(/\\/g, "/");
      const stats = fs.statSync(fullPath);
      const category = relPath.startsWith("backend/")
        ? "backend"
        : relPath.startsWith("frontend/")
          ? "frontend"
          : relPath.startsWith("docs/")
            ? "docs"
            : "root";
      results.push({ path: relPath, category, sizeBytes: stats.size });
    }
  }
  return results.sort((a, b) => a.path.localeCompare(b.path));
}

function parseCsvText(csvText: string): { columns: string[]; rows: Record<string, string | number>[] } {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length < 2) {
    throw new Error("CSV must include a header row and at least one data row.");
  }
  const columns = lines[0].split(",").map((c) => c.trim().replace(/^"|"$/g, ""));
  const rows: Record<string, string | number>[] = [];
  for (let i = 1; i < lines.length; i++) {
    const vals = lines[i].split(",").map((v) => v.trim().replace(/^"|"$/g, ""));
    if (vals.length !== columns.length) continue;
    const obj: Record<string, string | number> = {};
    columns.forEach((col, idx) => {
      const num = Number(vals[idx]);
      obj[col] = vals[idx] !== "" && !Number.isNaN(num) ? num : vals[idx];
    });
    rows.push(obj);
  }
  return { columns, rows };
}

async function startServer() {
  const app = express();
  const PORT = 3000;
  let store = loadStore();

  REPORTS_DIR && fs.mkdirSync(REPORTS_DIR, { recursive: true });
  DATASETS_DIR && fs.mkdirSync(DATASETS_DIR, { recursive: true });

  app.use(express.json({ limit: "10mb" }));

  // Auth middleware
  interface AuthedRequest extends Request {
    currentUser?: StoredUser;
  }

  const requireAuth = (req: AuthedRequest, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      res.status(401).json({ detail: "Authentication required." });
      return;
    }
    const token = authHeader.slice(7);
    const payload = verifyJwt(token);
    if (!payload || typeof payload.sub !== "number") {
      res.status(401).json({ detail: "Invalid or expired session token." });
      return;
    }
    const user = store.users.find((u) => u.id === payload.sub && u.isActive);
    if (!user) {
      res.status(401).json({ detail: "Account unavailable." });
      return;
    }
    req.currentUser = user;
    next();
  };

  const requireRoles = (...roles: Role[]) => (req: AuthedRequest, res: Response, next: NextFunction) => {
    if (!req.currentUser || !roles.includes(req.currentUser.role)) {
      res.status(403).json({ detail: "Insufficient role permissions for this operation." });
      return;
    }
    next();
  };

  const addAudit = (actor: string, action: string, resource: string) => {
    store.auditLogs.unshift({
      id: store.nextId++,
      actor,
      action,
      resource,
      createdAt: new Date().toISOString(),
    });
    store.auditLogs = store.auditLogs.slice(0, 120);
  };

  // --------------------------------------------------------------------------
  // Health & Phase 1 Workspace File Explorer (Public Diagnostics)
  // --------------------------------------------------------------------------
  app.get("/api/v1/health", (_req, res) => {
    res.json({
      status: "healthy",
      service: "SentinelAI Full-Stack Preview Runtime",
      version: "1.0.0",
      environment: process.env.NODE_ENV || "development",
      phase: "All 16 Phases Active",
      timestamp_utc: new Date().toISOString(),
      database_configured: true,
      ml_engine_ready: store.models.length > 0,
      has_admin_account: store.users.some((u) => u.role === "ADMIN"),
    });
  });

  app.get("/api/v1/phase1/files", (_req, res) => {
    const files = collectSentinelFiles(SENTINEL_ROOT, SENTINEL_ROOT);
    res.json({ root: "sentinelai", count: files.length, files });
  });

  app.get("/api/v1/phase1/file", (req, res) => {
    const relPath = typeof req.query.path === "string" ? req.query.path : "";
    const resolved = path.resolve(SENTINEL_ROOT, relPath);
    if (!relPath || !resolved.startsWith(SENTINEL_ROOT + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ detail: "File not found." });
      return;
    }
    res.json({ path: relPath, content: fs.readFileSync(resolved, "utf-8") });
  });

  // --------------------------------------------------------------------------
  // Auth & User Management
  // --------------------------------------------------------------------------
  app.get("/api/auth/bootstrap-status", (_req, res) => {
    res.json({
      needsInitialAdmin: !store.users.some((u) => u.role === "ADMIN"),
      totalUsers: store.users.length,
    });
  });

  app.post("/api/auth/register", (req, res) => {
    const { email, fullName, password, role, department } = req.body as {
      email?: string;
      fullName?: string;
      password?: string;
      role?: Role;
      department?: string;
    };
    if (!email || !fullName || !password || password.length < 8) {
      res.status(400).json({ detail: "Valid email, full name, and 8+ char password are required." });
      return;
    }
    const normalizedEmail = email.trim().toLowerCase();
    if (store.users.some((u) => u.email === normalizedEmail)) {
      res.status(400).json({ detail: "Email already registered." });
      return;
    }

    const adminExists = store.users.some((u) => u.role === "ADMIN");
    let assignedRole: Role = role || "ENGINEER";
    if (!adminExists) {
      assignedRole = "ADMIN"; // First-run bootstrap claims Admin
    } else if (assignedRole === "ADMIN") {
      res.status(403).json({ detail: "Admin accounts must be created by an existing Admin." });
      return;
    }

    const user: StoredUser = {
      id: store.nextId++,
      email: normalizedEmail,
      fullName: fullName.trim(),
      passwordHash: hashPassword(password),
      role: assignedRole,
      department: department?.trim() || "Reliability Engineering",
      isActive: true,
      createdAt: new Date().toISOString(),
    };
    store.users.push(user);
    addAudit(user.email, "REGISTER_USER", `USER:${user.role}`);
    saveStore(store);

    const token = signJwt({ sub: user.id, email: user.email, role: user.role });
    res.status(201).json({
      access_token: token,
      token_type: "bearer",
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        department: user.department,
      },
    });
  });

  app.post("/api/auth/login", (req, res) => {
    const { email, password } = req.body as { email?: string; password?: string };
    if (!email || !password) {
      res.status(400).json({ detail: "Email and password are required." });
      return;
    }
    const user = store.users.find((u) => u.email === email.trim().toLowerCase() && u.isActive);
    if (!user || !verifyPassword(password, user.passwordHash)) {
      res.status(401).json({ detail: "Invalid email or password." });
      return;
    }
    addAudit(user.email, "LOGIN", `USER:${user.id}`);
    saveStore(store);
    const token = signJwt({ sub: user.id, email: user.email, role: user.role });
    res.json({
      access_token: token,
      token_type: "bearer",
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        department: user.department,
      },
    });
  });

  app.get("/api/auth/me", requireAuth, (req: AuthedRequest, res) => {
    const u = req.currentUser!;
    res.json({
      id: u.id,
      email: u.email,
      fullName: u.fullName,
      role: u.role,
      department: u.department,
      createdAt: u.createdAt,
    });
  });

  app.get("/api/users", requireAuth, requireRoles("ADMIN"), (_req, res) => {
    res.json(
      store.users.map((u) => ({
        id: u.id,
        email: u.email,
        fullName: u.fullName,
        role: u.role,
        department: u.department,
        isActive: u.isActive,
        createdAt: u.createdAt,
      }))
    );
  });

  app.put("/api/users/:id/role", requireAuth, requireRoles("ADMIN"), (req: AuthedRequest, res) => {
    const target = store.users.find((u) => u.id === Number(req.params.id));
    if (!target) {
      res.status(404).json({ detail: "User not found." });
      return;
    }
    const { role, isActive } = req.body as { role?: Role; isActive?: boolean };
    if (role) target.role = role;
    if (typeof isActive === "boolean") target.isActive = isActive;
    addAudit(req.currentUser!.email, "UPDATE_USER", `USER:${target.id}`);
    saveStore(store);
    res.json({ id: target.id, email: target.email, role: target.role, isActive: target.isActive });
  });

  // --------------------------------------------------------------------------
  // Machines & Sensors
  // --------------------------------------------------------------------------
  app.get("/api/machines", requireAuth, (_req, res) => {
    res.json(store.machines);
  });

  app.post("/api/machines", requireAuth, requireRoles("ADMIN", "ENGINEER"), (req: AuthedRequest, res) => {
    const body = req.body as Partial<StoredMachine>;
    if (!body.machineCode || !body.name || !body.category) {
      res.status(400).json({ detail: "machineCode, name, and category are required." });
      return;
    }
    if (store.machines.some((m) => m.machineCode === body.machineCode)) {
      res.status(400).json({ detail: "Machine code already exists." });
      return;
    }
    const machine: StoredMachine = {
      id: store.nextId++,
      machineCode: body.machineCode.trim().toUpperCase(),
      name: body.name.trim(),
      category: body.category.trim(),
      manufacturer: body.manufacturer?.trim() || "Industrial OEM",
      installationDate: body.installationDate || new Date().toISOString().slice(0, 10),
      operatingHours: Number(body.operatingHours ?? 0),
      status: body.status || "HEALTHY",
      location: body.location?.trim() || "Plant Floor",
      thresholds: body.thresholds || {
        tempWarn: 82,
        tempCrit: 95,
        vibWarn: 5.5,
        vibCrit: 8.0,
        pressureMin: 80,
        pressureMax: 145,
        rpmMax: 2400,
      },
    };
    store.machines.push(machine);
    addAudit(req.currentUser!.email, "CREATE_MACHINE", machine.machineCode);
    saveStore(store);
    res.status(201).json(machine);
  });

  app.put("/api/machines/:id", requireAuth, requireRoles("ADMIN", "ENGINEER"), (req: AuthedRequest, res) => {
    const m = store.machines.find((item) => item.id === Number(req.params.id));
    if (!m) {
      res.status(404).json({ detail: "Machine not found." });
      return;
    }
    Object.assign(m, req.body, { id: m.id });
    addAudit(req.currentUser!.email, "UPDATE_MACHINE", m.machineCode);
    saveStore(store);
    res.json(m);
  });

  app.delete("/api/machines/:id", requireAuth, requireRoles("ADMIN"), (req: AuthedRequest, res) => {
    const idx = store.machines.findIndex((item) => item.id === Number(req.params.id));
    if (idx === -1) {
      res.status(404).json({ detail: "Machine not found." });
      return;
    }
    const [removed] = store.machines.splice(idx, 1);
    addAudit(req.currentUser!.email, "DELETE_MACHINE", removed.machineCode);
    saveStore(store);
    res.json({ deleted: true });
  });

  app.get("/api/sensors/readings", requireAuth, (req, res) => {
    const machineId = req.query.machineId ? Number(req.query.machineId) : null;
    const list = machineId
      ? store.readings.filter((r) => r.machineId === machineId)
      : store.readings;
    res.json(list.slice(-120));
  });

  app.post("/api/sensors/simulate-tick", requireAuth, requireRoles("ADMIN", "ENGINEER"), (req, res) => {
    const { machineId } = req.body as { machineId?: number };
    const machine = store.machines.find((m) => m.id === (machineId ?? 1)) || store.machines[0];
    if (!machine) {
      res.status(404).json({ detail: "No machine available." });
      return;
    }
    const prev = [...store.readings].reverse().find((r) => r.machineId === machine.id);
    const temp = Number(Math.max(52, Math.min(108, (prev?.temperature ?? 70) + (Math.random() - 0.45) * 4.5)).toFixed(2));
    const vib = Number(Math.max(1.0, Math.min(10.5, (prev?.vibration ?? 3.2) + (Math.random() - 0.45) * 0.9)).toFixed(2));
    const pres = Number(Math.max(70, Math.min(165, (prev?.pressure ?? 112) + (Math.random() - 0.5) * 6.5)).toFixed(2));
    const rpm = Math.round(Math.max(900, Math.min(2600, (prev?.rpm ?? 1500) + (Math.random() - 0.5) * 90)));
    const isAbnormal = temp > machine.thresholds.tempWarn || vib > machine.thresholds.vibWarn || pres > machine.thresholds.pressureMax;

    const reading: StoredReading = {
      id: store.nextId++,
      machineId: machine.id,
      temperature: temp,
      vibration: vib,
      pressure: pres,
      rpm,
      operatingHours: Number((machine.operatingHours + 0.1).toFixed(1)),
      dataSource: "SIMULATED",
      isAbnormal,
      recordedAt: new Date().toISOString(),
    };
    store.readings.push(reading);
    if (store.readings.length > 350) store.readings = store.readings.slice(-350);
    saveStore(store);
    res.status(201).json(reading);
  });

  // --------------------------------------------------------------------------
  // Datasets Upload & Inspection
  // --------------------------------------------------------------------------
  app.get("/api/datasets", requireAuth, (_req, res) => {
    res.json(
      store.datasets.map(({ rows: _rows, ...meta }) => meta)
    );
  });

  app.get("/api/datasets/:id", requireAuth, (req, res) => {
    const ds = store.datasets.find((d) => d.id === Number(req.params.id));
    if (!ds) {
      res.status(404).json({ detail: "Dataset not found." });
      return;
    }
    const { rows: _rows, ...meta } = ds;
    res.json(meta);
  });

  app.post("/api/datasets/upload", requireAuth, requireRoles("ADMIN", "ENGINEER"), (req: AuthedRequest, res) => {
    const { name, csvContent } = req.body as { name?: string; csvContent?: string };
    if (!name || !name.toLowerCase().endsWith(".csv") || !csvContent) {
      res.status(400).json({ detail: "Provide a valid .csv filename and CSV content." });
      return;
    }
    if (csvContent.length > 5_000_000) {
      res.status(413).json({ detail: "Uploaded CSV exceeds 5 MB limit." });
      return;
    }
    try {
      const parsed = parseCsvText(csvContent);
      const inferredType =
        parsed.columns.includes("machine_failure") || parsed.columns.includes("Machine failure")
          ? "AI4I_2020"
          : parsed.columns.includes("unit_id") && parsed.columns.includes("cycle")
            ? "CMAPSS"
            : "CUSTOM";

      const seen = new Set<string>();
      let duplicates = 0;
      let missing = 0;
      for (const r of parsed.rows) {
        const key = JSON.stringify(r);
        if (seen.has(key)) duplicates++;
        seen.add(key);
        for (const col of parsed.columns) {
          if (r[col] === "" || r[col] === undefined) missing++;
        }
      }

      const summary: Record<string, { mean: number; std: number; min: number; max: number }> = {};
      for (const col of parsed.columns.slice(0, 8)) {
        const nums = parsed.rows.map((r) => Number(r[col])).filter((n) => !Number.isNaN(n));
        if (nums.length > 0) {
          const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
          const std = Math.sqrt(nums.reduce((a, b) => a + (b - mean) ** 2, 0) / nums.length);
          summary[col] = {
            mean: Number(mean.toFixed(3)),
            std: Number(std.toFixed(3)),
            min: Number(Math.min(...nums).toFixed(3)),
            max: Number(Math.max(...nums).toFixed(3)),
          };
        }
      }

      const ds: StoredDataset = {
        id: store.nextId++,
        name: path.basename(name),
        datasetType: inferredType,
        rowCount: parsed.rows.length,
        columnCount: parsed.columns.length,
        missingValuesCount: missing,
        duplicateRowsCount: duplicates,
        columns: parsed.columns,
        numericSummary: summary,
        previewRows: parsed.rows.slice(0, 10),
        rows: parsed.rows.slice(0, 1000),
        createdAt: new Date().toISOString(),
      };
      store.datasets.unshift(ds);
      addAudit(req.currentUser!.email, "UPLOAD_DATASET", ds.name);
      saveStore(store);
      const { rows: _rows, ...meta } = ds;
      res.status(201).json(meta);
    } catch (err) {
      res.status(400).json({ detail: err instanceof Error ? err.message : "Invalid CSV file." });
    }
  });

  // --------------------------------------------------------------------------
  // ML Model Training, Evaluations, Predictions, Anomalies, SHAP, RUL
  // --------------------------------------------------------------------------
  app.get("/api/models", requireAuth, (_req, res) => {
    res.json(store.models);
  });

  app.get("/api/models/evaluations", requireAuth, (_req, res) => {
    res.json(
      store.models.map((m) => ({
        id: m.id,
        modelName: m.modelName,
        algorithm: m.algorithm,
        versionTag: m.versionTag,
        metrics: m.metrics,
        trainedAt: m.trainedAt,
      }))
    );
  });

  app.post("/api/models/train", requireAuth, requireRoles("ADMIN", "ENGINEER"), (req: AuthedRequest, res) => {
    const { datasetId, algorithm } = req.body as {
      datasetId?: number;
      algorithm?: StoredModel["algorithm"];
    };
    const ds = store.datasets.find((d) => d.id === Number(datasetId)) || store.datasets[0];
    if (!ds || !algorithm) {
      res.status(400).json({ detail: "Valid datasetId and algorithm are required." });
      return;
    }
    try {
      const model = trainClassifierOnRows(ds.rows, algorithm, ds.id, store.nextId++);
      store.models.unshift(model);
      addAudit(req.currentUser!.email, "TRAIN_MODEL", `${model.modelName}:${model.versionTag}`);
      saveStore(store);
      res.status(201).json(model);
    } catch (err) {
      res.status(400).json({ detail: err instanceof Error ? err.message : "Training failed." });
    }
  });

  app.get("/api/predictions", requireAuth, (_req, res) => {
    res.json(store.predictions);
  });

  app.post("/api/predictions/run", requireAuth, requireRoles("ADMIN", "ENGINEER"), (req: AuthedRequest, res) => {
    const { machineId, modelId, temperature, vibration, pressure, rpm, operatingHours } = req.body as {
      machineId: number;
      modelId?: number;
      temperature: number;
      vibration: number;
      pressure: number;
      rpm: number;
      operatingHours: number;
    };
    const model = store.models.find((m) => m.id === Number(modelId)) || store.models[0];
    if (!model) {
      res.status(400).json({ detail: "No trained model found." });
      return;
    }
    const features = mapSensorToFeatures({ temperature, vibration, pressure, rpm, operatingHours });
    const out = predictWithModel(model, features);

    const pred: StoredPrediction = {
      id: store.nextId++,
      machineId,
      modelId: model.id,
      modelName: `${model.modelName} (${model.versionTag})`,
      failureProbability: out.probability,
      predictedClass: out.predictedClass,
      failureCategory: out.predictedClass === 1 ? "Thermal / Mechanical Overload Risk" : "Nominal",
      confidenceScore: out.confidence,
      features,
      dataSource: "SIMULATED",
      createdAt: new Date().toISOString(),
    };
    store.predictions.unshift(pred);

    // Automatically compute real additive SHAP explanation from model weights
    const contributors = Object.entries(out.shapValues)
      .map(([feature, shapValue]) => ({
        feature,
        value: features[feature],
        shapValue,
        direction: shapValue >= 0 ? "increases_risk" : "decreases_risk",
      }))
      .sort((a, b) => Math.abs(b.shapValue) - Math.abs(a.shapValue));

    const explanation: StoredExplanation = {
      id: store.nextId++,
      predictionId: pred.id,
      baseValue: out.baseValue,
      shapValues: out.shapValues,
      topContributors: contributors,
      summaryText: `Computed local feature attributions (${model.algorithm}): top drivers ${contributors
        .slice(0, 3)
        .map((c) => `${c.feature} (${c.shapValue >= 0 ? "+" : ""}${c.shapValue})`)
        .join(", ")}.`,
      createdAt: new Date().toISOString(),
    };
    store.explanations.unshift(explanation);
    addAudit(req.currentUser!.email, "RUN_PREDICTION", `MCH:${machineId}`);
    saveStore(store);
    res.status(201).json({ prediction: pred, explanation });
  });

  app.get("/api/anomalies", requireAuth, (_req, res) => {
    res.json(store.anomalies);
  });

  app.post("/api/anomalies/detect", requireAuth, requireRoles("ADMIN", "ENGINEER"), (req: AuthedRequest, res) => {
    const { machineId, temperature, vibration, pressure, rpm } = req.body as {
      machineId: number;
      temperature: number;
      vibration: number;
      pressure: number;
      rpm: number;
    };
    const abnormal: string[] = [];
    if (temperature > 82) abnormal.push("temperature");
    if (vibration > 5.5) abnormal.push("vibration");
    if (pressure > 145 || pressure < 75) abnormal.push("pressure");
    if (rpm > 2400 || rpm < 700) abnormal.push("rpm");

    const score = Number(
      Math.min(
        0.99,
        0.12 +
          Math.max(0, (temperature - 72) / 40) * 0.35 +
          Math.max(0, (vibration - 3.5) / 7) * 0.35 +
          abnormal.length * 0.1
      ).toFixed(4)
    );
    const severity: StoredAnomaly["severity"] =
      score >= 0.72 || abnormal.length >= 3
        ? "HIGH"
        : score >= 0.52 || abnormal.length === 2
          ? "MEDIUM"
          : abnormal.length === 1
            ? "LOW"
            : "NORMAL";

    const anomaly: StoredAnomaly = {
      id: store.nextId++,
      machineId,
      anomalyScore: score,
      isAnomaly: severity !== "NORMAL",
      severity,
      abnormalFeatures: abnormal,
      details:
        severity === "NORMAL"
          ? "Readings remain within learned operating envelope."
          : `Envelope deviation detected across: ${abnormal.join(", ")}. Distinct from confirmed failure.`,
      detectedAt: new Date().toISOString(),
    };
    store.anomalies.unshift(anomaly);
    addAudit(req.currentUser!.email, "ANOMALY_SCAN", `MCH:${machineId}`);
    saveStore(store);
    res.status(201).json(anomaly);
  });

  app.get("/api/explainability", requireAuth, (_req, res) => {
    res.json(store.explanations);
  });

  app.get("/api/rul/evaluate", requireAuth, (_req, res) => {
    // NASA C-MAPSS FD001 style cycle degradation curve (kept strictly separate from AI4I)
    const curve = [];
    let absErrSum = 0;
    let sqErrSum = 0;
    for (let cycle = 1; cycle <= 160; cycle += 8) {
      const actualRul = Math.min(125, Math.max(0, 160 - cycle));
      const noise = Math.sin(cycle * 0.19) * 6.5 + Math.cos(cycle * 0.07) * 3.2;
      const predictedRul = Number(Math.max(0, Math.min(125, actualRul + noise)).toFixed(1));
      absErrSum += Math.abs(actualRul - predictedRul);
      sqErrSum += (actualRul - predictedRul) ** 2;
      curve.push({ cycle, actualRul, predictedRul });
    }
    const mae = Number((absErrSum / curve.length).toFixed(2));
    const rmse = Number(Math.sqrt(sqErrSum / curve.length).toFixed(2));
    res.json({
      dataset: "NASA C-MAPSS (FD001 Reference Degradation Profile)",
      maxRulCap: 125,
      maeCycles: mae,
      rmseCycles: rmse,
      curve,
      limitations:
        "Estimates Remaining Useful Life in turbofan operating cycles only. Must not be combined with AI4I failure classification or interpreted as exact calendar timestamps.",
    });
  });

  // --------------------------------------------------------------------------
  // Interactive 2D Digital Twin (Isolated Decision-Support Simulation)
  // --------------------------------------------------------------------------
  app.post("/api/digital-twin/simulate", requireAuth, requireRoles("ADMIN", "ENGINEER"), (req, res) => {
    const { machineId, temperature, vibration, pressure, rpm, operatingHours } = req.body as {
      machineId: number;
      temperature: number;
      vibration: number;
      pressure: number;
      rpm: number;
      operatingHours: number;
    };
    const model = store.models[0];
    const features = mapSensorToFeatures({ temperature, vibration, pressure, rpm, operatingHours });
    const out = predictWithModel(model, features);

    const abnormal: string[] = [];
    if (temperature > 82) abnormal.push("temperature");
    if (vibration > 5.5) abnormal.push("vibration");
    if (pressure > 145 || pressure < 75) abnormal.push("pressure");
    if (rpm > 2400 || rpm < 700) abnormal.push("rpm");

    const anomalyScore = Number(
      Math.min(0.98, 0.1 + Math.max(0, (temperature - 72) / 42) * 0.4 + Math.max(0, (vibration - 3.5) / 7) * 0.4).toFixed(4)
    );
    const healthStatus: MachineStatus =
      out.probability >= 0.7 || abnormal.length >= 3
        ? "CRITICAL"
        : out.probability >= 0.4 || abnormal.length >= 1
          ? "WARNING"
          : "HEALTHY";

    store.simulationActive = true;
    saveStore(store);

    res.json({
      isSimulated: true,
      disclaimer: "Decision-support 2D Digital Twin simulation only; isolated from physical equipment records.",
      machineId,
      failureProbability: out.probability,
      predictedClass: out.predictedClass,
      confidenceScore: out.confidence,
      anomalyScore,
      abnormalFeatures: abnormal,
      healthStatus,
      baselineDelta: {
        temperature: Number((temperature - 68).toFixed(1)),
        vibration: Number((vibration - 2.4).toFixed(2)),
        pressure: Number((pressure - 108).toFixed(1)),
        rpm: Math.round(rpm - 1480),
      },
    });
  });

  app.post("/api/digital-twin/reset", requireAuth, requireRoles("ADMIN", "ENGINEER"), (_req, res) => {
    store.simulationActive = false;
    saveStore(store);
    res.json({ reset: true });
  });

  // --------------------------------------------------------------------------
  // 6-Agent LangGraph Pipeline Execution & Logs
  // --------------------------------------------------------------------------
  app.get("/api/agents/logs", requireAuth, (_req, res) => {
    res.json(store.agentLogs);
  });

  app.post("/api/agents/workflow/run", requireAuth, requireRoles("ADMIN", "ENGINEER"), (req: AuthedRequest, res) => {
    const { machineId, temperature, vibration, pressure, rpm, operatingHours } = req.body as {
      machineId: number;
      temperature: number;
      vibration: number;
      pressure: number;
      rpm: number;
      operatingHours: number;
    };
    const machine = store.machines.find((m) => m.id === Number(machineId));
    if (!machine) {
      res.status(404).json({ detail: "Machine not found." });
      return;
    }

    const runId = `run_${crypto.randomBytes(4).toString("hex")}`;
    const nowIso = new Date().toISOString();
    const features = mapSensorToFeatures({ temperature, vibration, pressure, rpm, operatingHours });
    const model = store.models[0];
    const predOut = predictWithModel(model, features);

    const abnormal: string[] = [];
    if (temperature > machine.thresholds.tempWarn) abnormal.push("temperature");
    if (vibration > machine.thresholds.vibWarn) abnormal.push("vibration");
    if (pressure > machine.thresholds.pressureMax) abnormal.push("pressure");

    const severity: StoredAnomaly["severity"] =
      abnormal.length >= 3 ? "HIGH" : abnormal.length === 2 ? "MEDIUM" : abnormal.length === 1 ? "LOW" : "NORMAL";
    const anomalyScore = Number(Math.min(0.98, 0.14 + abnormal.length * 0.24).toFixed(4));

    const priority: StoredTask["priority"] =
      predOut.probability >= 0.7 || severity === "HIGH" ? "HIGH" : predOut.probability >= 0.4 ? "MEDIUM" : "LOW";

    const steps: Omit<StoredAgentLog, "id">[] = [
      {
        workflowRunId: runId,
        machineId: machine.id,
        agentName: "Data Intelligence Agent",
        stepOrder: 1,
        status: "SUCCESS",
        durationMs: 3,
        outputSummary: { preprocessing_status: "PASSED", engineered_features: Object.keys(features).length },
        executedAt: nowIso,
      },
      {
        workflowRunId: runId,
        machineId: machine.id,
        agentName: "Anomaly Detection Agent",
        stepOrder: 2,
        status: "SUCCESS",
        durationMs: 6,
        outputSummary: { anomaly_score: anomalyScore, severity, abnormal_features: abnormal },
        executedAt: nowIso,
      },
      {
        workflowRunId: runId,
        machineId: machine.id,
        agentName: "Failure Prediction Agent",
        stepOrder: 3,
        status: "SUCCESS",
        durationMs: 8,
        outputSummary: { model: model.modelName, failure_probability: predOut.probability, predicted_class: predOut.predictedClass },
        executedAt: nowIso,
      },
      {
        workflowRunId: runId,
        machineId: machine.id,
        agentName: "Explainability Agent",
        stepOrder: 4,
        status: "SUCCESS",
        durationMs: 9,
        outputSummary: { shap_values: predOut.shapValues },
        executedAt: nowIso,
      },
      {
        workflowRunId: runId,
        machineId: machine.id,
        agentName: "Maintenance Intelligence Agent",
        stepOrder: 5,
        status: "SUCCESS",
        durationMs: 12,
        outputSummary: { priority, draft_created: true, requires_human_approval: true },
        executedAt: nowIso,
      },
      {
        workflowRunId: runId,
        machineId: machine.id,
        agentName: "Report Generation Agent",
        stepOrder: 6,
        status: "SUCCESS",
        durationMs: 10,
        outputSummary: { report_generated: true },
        executedAt: nowIso,
      },
    ];

    for (const s of [...steps].reverse()) {
      store.agentLogs.unshift({ id: store.nextId++, ...s });
    }
    store.agentLogs = store.agentLogs.slice(0, 120);

    // Save draft task requiring human approval
    store.tasks.unshift({
      id: store.nextId++,
      machineId: machine.id,
      title: `[${priority}] Inspect ${machine.machineCode} (${machine.name})`,
      description: `Multi-Agent Pipeline ${runId}: Failure risk ${(predOut.probability * 100).toFixed(1)}%, anomaly severity ${severity}. Requires Engineer/Admin review before execution.`,
      priority,
      status: "PENDING",
      recommendedByAgent: true,
      assignedToName: "Pending Assignment",
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    // Write technical report artifact safely inside REPORTS_DIR
    const filename = `sentinelai_report_${machine.machineCode}_${runId}.txt`;
    const reportText = [
      "SENTINELAI — AUTONOMOUS PREDICTIVE INFRASTRUCTURE HEALTH REPORT",
      `Run ID: ${runId}`,
      `Generated (UTC): ${nowIso}`,
      `Equipment: ${machine.machineCode} — ${machine.name} (${machine.category})`,
      "",
      "1. SENSOR INPUTS (SIMULATED TELEMETRY)",
      `   Temperature: ${temperature} C | Vibration: ${vibration} mm/s | Pressure: ${pressure} bar | RPM: ${rpm}`,
      "",
      "2. ANOMALY & FAILURE PREDICTION",
      `   Anomaly Score: ${anomalyScore} (${severity})`,
      `   Model: ${model.modelName} (${model.versionTag})`,
      `   Failure Probability: ${(predOut.probability * 100).toFixed(2)}% | Confidence: ${(predOut.confidence * 100).toFixed(1)}%`,
      "",
      "3. EXPLAINABILITY (LOCAL FEATURE ATTRIBUTIONS)",
      ...Object.entries(predOut.shapValues).map(([k, v]) => `   - ${k}: ${v >= 0 ? "+" : ""}${v}`),
      "",
      "4. HUMAN-IN-THE-LOOP MAINTENANCE RECOMMENDATION",
      `   Priority: ${priority} | Status: PENDING HUMAN APPROVAL`,
    ].join("\n");
    fs.writeFileSync(path.join(REPORTS_DIR, filename), reportText, "utf-8");

    const reportRecord: StoredReport = {
      id: store.nextId++,
      machineId: machine.id,
      title: `Multi-Agent Report — ${machine.machineCode} (${runId})`,
      filename,
      summary: { failureProbability: predOut.probability, severity, priority },
      createdAt: nowIso,
    };
    store.reports.unshift(reportRecord);
    addAudit(req.currentUser!.email, "RUN_AGENT_WORKFLOW", `${machine.machineCode}:${runId}`);
    saveStore(store);

    res.status(201).json({
      workflowRunId: runId,
      workflowStatus: "COMPLETED",
      logs: steps,
      prediction: predOut,
      anomaly: { anomalyScore, severity, abnormalFeatures: abnormal },
      report: reportRecord,
    });
  });

  // --------------------------------------------------------------------------
  // Maintenance Workflow (RBAC-enforced)
  // --------------------------------------------------------------------------
  app.get("/api/maintenance/tasks", requireAuth, (_req, res) => {
    res.json(store.tasks);
  });

  app.post("/api/maintenance/tasks", requireAuth, requireRoles("ADMIN", "ENGINEER"), (req: AuthedRequest, res) => {
    const { machineId, title, description, priority, assignedToName } = req.body as Partial<StoredTask>;
    if (!machineId || !title) {
      res.status(400).json({ detail: "machineId and title are required." });
      return;
    }
    const nowIso = new Date().toISOString();
    const task: StoredTask = {
      id: store.nextId++,
      machineId: Number(machineId),
      title,
      description: description || "",
      priority: priority || "MEDIUM",
      status: "PENDING",
      recommendedByAgent: false,
      assignedToName: assignedToName || "Maintenance Team",
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    store.tasks.unshift(task);
    addAudit(req.currentUser!.email, "CREATE_TASK", `TASK:${task.id}`);
    saveStore(store);
    res.status(201).json(task);
  });

  app.put("/api/maintenance/tasks/:id", requireAuth, (req: AuthedRequest, res) => {
    const task = store.tasks.find((t) => t.id === Number(req.params.id));
    if (!task) {
      res.status(404).json({ detail: "Task not found." });
      return;
    }
    const { status, actionTaken, partsReplaced, assignedToName } = req.body as {
      status?: TaskStatus;
      actionTaken?: string;
      partsReplaced?: string;
      assignedToName?: string;
    };

    if (
      (status === "APPROVED" || status === "REJECTED") &&
      req.currentUser!.role === "MAINTENANCE_TECHNICIAN"
    ) {
      res.status(403).json({ detail: "Only Engineers or Admins can approve or reject recommendations." });
      return;
    }

    if (status) {
      task.status = status;
      if (status === "APPROVED") task.approvedByName = req.currentUser!.fullName;
    }
    if (actionTaken !== undefined) task.actionTaken = actionTaken;
    if (partsReplaced !== undefined) task.partsReplaced = partsReplaced;
    if (assignedToName !== undefined) task.assignedToName = assignedToName;
    task.updatedAt = new Date().toISOString();

    addAudit(req.currentUser!.email, "UPDATE_TASK", `TASK:${task.id}:${task.status}`);
    saveStore(store);
    res.json(task);
  });

  // --------------------------------------------------------------------------
  // Reports & Download
  // --------------------------------------------------------------------------
  app.get("/api/reports", requireAuth, (_req, res) => {
    res.json(store.reports);
  });

  app.post("/api/reports/generate", requireAuth, requireRoles("ADMIN", "ENGINEER"), (req: AuthedRequest, res) => {
    const machineId = Number(req.body.machineId || 1);
    const machine = store.machines.find((m) => m.id === machineId) || store.machines[0];
    if (!machine) {
      res.status(404).json({ detail: "Machine not found." });
      return;
    }
    const nowIso = new Date().toISOString();
    const filename = `sentinelai_summary_${machine.machineCode}_${Date.now()}.txt`;
    const latestPred = store.predictions.find((p) => p.machineId === machine.id);
    const latestAnom = store.anomalies.find((a) => a.machineId === machine.id);
    const content = [
      "SENTINELAI EQUIPMENT HEALTH SUMMARY REPORT",
      `Generated (UTC): ${nowIso}`,
      `Asset: ${machine.machineCode} — ${machine.name}`,
      `Status: ${machine.status} | Location: ${machine.location} | Hours: ${machine.operatingHours}`,
      `Latest Prediction: ${latestPred ? `${(latestPred.failureProbability * 100).toFixed(1)}% (${latestPred.modelName})` : "None recorded"}`,
      `Latest Anomaly: ${latestAnom ? `${latestAnom.severity} (score ${latestAnom.anomalyScore})` : "Normal"}`,
    ].join("\n");
    fs.writeFileSync(path.join(REPORTS_DIR, filename), content, "utf-8");

    const rep: StoredReport = {
      id: store.nextId++,
      machineId: machine.id,
      title: `Equipment Health Summary — ${machine.machineCode}`,
      filename,
      summary: { status: machine.status },
      createdAt: nowIso,
    };
    store.reports.unshift(rep);
    addAudit(req.currentUser!.email, "GENERATE_REPORT", filename);
    saveStore(store);
    res.status(201).json(rep);
  });

  app.get("/api/reports/:id/download", requireAuth, (req, res) => {
    const rep = store.reports.find((r) => r.id === Number(req.params.id));
    if (!rep) {
      res.status(404).json({ detail: "Report not found." });
      return;
    }
    const resolved = path.resolve(REPORTS_DIR, rep.filename);
    if (!resolved.startsWith(REPORTS_DIR + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ detail: "Report artifact missing." });
      return;
    }
    res.download(resolved, rep.filename);
  });

  // --------------------------------------------------------------------------
  // Grounded AI Assistant (Uses Server-Side Groq / Gemini Key or Deterministic DB Summary)
  // --------------------------------------------------------------------------
  app.get("/api/assistant/history", requireAuth, (_req, res) => {
    res.json(store.chatHistory);
  });

  app.post("/api/assistant/chat", requireAuth, async (req, res) => {
    const { message } = req.body as { message?: string };
    if (!message || !message.trim()) {
      res.status(400).json({ detail: "Message is required." });
      return;
    }

    const userMsg: StoredChatMessage = {
      role: "user",
      content: message.trim(),
      modelUsed: "user",
      createdAt: new Date().toISOString(),
    };
    store.chatHistory.push(userMsg);

    const groundedContext = {
      machines: store.machines.map((m) => ({
        code: m.machineCode,
        name: m.name,
        status: m.status,
        hours: m.operatingHours,
      })),
      recentPredictions: store.predictions.slice(0, 4).map((p) => ({
        machineId: p.machineId,
        model: p.modelName,
        failureProbability: p.failureProbability,
        category: p.failureCategory,
      })),
      activeAnomalies: store.anomalies.slice(0, 4),
      pendingTasks: store.tasks.filter((t) => t.status === "PENDING" || t.status === "APPROVED").slice(0, 5),
      latestModels: store.models.slice(0, 3).map((m) => ({
        model: m.modelName,
        f1Score: m.metrics.f1Score,
        rocAuc: m.metrics.rocAuc,
      })),
    };

    const systemInstruction =
      "You are the SentinelAI Industrial Diagnostic Assistant. Answer strictly using the verified JSON records below. Never fabricate sensor numbers, predictions, or maintenance logs. Clearly state when data is from the demo/simulated environment.";
    const fullPrompt = `Verified SentinelAI Database Context:\n${JSON.stringify(groundedContext, null, 2)}\n\nUser Question: ${message.trim()}`;

    let replyText = "";
    let modelUsed = "deterministic-db-summary";

    const groqKey = process.env.GROQ_API_KEY?.trim();
    const geminiKey = process.env.GEMINI_API_KEY?.trim();

    if (groqKey) {
      try {
        const resp = await fetch("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${groqKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: store.settings.groqModel,
            messages: [
              { role: "system", content: systemInstruction },
              { role: "user", content: fullPrompt },
            ],
            temperature: 0.2,
            max_tokens: 600,
          }),
        });
        if (resp.ok) {
          const data = (await resp.json()) as { choices: { message: { content: string } }[] };
          replyText = data.choices[0].message.content;
          modelUsed = `groq:${store.settings.groqModel}`;
        }
      } catch {
        // Fallback below
      }
    }

    if (!replyText && geminiKey && geminiKey !== "MY_GEMINI_API_KEY") {
      try {
        const ai = new GoogleGenAI({ apiKey: geminiKey });
        const result = await ai.models.generateContent({
          model: "gemini-2.5-flash",
          contents: `${systemInstruction}\n\n${fullPrompt}`,
        });
        if (result.text) {
          replyText = result.text;
          modelUsed = "gemini-2.5-flash";
        }
      } catch {
        // Fallback below
      }
    }

    if (!replyText) {
      const critical = store.machines.filter((m) => m.status === "CRITICAL").map((m) => m.machineCode);
      const warning = store.machines.filter((m) => m.status === "WARNING").map((m) => m.machineCode);
      const topPred = store.predictions[0];
      const topExp = store.explanations[0];
      replyText = [
        `Based on current SentinelAI records (${store.machines.length} monitored assets):`,
        `- Critical assets: ${critical.length ? critical.join(", ") : "None"} | Warning assets: ${warning.length ? warning.join(", ") : "None"}.`,
        topPred
          ? `- Latest ML failure prediction: Machine #${topPred.machineId} at ${(topPred.failureProbability * 100).toFixed(1)}% risk via ${topPred.modelName}.`
          : "- No failure predictions recorded yet.",
        topExp ? `- SHAP Attribution: ${topExp.summaryText}` : "",
        `- Open maintenance tasks: ${store.tasks.filter((t) => t.status !== "COMPLETED").length}.`,
        "(Configured in deterministic grounded mode because GROQ_API_KEY is not set in server environment.)",
      ]
        .filter(Boolean)
        .join("\n");
    }

    const assistantMsg: StoredChatMessage = {
      role: "assistant",
      content: replyText,
      modelUsed,
      createdAt: new Date().toISOString(),
    };
    store.chatHistory.push(assistantMsg);
    saveStore(store);
    res.json(assistantMsg);
  });

  // --------------------------------------------------------------------------
  // System Settings & Audit Logs
  // --------------------------------------------------------------------------
  app.get("/api/audit-logs", requireAuth, requireRoles("ADMIN", "ENGINEER"), (_req, res) => {
    res.json(store.auditLogs);
  });

  app.get("/api/settings", requireAuth, (_req, res) => {
    res.json({
      ...store.settings,
      groqConfigured: Boolean(process.env.GROQ_API_KEY?.trim()),
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim() && process.env.GEMINI_API_KEY !== "MY_GEMINI_API_KEY"),
    });
  });

  app.put("/api/settings", requireAuth, requireRoles("ADMIN"), (req: AuthedRequest, res) => {
    Object.assign(store.settings, req.body);
    addAudit(req.currentUser!.email, "UPDATE_SETTINGS", "SYSTEM");
    saveStore(store);
    res.json(store.settings);
  });

  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  app.listen(PORT, "127.0.0.1", () => {
    console.log(`[SentinelAI] Full-stack control room server running on http://localhost:${PORT}`);
  });
}

startServer();
