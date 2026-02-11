import { API_BASE_URL } from "../../constants";
import type {
  AssetMetadata,
  Plan,
  ProductAnalysisReport,
  UnifiedProfile,
} from "../../types";

export type BackendMode = "local" | "shadow" | "backend";

export interface BackendConfig {
  mode: BackendMode;
  baseUrl: string;
  timeoutMs: number;
}

export interface BackendCallOptions {
  method?: "POST" | "GET";
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface BackendAnalyzeAssetRequest {
  fileIndex: number;
  imageDataUri: string;
  modelOverride?: string;
}

export interface BackendAnalyzeAllAssetsRequest {
  productName?: string;
  images: Array<{
    fileIndex: number;
    imageDataUri: string;
    name?: string;
  }>;
  options?: { textContaminationIndices?: number[] };
}

export interface BackendAnalyzeProductPlanRequest {
  productName: string;
  assets: AssetMetadata[];
  sensingReport?: ProductAnalysisReport | null;
  unifiedProfile?: UnifiedProfile | null;
  productDescKo?: string;
}

export interface BackendAnalyzeProductSensingRequest {
  productName: string;
  assets: AssetMetadata[];
}

export interface BackendAnalyzeReferenceStyleRequest {
  text?: string;
  urls?: string[];
  images?: Array<{
    fileIndex: number;
    imageDataUri: string;
    name?: string;
  }>;
}

export interface BackendModelCutCountRequest {
  productName: string;
  assets: AssetMetadata[];
  sensing?: ProductAnalysisReport | null;
}

export interface BackendAnalyzeReferenceStyleResponse {
  visualPrompt: string;
  layoutHint: string;
  colorPalette: string[];
  keywords: string[];
}

const normalizeEnvValue = (raw?: string | null) => {
  const v = String(raw ?? "").trim();
  if (!v || v === "undefined" || v === "null") return undefined;
  return v.replace(/^['"]|['"]$/g, "");
};

const parseBackendMode = (raw?: string | null): BackendMode => {
  const v = normalizeEnvValue(raw)?.toLowerCase();
  if (v === "backend" || v === "remote") return "backend";
  if (v === "shadow") return "shadow";
  return "local";
};

export const getBackendConfig = (): BackendConfig => {
  const envMode = parseBackendMode(import.meta.env.VITE_BACKEND_MODE);
  const storedMode = parseBackendMode(
    typeof window !== "undefined" ? window.localStorage.getItem("BACKEND_MODE") : null
  );
  const mode = storedMode !== "local" ? storedMode : envMode;
  const baseUrl =
    normalizeEnvValue(import.meta.env.VITE_BACKEND_URL) || API_BASE_URL;
  const timeoutMs = Number(import.meta.env.VITE_BACKEND_TIMEOUT_MS || 20000);
  return {
    mode,
    baseUrl,
    timeoutMs: Number.isFinite(timeoutMs) ? timeoutMs : 20000,
  };
};

export const shouldUseBackend = (config: BackendConfig) =>
  config.mode === "backend";

export const shouldShadowBackend = (config: BackendConfig) =>
  config.mode === "shadow";

const joinUrl = (base: string, path: string) => {
  if (!base) return path;
  const trimmedBase = base.replace(/\/+$/, "");
  const trimmedPath = path.replace(/^\/+/, "");
  return `${trimmedBase}/${trimmedPath}`;
};

export const backendCall = async <TReq, TRes>(
  path: string,
  payload?: TReq,
  options: BackendCallOptions = {}
): Promise<TRes> => {
  const config = getBackendConfig();
  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? config.timeoutMs;
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const method = options.method ?? "POST";
    const res = await fetch(joinUrl(config.baseUrl, path), {
      method,
      headers: { "Content-Type": "application/json" },
      body: method === "GET" ? undefined : JSON.stringify(payload ?? {}),
      signal: options.signal ?? controller.signal,
    });

    const text = await res.text().catch(() => "");
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }

    if (!res.ok) {
      const detail = json?.detail || text;
      throw new Error(`backend ${path} failed: ${res.status} ${detail}`);
    }

    return (json ?? {}) as TRes;
  } finally {
    clearTimeout(timeout);
  }
};

export const runBackendShadow = async <TReq, TRes>(
  path: string,
  payload: TReq,
  label: string,
  options: BackendCallOptions = {}
) => {
  try {
    await backendCall<TReq, TRes>(path, payload, options);
    if (import.meta.env.DEV) {
      console.info(`[BACKEND:SHADOW] ${label} ok`);
    }
  } catch (err) {
    if (import.meta.env.DEV) {
      console.warn(`[BACKEND:SHADOW] ${label} failed`, err);
    }
  }
};

export const BACKEND_ENDPOINTS = {
  analyzeAsset: "/sensing/asset",
  analyzeAllAssets: "/sensing/assets",
  analyzeProductPlan: "/brain/plan",
  analyzeProductSensing: "/sensing/report",
  analyzeReferenceStyle: "/learning/reference",
  decideModelCutCount: "/brain/model-cut-count",
} as const;
