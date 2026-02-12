import * as fal from "@fal-ai/serverless-client";
import { executeWithRateLimit, noteRateLimitHit, registerDegrade } from "./rateLimiter";
import { fal as endpoints } from "../../config/modelRegistry";

// FAL endpoints (Single Source of Truth from Registry)
export const FAL_MODELS = {
    REMBG: endpoints.REMBG,
    BIREFNET_V2: endpoints.BIREFNET_V2,
    FLUX_PRO: endpoints.FLUX_PRO,
    FLUX_REDUX: endpoints.FLUX_REDUX,
    FLUX_FILL: endpoints.FLUX_FILL,
    FLUX_KONTEXT: endpoints.FLUX_KONTEXT,
    FLUX_SCHNELL: endpoints.FLUX_SCHNELL,
    FLUX_SUBJECT: endpoints.FLUX_SUBJECT,
    CLARITY_UPSCALER: endpoints.CLARITY,
    NANO_BANANA: endpoints.NANO_BANANA_EDIT,
    PRODUCT_PHOTOGRAPHY: endpoints.PRODUCT_PHOTOGRAPHY,
    SAM: endpoints.SAM2,
    FLUX2_FLEX: endpoints.FLUX_2_FLEX,
    FLUX2_PRO_EDIT: endpoints.FLUX_2_PRO_EDIT,
} as const;

const FAL_DEBUG = ((globalThis as any).__FAL_DEBUG ||= {
    calls: 0,
    submits: 0,
    dedupeHits: 0,
    byJobKey: {} as Record<string, { calls: number; submits: number; dedupeHits: number }>,
});

/**
 * Key source priority:
 * 1) localStorage override (UI에서 넣는 경우)
 * 2) .env.local (VITE_FAL_KEY)
 */
export const getFalKey = (): string | null => {
    // 1. Check Node process.env (Server/Script)
    if (typeof process !== "undefined" && process.env) {
        const envKey = process.env.FAL_KEY || process.env.VITE_FAL_KEY;
        if (envKey) return envKey.trim();
    }

    // 2. Check Browser/LocalStorage (Client)
    if (typeof window !== "undefined" && window.localStorage) {
        const fromLs = (localStorage.getItem("FAL_API_KEY") || "").trim();
        if (fromLs) return fromLs;
    }

    // 3. Fallback to Vite env (if bundled)
    const fromEnv = ((import.meta.env.VITE_FAL_KEY as string | undefined) || "").trim();
    return fromEnv || null;
};

let _configured = false;

/**
 * Must be called once before any fal.subscribe.
 * Safe to call multiple times.
 */
export const initFalClient = (): boolean => {
    if (_configured) return true;

    // ✅ 브라우저는 이제 FAL을 직접 호출하지 않음(서버 프록시만 사용)
    if (typeof window !== "undefined") {
        console.log("[FAL] Browser mode: using server proxy (/api/fal/*).");
        _configured = true;
        return true;
    }

    const key = getFalKey();
    if (!key) {
        console.warn("[FAL] Missing key (localStorage.FAL_API_KEY or VITE_FAL_KEY).");
        return false;
    }

    // 핵심: SDK에 키를 "주입"해야 subscribe가 안정적으로 동작함
    fal.config({ credentials: key });
    _configured = true;
    return true;
};

/** Use in Step4/8 같은 필수 구간 */
export const requireFalClient = (): void => {
    if (!initFalClient()) throw new Error("FAL client not configured.");
};

const inferFalTier = (modelId: string): "fal_fast" | "fal_pro" => {
    const id = (modelId || "").toLowerCase();
    if (
        id.includes("rembg") ||
        id.includes("sam2") ||
        id.includes("clarity-upscaler") ||
        id.includes("birefnet") ||
        id.includes("schnell") ||
        id.includes("birefnet")
    ) {
        return "fal_fast";
    }
    return "fal_pro";
};

const isQuotaLikeError = (err: any) => {
    const msg = String(err?.message || err || "").toLowerCase();
    return msg.includes("429") || msg.includes("quota") || msg.includes("rate");
};

const isSchema422Error = (err: any) => {
    const msg = String(err?.message || err || "").toLowerCase();
    return msg.includes("422") || msg.includes("unprocessable");
};

interface FalSubscribeOptions {
    logs?: boolean;
    fallbackModelId?: string;
}

const isStr = (v: any): v is string => typeof v === "string" && v.trim().length > 0;
const isStrArray = (v: any): v is string[] => Array.isArray(v) && v.length > 0 && v.every(isStr);

