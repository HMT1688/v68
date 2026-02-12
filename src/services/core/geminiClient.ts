// services/core/geminiClient.ts
import { GoogleGenerativeAI } from "@google/generative-ai";
import { executeWithRateLimit, noteRateLimitHit, registerDegrade } from "./rateLimiter";
import { gemini } from "../../config/modelRegistry";

const viteEnv = ((import.meta as any)?.env || {}) as Record<string, any>;
const nodeEnv =
    typeof process !== "undefined" && (process as any)?.env
        ? ((process as any).env as Record<string, any>)
        : {};
const env = (key: string, fallback = "") => String(viteEnv[key] ?? nodeEnv[key] ?? fallback);
const toBool = (value: string, fallback = false) => {
    const norm = String(value || "").trim().toLowerCase();
    if (!norm) return fallback;
    if (["1", "true", "yes", "on"].includes(norm)) return true;
    if (["0", "false", "no", "off"].includes(norm)) return false;
    return fallback;
};
const SAAS_FAST_MODE = toBool(env("VITE_SAAS_FAST_MODE", "false"), false);
const FAST_SKIP_GEMINI_PRO = toBool(env("VITE_FAST_SKIP_GEMINI_PRO", SAAS_FAST_MODE ? "true" : "false"), SAAS_FAST_MODE);

// [V68 Update] User defined strict fallback chain (Single Source of Truth)
export const gemini_models = {
    PRIMARY: gemini.PRIMARY,
    SECONDARY: gemini.FALLBACK_1,
    TERTIARY: gemini.FALLBACK_2,

    // Alias for backward compatibility
    SENSING_PRO: gemini.PRIMARY,
    SENSING: gemini.FALLBACK_1,
} as const;

// Legacy alias
export const MODELS = gemini_models;

export const getGeminiClient = () => {
    // [V68] Browser Enviroment: ALWAYS use Proxy
    if (typeof window !== "undefined") {
        return {
            key: "PROXY",
            genAI: {
                getGenerativeModel: ({ model, generationConfig }: any) => ({
                    generateContent: async (contents: any) => {
                        if (typeof model === "string" && /gemini-1\.5/i.test(model)) {
                            throw new Error(`[Gemini Config] Deprecated model blocked: ${model}`);
                        }
                        console.debug(`[Gemini Proxy] model=${model}`);
                        const response = await fetch("/api/gemini/generateContent", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ model, generationConfig, contents }),
                        });

                        if (!response.ok) {
                            const errText = await response.text();
                            throw new Error(`Gemini Proxy Failed: ${response.status} ${errText}`);
                        }

                        const j = await response.json();
                        return {
                            response: {
                                text: () => j.text || ""
                            }
                        };
                    },
                }),
            },
        };
    }

    // [Server/Node Environment]
    const googleKey = process.env.GOOGLE_API_KEY || process.env.VITE_GOOGLE_API_KEY || "";
    if (!googleKey) {
        throw new Error("Google API Key missing (Node env)");
    }

    return {
        key: googleKey,
        genAI: new GoogleGenerativeAI(googleKey),
    };
};

// --- Concurrency Control (Max 2) ---
class SimpleSemaphore {
    private tasks: (() => void)[] = [];
    private active = 0;
    constructor(private max: number) { }

    async acquire(): Promise<void> {
        if (this.active < this.max) {
            this.active++;
            return;
        }
        return new Promise<void>(resolve => this.tasks.push(resolve));
    }

    release() {
        this.active--;
        if (this.tasks.length > 0) {
            this.active++;
            const next = this.tasks.shift();
            next?.();
        }
    }
}

const GLOBAL_GEMINI_LOCK = new SimpleSemaphore(2);

// --- Error Classification ---
const classifyError = (e: any): "QUOTA" | "TRANSIENT" | "FATAL" | "UNKNOWN" => {
    const msg = String(e?.message || e || "").toLowerCase();
    const status = e?.status || e?.response?.status; // Check various error shapes

    // FATAL: 400, 422, Invalid Argument
    if (status === 400 || status === 422 || msg.includes("invalid argument") || msg.includes("bad request") || msg.includes("schema") || msg.includes("malformed")) {
        return "FATAL";
    }

    // QUOTA: 429, Resource Exhausted
    if (status === 429 || msg.includes("429") || msg.includes("resource_exhausted") || msg.includes("quota") || msg.includes("too many requests") || msg.includes("tpm")) {
        return "QUOTA";
    }

    // TRANSIENT: 5xx, Network
    if ((status >= 500 && status < 600) || msg.includes("network") || msg.includes("fetch") || msg.includes("timeout") || msg.includes("overloaded")) {
        return "TRANSIENT";
    }

    return "UNKNOWN";
};

