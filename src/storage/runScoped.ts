const canUseStorage = () =>
    typeof window !== "undefined" &&
    typeof window.localStorage !== "undefined";

const sanitizeRunId = (runId?: string | null) => String(runId || "").trim();

export const getRunScopedKey = (baseKey: string, runId: string) => `${baseKey}::${runId}`;

export const setRunScoped = <T>(baseKey: string, runId: string | undefined | null, value: T): void => {
    if (!canUseStorage()) return;
    const cleanRunId = sanitizeRunId(runId);
    if (!cleanRunId) return;
    try {
        window.localStorage.setItem(getRunScopedKey(baseKey, cleanRunId), JSON.stringify(value));
    } catch {
        // ignore
    }
};

export const getRunScoped = <T>(
    baseKey: string,
    runId: string | undefined | null,
    fallback: T | null = null
): T | null => {
    if (!canUseStorage()) return fallback;
    const cleanRunId = sanitizeRunId(runId);
    if (!cleanRunId) return fallback;
    try {
        const raw = window.localStorage.getItem(getRunScopedKey(baseKey, cleanRunId));
        if (!raw) return fallback;
        return JSON.parse(raw) as T;
    } catch {
        return fallback;
    }
};

export const removeRunScoped = (baseKey: string, runId: string | undefined | null): void => {
    if (!canUseStorage()) return;
    const cleanRunId = sanitizeRunId(runId);
    if (!cleanRunId) return;
    try {
        window.localStorage.removeItem(getRunScopedKey(baseKey, cleanRunId));
    } catch {
        // ignore
    }
};
