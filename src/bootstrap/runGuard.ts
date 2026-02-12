import { forceDeleteLegacyIndexedDb, getActiveRunId, purgeAllV68, setActiveRunId } from "../storage/runStorage";

let lastEnforcedRunId = "";

/**
 * Run isolation guard:
 * - compares ACTIVE_RUN_ID against current runId
 * - mismatch => purge all V68_* cache
 * - always refreshes ACTIVE_RUN_ID
 * - also force-deletes legacy IndexedDB caches
 */
export const enforceRunIsolation = (currentRunId?: string | null): void => {
    forceDeleteLegacyIndexedDb();

    const runId = String(currentRunId || "").trim();
    if (!runId) return;
    if (lastEnforcedRunId === runId) return;

    const activeRunId = getActiveRunId();
    if (!activeRunId || activeRunId !== runId) {
        purgeAllV68();
    }

    setActiveRunId(runId);
    lastEnforcedRunId = runId;
};