// --- Delay Helper ---
const randomDelay = async () => {
    const ms = 700 + Math.random() * 500; // 700-1200ms
    await new Promise(resolve => setTimeout(resolve, ms));
};

// --- Main Request Function ---
export const requestGeminiWithFallback = async (
    operationFactory: (modelId: string) => Promise<any>,
    label: string = "Gemini Request",
    options: any = {} // [V68 Fix] Allow 3rd argument (tier/metadata) to avoid argument count error
): Promise<any> => {
    const DEFAULT_CHAIN = [
        { id: MODELS.PRIMARY, name: "Gemini 3 Pro", maxRetries: 0 },
        { id: MODELS.SECONDARY, name: "Gemini 3 Flash", maxRetries: 1 },
        { id: MODELS.TERTIARY, name: "Gemini 2.5 Pro", maxRetries: 0 }
    ];
    const FAST_CHAIN = FAST_SKIP_GEMINI_PRO
        ? [
            { id: MODELS.SECONDARY, name: "Gemini 3 Flash", maxRetries: 0 },
            { id: MODELS.TERTIARY, name: "Gemini 2.5 Pro", maxRetries: 0 },
        ]
        : [
            { id: MODELS.SECONDARY, name: "Gemini 3 Flash", maxRetries: 0 },
            { id: MODELS.PRIMARY, name: "Gemini 3 Pro", maxRetries: 0 },
            { id: MODELS.TERTIARY, name: "Gemini 2.5 Pro", maxRetries: 0 },
        ];
    const CHAIN = SAAS_FAST_MODE ? FAST_CHAIN : DEFAULT_CHAIN;

    const fallbackFrom = CHAIN[0].id;
    let lastError: any = null;

    // Acquire Concurrency Lock
    await GLOBAL_GEMINI_LOCK.acquire();

    try {
        for (const step of CHAIN) {
            console.log(`[Gemini] 🚀 ${label} -> Attempting ${step.name} (${step.id})...`);

            // Per-Model Retry Loop
            const maxAttempts = 1 + step.maxRetries;
            let attempts = 0;

            while (attempts < maxAttempts) {
                attempts++;
                try {
                    const result = await operationFactory(step.id);

                    // Success!
                    console.log(`[Gemini] ✅ ${label} OK: ${step.id} (fallback from ${fallbackFrom})`);

                    // Attach metadata
                    if (result && typeof result === 'object') {
                        try {
                            (result as any).usedModel = step.id;
                            (result as any).fallbackFrom = fallbackFrom;
                        } catch (e) { /* ignore if primitive/frozen */ }
                    }
                    return result;

                } catch (e: any) {
                    lastError = e;
                    const type = classifyError(e);

                    if (type === "FATAL") {
                        console.error(`[Gemini] ⛔ ${label}: Fatal Error on ${step.name}.Stopping.`);
                        const fatalErr = new Error(`BUG_INVALID_REQUEST: ${e.message} `);
                        (fatalErr as any).code = "BUG_INVALID_REQUEST";
                        throw fatalErr;
                    }

                    if (type === "QUOTA") {
                        console.warn(`[Gemini] ⚠️ ${label}: 429 / Quota on ${step.name}. Switching Immediate.`);
                        noteRateLimitHit(step.id.includes("flash") ? "gemini_flash" : "gemini_pro");
                        break; // Break retry loop, go to NEXT MODEL
                    }

                    if (type === "TRANSIENT" || type === "UNKNOWN") {
                        if (attempts < maxAttempts) {
                            console.warn(`[Gemini] ⏳ ${label}: 5xx / Transient on ${step.name}.Retrying in ~1s...`);
                            await randomDelay();
                            continue; // Retry same model
                        } else {
                            console.warn(`[Gemini] ⚠️ ${label}: 5xx / Transient failed checking next model.`);
                            break; // Go to NEXT MODEL
                        }
                    }
                }
            }
        }
    } finally {
        GLOBAL_GEMINI_LOCK.release();
    }

    // Failure
    console.error(`[Gemini] ❌ ${label}: All models failed.`, lastError);
    if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("gemini-quota-exhausted"));
    }
    throw new Error("Gemini Quota/Limit Exhausted (All Fallbacks Failed)");
};

// Alias for backward compatibility (Updated to use new logic)
export const callGeminiWithRetry = requestGeminiWithFallback;