export const validateFalInputSchema = (modelId: string, input: any): void => {
    const id = String(modelId || "").toLowerCase();
    const i = input || {};
    const issues: string[] = [];

    if (id.includes("nano-banana-pro/edit")) {
        if (!isStrArray(i.image_urls)) issues.push("image_urls:string[] required");
        if (typeof i.image_url !== "undefined") issues.push("image_url not allowed (use image_urls[])");
    } else if (id.includes("product-photography")) {
        if (!isStr(i.product_image_url)) issues.push("product_image_url:string required");
    } else if (id.includes("/flux-pro/v1/fill")) {
        if (!isStr(i.prompt)) issues.push("prompt:string required");
        if (!isStr(i.image_url)) issues.push("image_url:string required");
        if (!isStr(i.mask_url)) issues.push("mask_url:string required");
    } else if (id.includes("/flux-pro/v1.1/redux")) {
        if (!isStr(i.image_url)) issues.push("image_url:string required");
        if (!isStr(i.prompt)) issues.push("prompt:string recommended");
    } else if (id.includes("/flux-2-pro/edit")) {
        if (!isStr(i.prompt)) issues.push("prompt:string required");
        if (!isStrArray(i.image_urls)) issues.push("image_urls:string[] required");
        if (typeof i.image_url !== "undefined") issues.push("image_url not allowed (use image_urls[])");
    } else if (id.includes("/flux-pro/kontext")) {
        if (!isStr(i.prompt)) issues.push("prompt:string required");
        if (typeof i.aspect_ratio !== "undefined" && !isStr(i.aspect_ratio)) {
            issues.push("aspect_ratio must be string enum");
        }
    } else if (
        id.includes("/birefnet/") ||
        id.includes("/sam2/") ||
        id.includes("/sam-3/") ||
        id.includes("clarity-upscaler")
    ) {
        if (!isStr(i.image_url)) issues.push("image_url:string required");
    } else if (id.includes("/flux-pro/v1.1") || id.includes("/flux/schnell")) {
        if (!isStr(i.prompt)) issues.push("prompt:string required");
    }

    if (issues.length > 0) {
        throw new Error(`[FAL_INPUT_SCHEMA] model=${modelId} issues=${issues.join("; ")}`);
    }
};

// --- Polling Helpers ---

async function sleep(ms: number) {
    return new Promise((r) => setTimeout(r, ms));
}

function stripQuery(u: string) {
    try {
        const url = new URL(u);
        url.search = "";
        url.hash = "";
        return url.toString();
    } catch {
        return u;
    }
}

function stableCloneForKey(x: any): any {
    if (x == null) return x;
    if (typeof x === "string") {
        // signedUrl / 일반 url 모두 쿼리 제거해서 안정화
        if (x.startsWith("http://") || x.startsWith("https://")) return stripQuery(x);
        return x;
    }
    if (Array.isArray(x)) return x.map(stableCloneForKey);
    if (typeof x === "object") {
        // 변동 가능성이 큰 키는 제거
        const DROP = new Set(["seed", "timestamp", "nonce", "request_id", "status_url", "response_url"]);
        const out: any = {};
        for (const k of Object.keys(x).sort()) {
            if (DROP.has(k)) continue;
            out[k] = stableCloneForKey(x[k]);
        }
        return out;
    }
    return x;
}

function makeStableJobKey(modelId: string, input: any) {
    const normalized = stableCloneForKey(input);

    // gsUri 같은 “진짜 원본 식별자”가 있으면 그걸 우선 키로 사용
    const gs = normalized?.image_gsuri || normalized?.gsUri || normalized?.image?.gsUri;
    if (typeof gs === "string" && gs.startsWith("gs://")) {
        return `${modelId}:GS:${gs}`;
    }

    return `${modelId}:${JSON.stringify(normalized)}`;
}

const statusInFlight = new Map<string, Promise<any>>();
const pollLoopInFlight = new Map<string, Promise<any>>();

async function fetchStatusOnce(requestId: string, fetcher: () => Promise<any>) {
    const __FAL_METRICS = ((globalThis as any).__FAL_METRICS ||= {
        statusCalls: 0,
        lastTs: Date.now(),
    });

    __FAL_METRICS.statusCalls++;

    const now = Date.now();
    if (now - __FAL_METRICS.lastTs >= 1000) {
        console.log(`[FAL][QPS] status=${__FAL_METRICS.statusCalls}/s`);
        __FAL_METRICS.statusCalls = 0;
        __FAL_METRICS.lastTs = now;
    }

    const inflight = statusInFlight.get(requestId);
    if (inflight) return inflight;

    const p = fetcher().finally(() => statusInFlight.delete(requestId));
    statusInFlight.set(requestId, p);
    return p;
}

