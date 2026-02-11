type LimiterKey = "gemini_flash" | "gemini_pro" | "fal_fast" | "fal_pro";

interface LimiterPolicy {
    maxConcurrent: number;
    minIntervalMs: number;
    dailyCap?: number;
}

interface LimiterStats {
    active: number;
    queued: number;
    startedToday: number;
    lastStartAt: number;
    last429At?: number;
    degradedCount: number;
}

const todayKey = () => new Date().toISOString().slice(0, 10);

const DEFAULT_POLICIES: Record<LimiterKey, LimiterPolicy> = {
    gemini_flash: { maxConcurrent: 8, minIntervalMs: 120 },
    gemini_pro: { maxConcurrent: 2, minIntervalMs: 500, dailyCap: 240 }, // [V68] User C3: Max 2
    fal_fast: { maxConcurrent: 4, minIntervalMs: 350 },
    fal_pro: { maxConcurrent: 4, minIntervalMs: 900 },
};

const policyOf = (key: LimiterKey): LimiterPolicy => DEFAULT_POLICIES[key];

const statsMap: Record<LimiterKey, LimiterStats> = {
    gemini_flash: { active: 0, queued: 0, startedToday: 0, lastStartAt: 0, degradedCount: 0 },
    gemini_pro: { active: 0, queued: 0, startedToday: 0, lastStartAt: 0, degradedCount: 0 },
    fal_fast: { active: 0, queued: 0, startedToday: 0, lastStartAt: 0, degradedCount: 0 },
    fal_pro: { active: 0, queued: 0, startedToday: 0, lastStartAt: 0, degradedCount: 0 },
};

const dailyCounter: Record<LimiterKey, { day: string; count: number }> = {
    gemini_flash: { day: todayKey(), count: 0 },
    gemini_pro: { day: todayKey(), count: 0 },
    fal_fast: { day: todayKey(), count: 0 },
    fal_pro: { day: todayKey(), count: 0 },
};

const queues: Record<LimiterKey, Array<() => void>> = {
    gemini_flash: [],
    gemini_pro: [],
    fal_fast: [],
    fal_pro: [],
};

const normalizeDailyCounter = (key: LimiterKey) => {
    const today = todayKey();
    if (dailyCounter[key].day !== today) {
        dailyCounter[key] = { day: today, count: 0 };
        statsMap[key].startedToday = 0;
    }
};

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const runNext = (key: LimiterKey) => {
    const policy = policyOf(key);
    const stats = statsMap[key];
    const queue = queues[key];
    if (stats.active >= policy.maxConcurrent) return;
    const task = queue.shift();
    if (!task) return;
    stats.queued = queue.length;
    task();
};

export const executeWithRateLimit = async <T>(
    key: LimiterKey,
    operation: () => Promise<T>
): Promise<T> => {
    normalizeDailyCounter(key);
    const policy = policyOf(key);
    const stats = statsMap[key];

    if (policy.dailyCap && dailyCounter[key].count >= policy.dailyCap) {
        const err = new Error(`[RATE_LIMITER_DAILY_CAP] ${key} daily cap reached (${policy.dailyCap})`);
        (err as any).code = "RATE_LIMITER_DAILY_CAP";
        throw err;
    }

    return new Promise<T>((resolve, reject) => {
        const start = async () => {
            try {
                const elapsed = Date.now() - stats.lastStartAt;
                if (elapsed < policy.minIntervalMs) {
                    await delay(policy.minIntervalMs - elapsed);
                }

                stats.active += 1;
                stats.lastStartAt = Date.now();
                dailyCounter[key].count += 1;
                stats.startedToday = dailyCounter[key].count;

                const result = await operation();
                resolve(result);
            } catch (e) {
                reject(e);
            } finally {
                stats.active = Math.max(0, stats.active - 1);
                runNext(key);
            }
        };

        queues[key].push(start);
        stats.queued = queues[key].length;
        runNext(key);
    });
};

export const noteRateLimitHit = (key: LimiterKey) => {
    statsMap[key].last429At = Date.now();
};

export const registerDegrade = (key: LimiterKey) => {
    statsMap[key].degradedCount += 1;
};

export const getRateLimiterSnapshot = () => {
    normalizeDailyCounter("gemini_flash");
    normalizeDailyCounter("gemini_pro");
    normalizeDailyCounter("fal_fast");
    normalizeDailyCounter("fal_pro");
    return {
        gemini_flash: { ...statsMap.gemini_flash },
        gemini_pro: { ...statsMap.gemini_pro },
        fal_fast: { ...statsMap.fal_fast },
        fal_pro: { ...statsMap.fal_pro },
    };
};

export type { LimiterKey };
