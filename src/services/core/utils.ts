// services/core/utils.ts

/** ✅ SINGLE SOURCE OF TRUTH: inlineData -> data URI */
export const dataUriFromInline = (inline?: { data?: string; mimeType?: string } | null) => {
    if (!inline?.data || !inline?.mimeType) return null;
    return `data:${inline.mimeType};base64,${inline.data}`;
};

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Promise timeout guard.
 * Use to cap long-running model calls / vision QA.
 */
export async function withTimeout<T>(
    op: () => Promise<T>,
    ms: number,
    label = "op"
): Promise<T> {
    let t: any;
    const timeout = new Promise<T>((_, reject) => {
        t = setTimeout(() => reject(new Error(`${label} timeout ${ms}ms`)), ms);
    });
    try {
        return await Promise.race([op(), timeout]);
    } finally {
        clearTimeout(t);
    }
}

export async function withRetry<T>(
    op: () => Promise<T>,
    retries = 3,
    baseDelayMs = 2000,
    jitterMs = 500,
    predicate?: (e: any) => boolean
): Promise<T> {
    let attempt = 0;
    while (true) {
        try {
            return await op();
        } catch (e: any) {
            attempt++;
            if (attempt > retries) throw e;

            // Check if retryable
            const msg = (e.message || "").toLowerCase();
            const isRateLimit = msg.includes("429") || msg.includes("resource_exhausted") || msg.includes("too many requests");
            const isServerErr = msg.includes("500") || msg.includes("503") || msg.includes("overloaded");
            const shouldRetry = predicate ? predicate(e) : (isRateLimit || isServerErr);

            if (!shouldRetry) throw e;

            // Exponential Backoff: 2s -> 4s -> 8s ...
            // + Random Jitter
            const expBackoff = baseDelayMs * Math.pow(2, attempt - 1);
            const actualDelay = expBackoff + Math.floor(Math.random() * jitterMs);

            console.warn(`[Retry] Attempt ${attempt}/${retries} failed (${msg}). Retrying in ${actualDelay}ms...`);
            await sleep(actualDelay);
        }
    }
}

export const cleanJsonText = (text: string): string => {
    let clean = (text || "").replace(/```json/g, "").replace(/```/g, "").trim();
    const firstOpen = clean.indexOf("{");
    const lastClose = clean.lastIndexOf("}");
    if (firstOpen !== -1 && lastClose !== -1) clean = clean.slice(firstOpen, lastClose + 1);
    return clean.trim();
};

export const fileToPart = async (file: File) => {
    return new Promise<{ inlineData: { data: string; mimeType: string } }>(
        (resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => {
                const base64String = (reader.result as string).split(",")[1];
                resolve({
                    inlineData: {
                        data: base64String,
                        mimeType: file.type,
                    },
                });
            };
            reader.onerror = reject;
            reader.readAsDataURL(file);
        }
    );
};