async function safeParseJson(res: Response) {
    const text = await res.text();          // ✅ 먼저 text로 받기
    if (!text || text.trim().length === 0) return null;

    try {
        return JSON.parse(text);
    } catch (e) {
        // JSON이 아니면 그냥 null 처리(로그만)
        console.warn("[FAL] status non-json/partial:", text.slice(0, 120));
        return null;
    }
}

// --- Robust Manual Polling Implementation ---

export const runManualPolling = (requestId: string, statusUrl: string, logs: boolean, queued: any, tier: "fal_fast" | "fal_pro") => {
    // [V68 Update] deduplicate polling loop globally per requestId
    const existing = pollLoopInFlight.get(requestId);
    if (existing) return existing;

    const p = (async () => {
        const startTime = Date.now();
        let delay = 500;
        const MAX_DELAY = 4000;

        const fetchStatus = async (url: string) => {
            const r = await fetch(`/api/fal/status?url=${encodeURIComponent(url)}`);
            return safeParseJson(r as any);
        };

        while (true) {
            // Timeout Guard (5min)
            if (Date.now() - startTime > 300000) {
                throw new Error("FAL Polling Timeout (5min)");
            }

            try {
                const data = await executeWithRateLimit(tier, () =>
                    fetchStatusOnce(requestId, () => fetchStatus(statusUrl))
                );

                if (!data) {
                    const jitter = 0.8 + Math.random() * 0.4;
                    await sleep(Math.floor(delay * jitter));
                    delay = Math.min(MAX_DELAY, Math.floor(delay * 1.6));
                    continue;
                }

                const status = String(data.status || "").toUpperCase();

                if (status === "COMPLETED" || status === "OK" || status === "SUCCESS") {
                    let resultUrl = data.response_url;
                    if (!resultUrl && queued.response_url) resultUrl = queued.response_url;

                    if (resultUrl) {
                        const resultRes = await fetch(`/api/fal/result?url=${encodeURIComponent(resultUrl)}`);
                        return await resultRes.json();
                    }
                    if (data.images || data.image || data.url) return data;
                    throw new Error("Completed but no result found");
                }

                if (status === "FAILED" || status === "ERROR") {
                    const err = data.error || "Unknown Error";
                    throw new Error(`FAL Task Failed: ${typeof err === 'string' ? err : JSON.stringify(err)}`);
                }

                // IN_QUEUE or IN_PROGRESS -> Backoff
                const jitter = 0.8 + Math.random() * 0.4;
                await sleep(Math.floor(delay * jitter));
                delay = Math.min(MAX_DELAY, Math.floor(delay * 1.6));
            } catch (e: any) {
                console.warn("[FAL] Polling error (retrying):", e.message);
                const jitter = 0.8 + Math.random() * 0.4;
                await sleep(Math.floor(delay * jitter));
                delay = Math.min(MAX_DELAY, Math.floor(delay * 1.6));
            }
        }
    })().finally(() => {
        pollLoopInFlight.delete(requestId);
    });

    pollLoopInFlight.set(requestId, p);
    return p;
};

// [V68 Update] Global Submission Map to prevent HMR/Duplicate request spam
const submissionInFlight = new Map<string, Promise<any>>();

