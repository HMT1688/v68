import type { PipelineStepTelemetry, PipelineTelemetryReport } from "../../types";

interface WorkingStep {
    step: string;
    startedAtMs: number;
    startedAtIso: string;
}

export class PipelineTelemetryTracker {
    private readonly startedAtMs = Date.now();
    private readonly startedAtIso = new Date(this.startedAtMs).toISOString();
    private readonly steps: PipelineStepTelemetry[] = [];
    private readonly failures: Record<string, number> = {};
    private currentStep: WorkingStep | null = null;

    start(step: string) {
        this.endCurrentAsSkippedIfOpen();
        const now = Date.now();
        this.currentStep = {
            step,
            startedAtMs: now,
            startedAtIso: new Date(now).toISOString(),
        };
    }

    success(step?: string, retries = 0) {
        this.finish(step, "success", retries);
    }

    error(step: string | undefined, err: unknown, retries = 0) {
        const message = String((err as any)?.message || err || "unknown_error");
        const key = this.normalizeFailureKey(message);
        this.failures[key] = (this.failures[key] || 0) + 1;
        this.finish(step, "error", retries, message);
    }

    skip(step: string, reason = "skipped") {
        this.recordStep({
            step,
            startedAt: new Date().toISOString(),
            endedAt: new Date().toISOString(),
            durationMs: 0,
            status: "skipped",
            retries: 0,
            error: reason,
        });
    }

    finalize(): PipelineTelemetryReport {
        this.endCurrentAsSkippedIfOpen();
        const endedAtMs = Date.now();
        return {
            startedAt: this.startedAtIso,
            endedAt: new Date(endedAtMs).toISOString(),
            totalMs: Math.max(0, endedAtMs - this.startedAtMs),
            failureReasons: { ...this.failures },
            steps: [...this.steps],
        };
    }

    private finish(step: string | undefined, status: PipelineStepTelemetry["status"], retries: number, error?: string) {
        const active = this.currentStep;
        const now = Date.now();
        if (!active) {
            this.recordStep({
                step: step || "unknown_step",
                startedAt: new Date(now).toISOString(),
                endedAt: new Date(now).toISOString(),
                durationMs: 0,
                status,
                retries,
                error,
            });
            return;
        }

        if (step && active.step !== step) {
            this.recordStep({
                step,
                startedAt: active.startedAtIso,
                endedAt: new Date(now).toISOString(),
                durationMs: Math.max(0, now - active.startedAtMs),
                status,
                retries,
                error,
            });
            this.currentStep = null;
            return;
        }

        this.recordStep({
            step: active.step,
            startedAt: active.startedAtIso,
            endedAt: new Date(now).toISOString(),
            durationMs: Math.max(0, now - active.startedAtMs),
            status,
            retries,
            error,
        });
        this.currentStep = null;
    }

    private recordStep(step: PipelineStepTelemetry) {
        this.steps.push(step);
    }

    private endCurrentAsSkippedIfOpen() {
        if (!this.currentStep) return;
        const now = Date.now();
        this.recordStep({
            step: this.currentStep.step,
            startedAt: this.currentStep.startedAtIso,
            endedAt: new Date(now).toISOString(),
            durationMs: Math.max(0, now - this.currentStep.startedAtMs),
            status: "skipped",
            retries: 0,
            error: "interrupted",
        });
        this.currentStep = null;
    }

    private normalizeFailureKey(message: string) {
        const upper = String(message || "").toUpperCase();
        if (upper.includes("MASTER_GATE_FAILED")) return "MASTER_GATE_FAILED";
        if (upper.includes("MASTER_ALPHA_MISSING")) return "MASTER_ALPHA_MISSING";
        if (upper.includes("FAL_422_SCHEMA")) return "FAL_422_SCHEMA";
        if (upper.includes("QUOTA")) return "QUOTA";
        if (upper.includes("TIMEOUT")) return "TIMEOUT";
        return upper.slice(0, 64) || "UNKNOWN";
    }
}

