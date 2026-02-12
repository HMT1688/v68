const viteEnv = ((import.meta as any)?.env || {}) as Record<string, any>;
const nodeEnv =
    typeof process !== "undefined" && (process as any)?.env
        ? ((process as any).env as Record<string, any>)
        : {};

const envValue = (key: string, fallback?: any) =>
    viteEnv[key] ?? nodeEnv[key] ?? fallback;

const toBool = (v: any, fallback: boolean) => {
    if (typeof v === "boolean") return v;
    if (typeof v === "string") {
        const norm = v.trim().toLowerCase();
        if (["1", "true", "yes", "on"].includes(norm)) return true;
        if (["0", "false", "no", "off"].includes(norm)) return false;
    }
    return fallback;
};

const toInt = (v: any, fallback: number) => {
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0) return fallback;
    return Math.floor(n);
};

const toCsvList = (v: any, fallback: string[]) => {
    if (Array.isArray(v)) {
        const norm = v.map((x) => String(x || "").trim().toUpperCase()).filter(Boolean);
        return norm.length ? norm : fallback;
    }
    const raw = String(v || "").trim();
    if (!raw) return fallback;
    const norm = raw
        .split(",")
        .map((x) => x.trim().toUpperCase())
        .filter(Boolean);
    return norm.length ? norm : fallback;
};

export const LOW_COST_MODE = toBool(envValue("VITE_FAL_LOW_COST_MODE"), true);
export const USABLE_OUTPUT_MODE = toBool(envValue("VITE_USABLE_OUTPUT_MODE"), true);
export const SAAS_FAST_MODE = toBool(envValue("VITE_SAAS_FAST_MODE"), LOW_COST_MODE);
export const ENABLE_NANO_MASTER_VIEW = toBool(envValue("VITE_ENABLE_NANO_MASTER_VIEW"), !LOW_COST_MODE);
export const ENABLE_NANO_SALVATION = toBool(envValue("VITE_ENABLE_NANO_SALVATION"), true);
export const ALLOW_AGGRESSIVE_SALVATION = toBool(envValue("VITE_ALLOW_AGGRESSIVE_SALVATION"), !LOW_COST_MODE);
export const MASTER_VIEW_ATTEMPT_LIMIT = toInt(
    envValue("VITE_MASTER_VIEW_ATTEMPTS"),
    SAAS_FAST_MODE ? 1 : LOW_COST_MODE ? 1 : 3
);
export const MAX_NANO_CALLS_PER_RUN = toInt(envValue("VITE_MAX_NANO_CALLS_PER_RUN"), LOW_COST_MODE ? 3 : 18);
export const FRONT_ONLY_MASTER_USAGE = toBool(envValue("VITE_FRONT_ONLY_MASTER_USAGE"), USABLE_OUTPUT_MODE);
export const MASTER_GATE_MODE: "strict95" | "usable" =
    String(envValue("VITE_MASTER_GATE_MODE", USABLE_OUTPUT_MODE ? "usable" : "strict95")).toLowerCase() === "strict95"
        ? "strict95"
        : "usable";
export const USABLE_OUTPUT_AI_SECTIONS = toCsvList(envValue("VITE_USABLE_OUTPUT_AI_SECTIONS"), ["HERO"]);

type CostGuardState = {
    nanoCalls: number;
    deniedNanoCalls: number;
};

const state: CostGuardState = ((globalThis as any).__V68_COST_GUARD_STATE ||= {
    nanoCalls: 0,
    deniedNanoCalls: 0,
});

let policyLogged = false;
const logPolicyOnce = () => {
    if (policyLogged) return;
    policyLogged = true;
    console.log(
        `[CostGuard] lowCost=${LOW_COST_MODE} saasFast=${SAAS_FAST_MODE} usableOutput=${USABLE_OUTPUT_MODE} frontOnly=${FRONT_ONLY_MASTER_USAGE} gateMode=${MASTER_GATE_MODE} aiSections=${USABLE_OUTPUT_AI_SECTIONS.join("|")} nanoMaster=${ENABLE_NANO_MASTER_VIEW} maxNano=${MAX_NANO_CALLS_PER_RUN} attempts=${MASTER_VIEW_ATTEMPT_LIMIT}`
    );
};

export const canRunNano = () => {
    logPolicyOnce();
    return state.nanoCalls < MAX_NANO_CALLS_PER_RUN;
};

export const noteNanoCall = () => {
    logPolicyOnce();
    state.nanoCalls += 1;
};

export const noteNanoDenied = () => {
    logPolicyOnce();
    state.deniedNanoCalls += 1;
};

export const getCostGuardState = () => ({ ...state });
