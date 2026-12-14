import axios from "axios";

const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || "http://127.0.0.1:8000";

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 15000,
  headers: {
    "Content-Type": "application/json",
  },
});

export function setAuthHeader(token) {
  if (token) {
    apiClient.defaults.headers.common.Authorization = `Bearer ${token}`;
  } else {
    delete apiClient.defaults.headers.common.Authorization;
  }
}

export const checkBackendHealth = async () => {
  const startedAt = performance.now();
  const res = await apiClient.get("/api/v1/health");
  return {
    data: res.data,
    status: res.status,
    latencyMs: Math.round(performance.now() - startedAt),
    baseUrl: API_BASE_URL,
  };
};

export const getSystemInfo = async () => (await apiClient.get("/api/v1/system/info")).data;
export const loginUser = async (payload) => (await apiClient.post("/api/auth/login", payload)).data;
export const registerUser = async (payload) => (await apiClient.post("/api/auth/register", payload)).data;
export const listMachines = async () => (await apiClient.get("/api/machines")).data;
export const runPrediction = async (payload) => (await apiClient.post("/api/predictions/run", payload)).data;
export const simulateDigitalTwin = async (payload) => (await apiClient.post("/api/digital-twin/simulate", payload)).data;
export const runAgentWorkflow = async (payload) => (await apiClient.post("/api/agents/workflow/run", payload)).data;