export const subscribeFal = async (
    modelId: string,
    input: any,
    options: FalSubscribeOptions = {}
) => {
    requireFalClient();
    validateFalInputSchema(modelId, input);
    const logs = options.logs ?? false;

    const jobKey = makeStableJobKey(modelId, input);

    FAL_DEBUG.calls++;
    FAL_DEBUG.byJobKey[jobKey] ||= { calls: 0, submits: 0, dedupeHits: 0 };
    FAL_DEBUG.byJobKey[jobKey].calls++;

    // 1) Deduplicate by physical job identity (model + input)
    const existingJob = submissionInFlight.get(jobKey);
    if (existingJob) {
        FAL_DEBUG.dedupeHits++;
        FAL_DEBUG.byJobKey[jobKey].dedupeHits++;
        console.log(`[FAL][DEDUP_HIT] jobKey=${jobKey.slice(0, 120)}...`);
        return existingJob;
    }

    const defaultFallbackModelId =
        options.fallbackModelId ||
        (modelId === FAL_MODELS.PRODUCT_PHOTOGRAPHY ? FAL_MODELS.FLUX_PRO : undefined);

    const runFallbackModel = async (targetModel: string, logs: boolean) => {
        const fallTier = inferFalTier(targetModel);
        if (typeof window === "undefined") {
            return executeWithRateLimit(fallTier, async () => {
                console.log(`[FAL][SUBMIT][NODE][FALLBACK] model=${targetModel}`);
                return await fal.subscribe(targetModel, { input, logs });
            });
        }
        return executeWithRateLimit(fallTier, async () => {
            const queued: any = await fetch("/api/fal/submit", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ modelId: targetModel, input, logs }),
            }).then(r => r.json());

            const requestId = queued.request_id;
            let statusUrl = queued.status_url || `https://queue.fal.run/${targetModel}/requests/${requestId}/status`;
            return runManualPolling(requestId, statusUrl, logs, queued, fallTier);
        });
    };

    // ✅ Race Mitigation: Create promise and SET immediately (Sync turn)
    const jobPromise = (async () => {
        try {
            const run = async (targetModel: string) => {
                const tier = inferFalTier(targetModel);
                if (typeof window === "undefined") {
                    // Node/GST path: call FAL SDK directly (no local proxy required)
                    return executeWithRateLimit(tier, async () => {
                        FAL_DEBUG.submits++;
                        FAL_DEBUG.byJobKey[jobKey].submits++;
                        console.log(`[FAL][SUBMIT][NODE] model=${targetModel} jobKey=${jobKey.slice(0, 120)}...`);
                        return await fal.subscribe(targetModel, { input, logs });
                    });
                }
                return executeWithRateLimit(tier, async () => {
                    // 1. Submit
                    FAL_DEBUG.submits++;
                    FAL_DEBUG.byJobKey[jobKey].submits++;
                    console.log(`[FAL][SUBMIT] model=${targetModel} jobKey=${jobKey.slice(0, 120)}...`);

                    const queued: any = await fetch("/api/fal/submit", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ modelId: targetModel, input, logs }),
                    }).then(r => r.json());

                    const requestId = queued.request_id;
                    if (!requestId) throw new Error("FAL Queue failed: No request_id returned");

                    let statusUrl = queued.status_url;
                    if (!statusUrl) {
                        statusUrl = `https://queue.fal.run/${targetModel}/requests/${requestId}/status`;
                        if (logs) statusUrl += "?logs=1";
                    } else {
                        if (logs && !statusUrl.includes("logs=1")) {
                            statusUrl += (statusUrl.includes("?") ? "&" : "?") + "logs=1";
                        }
                    }

                    // 2. Poll (deduplicated)
                    return runManualPolling(requestId, statusUrl, logs, queued, tier);
                });
            };

            return await run(modelId);
        } catch (e: any) {
            const tier = inferFalTier(modelId);
            const tryFallback = async (reason: string) => {
                if (!defaultFallbackModelId) return null;
                registerDegrade(tier);
                console.warn(`[FAL] ${reason} on ${modelId}; degrading to ${defaultFallbackModelId}`);
                return await runFallbackModel(defaultFallbackModelId, logs);
            };

            if (isQuotaLikeError(e)) {
                noteRateLimitHit(tier);
                const fallbackResult = await tryFallback("quota hit");
                if (fallbackResult) return fallbackResult;
            }
            if (modelId === FAL_MODELS.PRODUCT_PHOTOGRAPHY && defaultFallbackModelId) {
                const fallbackResult = await tryFallback("PRODUCT_PHOTOGRAPHY call failed");
                if (fallbackResult) return fallbackResult;
            }
            if (isSchema422Error(e)) {
                const keys = Object.keys(input || {});
                throw new Error(`[FAL_422_SCHEMA] model=${modelId} inputKeys=${keys.join(",")}`);
            }
            throw e;
        }
    })().finally(() => {
        // Only delete when the ENTIRE job (submit + poll) is finished
        submissionInFlight.delete(jobKey);
    });

    submissionInFlight.set(jobKey, jobPromise);
    return jobPromise;
};

/** 결과에서 이미지 URL 뽑기 */
export const pickFalImageUrl = (out: any): string | null => {
    if (!out) return null;
    if (Array.isArray(out.images) && out.images[0]?.url) return out.images[0].url;
    if (out.image?.url) return out.image.url;
    if (typeof out.url === "string") return out.url;
    return null;
};

// Stub for legacy compatibility
export const getFalBalance = async (): Promise<number> => {
    return 0; // Not critical for V68
};
