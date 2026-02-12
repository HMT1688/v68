const canUseStorage = () =>
    typeof window !== "undefined" &&
    typeof window.localStorage !== "undefined";

export const ACTIVE_RUN_ID_KEY = "ACTIVE_RUN_ID";
export const V68_STORAGE_PREFIX = "V68_";

const LEGACY_DB_NAMES = ["V68_CACHE_DB", "V68_DeepCoupang_DB"];

export const getActiveRunId = (): string => {
    if (!canUseStorage()) return "";
    return String(window.localStorage.getItem(ACTIVE_RUN_ID_KEY) || "").trim();
};

export const setActiveRunId = (runId: string): void => {
    if (!canUseStorage()) return;
    const clean = String(runId || "").trim();
    if (!clean) return;
    try {
        window.localStorage.setItem(ACTIVE_RUN_ID_KEY, clean);
    } catch {
        // ignore
    }
};

export const purgeAllV68 = (): void => {
    if (!canUseStorage()) return;
    try {
        const toDelete: string[] = [];
        for (let i = 0; i < window.localStorage.length; i++) {
            const key = window.localStorage.key(i);
            if (!key) continue;
            if (key.startsWith(V68_STORAGE_PREFIX)) {
                toDelete.push(key);
            }
        }
        toDelete.forEach((k) => window.localStorage.removeItem(k));
    } catch {
        // ignore
    }
};

export const forceDeleteLegacyIndexedDb = (): void => {
    if (typeof indexedDB === "undefined") return;
    for (const name of LEGACY_DB_NAMES) {
        try {
            indexedDB.deleteDatabase(name);
        } catch {
            // ignore
        }
    }
};
