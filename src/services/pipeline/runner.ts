// services/pipeline/runner.ts
import { normalizeInputs } from "./step1_import";
import { analyzeSensing } from "./step2_sensing";
import { enrichWithOcrFacts } from "./step2b_ocr";
import { planRefinement } from "./step3_brain1";
import { executeRefinement } from "./step4_factory";
import { createAssetPool } from "./step5_assets";
import { finalizeMasterGeneration } from "./step2_5_master_gen";
// import { popupApproval } from "./step6_popup"; // UI 단계라 Runner에서는 건너뜀 (App.tsx에서 제어)
import { planSections } from "./step7_brain2";
import { executeCreate, type SectionProgressUpdate } from "./step8_create";
import { adaptPlanToProject } from "./adapter";
import { PipelineStage, type Project, type AssetMetadata, type PipelineTelemetryReport } from "../../types";
import { PipelineTelemetryTracker } from "./telemetry";
import { getRunScoped, setRunScoped } from "../../storage/runScoped";

const MASTER_INDEX_KEY = "V68_MASTER_INDEX";
const PRODUCT_FP_KEY = "V68_PRODUCT_FP";

const readEnv = (key: string, fallback = ""): string => {
    const viteEnv = ((import.meta as any)?.env || {}) as Record<string, any>;
    const nodeEnv =
        typeof process !== "undefined" && (process as any)?.env
            ? ((process as any).env as Record<string, any>)
            : {};
    const value = viteEnv[key] ?? nodeEnv[key] ?? fallback;
    return String(value ?? fallback);
};

const toBool = (value: string, fallback = false) => {
    const norm = String(value || "").trim().toLowerCase();
    if (!norm) return fallback;
    if (["1", "true", "yes", "on"].includes(norm)) return true;
    if (["0", "false", "no", "off"].includes(norm)) return false;
    return fallback;
};

const SAAS_FAST_MODE = toBool(readEnv("VITE_SAAS_FAST_MODE", "false"), false);
const SKIP_FACTORY_REFINEMENT = toBool(
    readEnv("VITE_SKIP_FACTORY_REFINEMENT", SAAS_FAST_MODE ? "true" : "false"),
    SAAS_FAST_MODE
);

const pickMasterCandidateIndex = (assets: AssetMetadata[], fallbackIndex?: number): number => {
    if (!Array.isArray(assets) || assets.length === 0) return Number(fallbackIndex ?? 0);

    const isTextHeavy = (a: AssetMetadata) => {
        const o = a.overlayTextFacts;
        return !!o?.hasLargeOverlay || !!o?.hasChinese || !!a.issues?.hasChineseText || ((o?.detectedText || "").length >= 24);
    };

    const scoreOne = (a: AssetMetadata) => {
        const quality = Number(a.qualityScore || 0);
        const hasHand = (a as any)?.hasHand === true;
        const hasPerson = (a as any)?.hasPerson === true;
        const nonDominant = (a as any)?.isProductDominant === false;
        const o = a.overlayTextFacts;
        const textPenalty =
            (o?.hasLargeOverlay ? 70 : 0) +
            (o?.hasChinese ? 45 : 0) +
            (o?.hasNonKoreanText ? 20 : 0) +
            ((o?.detectedText || "").length >= 24 ? 20 : 0) +
            (a.issues?.hasChineseText ? 40 : 0) +
            (a.issues?.hasWatermark ? 18 : 0);
        const structuralPenalty = (hasHand ? 45 : 0) + (hasPerson ? 18 : 0) + (nonDominant ? 28 : 0);
        return quality - textPenalty - structuralPenalty;
    };

    const sorted = [...assets].sort((x, y) => scoreOne(y) - scoreOne(x));
    const cleanPreferred = sorted.filter((a) => !isTextHeavy(a));
    const pool = cleanPreferred.length > 0 ? cleanPreferred : sorted;
    if (cleanPreferred.length > 0 && sorted.length > cleanPreferred.length) {
        console.log(`[Runner] master candidate hard-clean selection: clean=${cleanPreferred.length}/${sorted.length}`);
    }
    const best = pool[0];
    if (!best) return Number(fallbackIndex ?? 0);

    const bestIndex = Number.isFinite(best.sourceFileIndex as any)
        ? Number(best.sourceFileIndex)
        : Number(best.fileIndex);

    if (Number.isFinite(bestIndex)) return bestIndex;
    return Number(fallbackIndex ?? 0);
};

const resolveLockedMasterIndex = (
    runId?: string,
    fingerprint?: string
): number | null => {
    const cleanRunId = String(runId || "").trim();
    const cleanFp = String(fingerprint || "").trim();
    if (!cleanRunId || !cleanFp) return null;

    const scopedFingerprint = String(getRunScoped<string>(PRODUCT_FP_KEY, cleanRunId, "") || "").trim();
    if (!scopedFingerprint || scopedFingerprint !== cleanFp) {
        return null;
    }

    const locked = getRunScoped<number>(MASTER_INDEX_KEY, cleanRunId, null);
    return typeof locked === "number" && Number.isFinite(locked) ? Math.max(0, Math.floor(locked)) : null;
};

const saveLockedMasterIndex = (
    runId: string | undefined,
    fingerprint: string | undefined,
    masterSourceIndex: number | undefined
) => {
    const cleanRunId = String(runId || "").trim();
    const cleanFp = String(fingerprint || "").trim();
    if (!cleanRunId || !cleanFp) return;
    if (typeof masterSourceIndex !== "number" || !Number.isFinite(masterSourceIndex)) return;
    setRunScoped(MASTER_INDEX_KEY, cleanRunId, Math.max(0, Math.floor(masterSourceIndex)));
};

// Step 10: Evidence grounding guard
const clampEvidenceTags = (plan: any, pool: any) => {
    const valid = new Set((pool?.textData?.consolidatedSpecs || []).map((s: string) => (s || "").trim()).filter(Boolean));
    if (!plan?.sections?.length) return plan;
    plan.sections = plan.sections.map((s: any) => {
        const tags = Array.isArray(s.evidenceTags) ? s.evidenceTags : [];
        const cleaned = tags.map((t: any) => String(t || "").trim()).filter((t: string) => t && valid.has(t));
        const dropped = tags.length - cleaned.length;
        if (dropped > 0) {
            s.qaNotes = `${(s.qaNotes || "")} [evidence_pruned:${dropped}]`.trim();
        }
        // If we have no evidence at all but we do have extracted facts, flag for review
        if ((!cleaned.length) && valid.size > 0) {
            s.qaNotes = `${(s.qaNotes || "")} [missing_evidence]`.trim();
        }
        s.evidenceTags = cleaned;
        return s;
    });
    return plan;
};

export interface PipelineResult {
    success: boolean;
    project?: Project;
    assets?: AssetMetadata[]; // UI 표시용
    error?: string;
    stage: string;
    telemetry?: PipelineTelemetryReport;

    // ✅ Approval(정본 확인) 단계에서 UI로 넘겨줄 캐시
    assetPool?: any;
    unifiedProfile?: any;
}

/**
 * ORCHESTRATOR: 전체 파이프라인 실행기
 * Error Rate Goal: 0% (Master Try-Catch & Null Safety)
 */
export const runV68Pipeline = async (
    files: File[],
    productName: string,
    onProgress: (msg: string) => void,
    options?: {
        existingPool?: any;
        preSensedAssets?: AssetMetadata[];
        preSensedProfile?: any;
        masterCandidateIndex?: number;
        onSectionProgress?: (update: SectionProgressUpdate) => void;
        runId?: string;
        productFingerprint?: string;

        // ✅ Step5(정본+풀)까지 만든 뒤, Brain/Render 전에 UI 승인 모달을 띄우기 위한 옵션
        stopAfterMasterLock?: boolean;
        // 하드게이트: 4-view + KPI 통과가 아니면 최종 생성 단계 진입 금지
        strictMasterGate?: boolean;
    }
): Promise<PipelineResult> => {
    const telemetry = new PipelineTelemetryTracker();
    const finalizeTelemetry = () => telemetry.finalize();

    const withStep = async <T>(step: string, fn: () => Promise<T>) => {
        telemetry.start(step);
        try {
            const res = await fn();
            telemetry.success(step);
            return res;
        } catch (e) {
            telemetry.error(step, e);
            throw e;
        }
    };

    try {
        let assetPool = options?.existingPool;
        let sensingMeta: AssetMetadata[] = options?.preSensedAssets || [];
        let unifiedProfile = options?.preSensedProfile;

        // -----------------------------------------------------
        // Step 1~5: SENSING & FACTORY (Conditional)
        // -----------------------------------------------------
        if (!assetPool) {
            // ... Regular Flow ...
            if (!files || files.length === 0) throw new Error("No files provided");
            onProgress("Step 1/8: 정규화 중 (Importing & Normalizing)...");
            const normalized = await withStep("STEP1_IMPORT", async () => normalizeInputs(files));
            if (normalized.length === 0) throw new Error("No valid images found");

            // -----------------------------------------------------
            // Step 2: SENSING (Skip if already sensed in UI)
            // -----------------------------------------------------
            if (!sensingMeta || sensingMeta.length === 0) {
                onProgress("Step 2/8: 심층 분석 중 (Sensing & Vision)...");
                const res = await withStep("STEP2_SENSING", async () => analyzeSensing(normalized, productName));
                sensingMeta = res.assets;
                unifiedProfile = res.unifiedProfile;
            } else {
                onProgress("Step 2/8: 분석 데이터 로드됨 (Sensed data cached)...");
                telemetry.skip("STEP2_SENSING", "cached_input");
            }

            // -----------------------------------------------------
            // Step 2B: OCR -> 번역 -> 스키마화
            // -----------------------------------------------------
            onProgress("Step 2B/8: OCR 번역 및 스키마화 (Text Grounding)...");
            const ocrEnriched = await withStep("STEP2B_OCR", async () =>
                enrichWithOcrFacts(normalized, sensingMeta, unifiedProfile, productName)
            );
            sensingMeta = ocrEnriched.assets;
            unifiedProfile = ocrEnriched.unifiedProfile;

            // -----------------------------------------------------
            // Step 3: BRAIN 1차 (Refinement Strategy)
            // -----------------------------------------------------
            onProgress("Step 3/8: 제품 원형 분석 및 전략 수립 (Master Strategy)...");
            const lockedMasterIndex = resolveLockedMasterIndex(options?.runId, options?.productFingerprint);
            const selectedMasterIndex =
                typeof lockedMasterIndex === "number"
                    ? lockedMasterIndex
                    : typeof options?.masterCandidateIndex === "number"
                        ? options.masterCandidateIndex
                        : pickMasterCandidateIndex(sensingMeta, unifiedProfile?.bestShapeAssetIndex);
            if (typeof lockedMasterIndex === "number") {
                console.warn(`[Runner] Using locked master index: ${lockedMasterIndex}`);
            }
            saveLockedMasterIndex(options?.runId, options?.productFingerprint, selectedMasterIndex);
            const refineInstructions = await withStep("STEP3_BRAIN1", async () =>
                planRefinement(sensingMeta, {
                    // 정본 고정 원칙: 제품 재생성은 기본 OFF (Master 단계만 허용)
                    allowProductRegeneration: false,
                    masterCandidateIndex: selectedMasterIndex // user-selected anchor > sensing fallback
                })
            );

            // -----------------------------------------------------
            // Step 4: FACTORY (Master Prototype Reconstruction)
            // -----------------------------------------------------
            let refinedAssets: string[] = [];
            let master: any = undefined;
            if (SKIP_FACTORY_REFINEMENT) {
                onProgress("Step 4/8 [A]: 고속 모드 - Factory 정제 생략 (No-Cutout Fast Path)...");
                telemetry.skip("STEP4_FACTORY", "skip_factory_refinement");
                refinedAssets = normalized.map((a) => a.dataUri).filter(Boolean);
            } else {
                onProgress("Step 4/8 [A]: 정본 고정 (Master Reconstruction & Lock)...");
                const refined = await withStep("STEP4_FACTORY", async () =>
                    executeRefinement(normalized, refineInstructions, sensingMeta, unifiedProfile)
                );
                refinedAssets = refined.refinedAssets;
                master = refined.master;
            }

            // -----------------------------------------------------
            // Step 5: ASSET POOL (Master & Refined Assets)
            // -----------------------------------------------------
            onProgress("Step 5/8 [B]: 유사도 게이트/에셋 풀 구성 (Tracking & Pool)...");
            assetPool = await withStep("STEP5_ASSET_POOL", async () =>
                createAssetPool(
                    normalized,
                    sensingMeta,
                    refinedAssets,
                    master,
                    unifiedProfile?.masterCuts,
                    unifiedProfile?.detailCuts,
                    {
                        runId: options?.runId,
                        productFingerprint: options?.productFingerprint,
                    }
                )
            );
            saveLockedMasterIndex(
                options?.runId,
                options?.productFingerprint,
                assetPool?.master?.sourceIndex
            );

            // -----------------------------------------------------
            // Step 6: MASTER GEN (de-text + multi-view lock)
            // -----------------------------------------------------
            onProgress("Step 6/8: 정본 4뷰 생성 및 게이트 (Master Gen)...");
            assetPool = await withStep("STEP6_MASTER_GEN", async () =>
                finalizeMasterGeneration(assetPool, sensingMeta, normalized, productName, onProgress)
            );

            const masterGatePass = !!assetPool?.masterGate?.pass;
            const strictGate = options?.strictMasterGate !== false && !SKIP_FACTORY_REFINEMENT && !SAAS_FAST_MODE;

            // -----------------------------------------------------
            // UI Approval Gate (Master Lock Complete)
            // -----------------------------------------------------
            if (options?.stopAfterMasterLock) {
                onProgress("🔒 정본 확정 완료: UI 승인 대기 (MASTER_READY)");
                return {
                    success: true,
                    stage: "MASTER_READY",
                    assets: sensingMeta,
                    assetPool,
                    unifiedProfile,
                    telemetry: finalizeTelemetry(),
                };
            }

            if (strictGate && !masterGatePass) {
                throw new Error(`MASTER_GATE_FAILED: ${assetPool?.masterGate?.reasons?.join(",") || "UNKNOWN_REASON"}`);
            }

            // -----------------------------------------------------
            // Step 7: BRAIN 2차 (Section Planning)
            // -----------------------------------------------------
            onProgress("Step 7/8 [C]: 섹션 스펙/기획 (Section Planning)...");
            let draftPlan = await withStep("STEP7_BRAIN2", async () => planSections(assetPool, productName));
            // Step 10: prune/flag evidence tags against extracted specs
            draftPlan = clampEvidenceTags(draftPlan, assetPool);

            // Step 8: CREATE
            onProgress("Step 8/8 [D/E]: 배경 생성 + 정본 합성 + 렌더 (Final Synthesis)...");
            const finalPlan = await withStep("STEP8_CREATE", async () =>
                executeCreate(draftPlan, assetPool, options?.onSectionProgress)
            );

            // -----------------------------------------------------
            // Final: ADAPT
            // -----------------------------------------------------
            onProgress("마무리: 프로젝트 변환 중...");
            const project = await withStep("FINAL_ADAPT", async () => adaptPlanToProject(finalPlan));
            project.assetInventory = sensingMeta;
            project.uploadedFiles = files;
            project.unifiedProfile = unifiedProfile;
            if (assetPool?.master) {
                project.primaryCutoutUrl = assetPool.master.packshotWhite || assetPool.master.alpha;
                project.primaryCutoutIndex = assetPool.master.sourceIndex;
                project.masterBundle = { ...assetPool.master };
                project.pipelineFlags = {
                    ...(project.pipelineFlags || {}),
                    primaryAnchorIndex: assetPool.master.sourceIndex,
                    masterViews: assetPool.masterViews || [],
                    masterGate: assetPool.masterGate,
                    masterQualityReport: assetPool.masterKpi || undefined,
                };
            }
            project.currentStage = PipelineStage.COMPLETED;

            // Step 9: Export
            try {
                telemetry.start("STEP9_EXPORT");
                const { exportTrainingData } = await import("./step9_export");
                await exportTrainingData(project, sensingMeta);
                telemetry.success("STEP9_EXPORT");
            } catch (e) {
                telemetry.error("STEP9_EXPORT", e);
                console.warn("[Runner] Export failed:", e);
            }

            project.pipelineFlags = {
                ...(project.pipelineFlags || {}),
                telemetry: finalizeTelemetry(),
            };

            return {
                success: true,
                project,
                assets: sensingMeta,
                stage: "COMPLETE",
                telemetry: project.pipelineFlags?.telemetry,
            };

        } else {
            onProgress("🔒 Approval Lock Active: Skipping Sensing/Factory (Using cached assets).");
            telemetry.skip("STEP1_IMPORT", "approval_resume");
            telemetry.skip("STEP2_SENSING", "approval_resume");
            telemetry.skip("STEP2B_OCR", "approval_resume");
            telemetry.skip("STEP3_BRAIN1", "approval_resume");
            telemetry.skip("STEP4_FACTORY", "approval_resume");
            telemetry.skip("STEP5_ASSET_POOL", "approval_resume");
            telemetry.skip("STEP6_MASTER_GEN", "approval_resume");
            // Use original assets for inventory display
            sensingMeta = options?.preSensedAssets || [];
            if (options?.strictMasterGate !== false && !assetPool?.masterGate?.pass) {
                throw new Error(`MASTER_GATE_FAILED: ${assetPool?.masterGate?.reasons?.join(",") || "UNKNOWN_REASON"}`);
            }

            // Re-run planning and creation with cached pool
            let draftPlan = await withStep("STEP7_BRAIN2", async () => planSections(assetPool, productName));
            draftPlan = clampEvidenceTags(draftPlan, assetPool);
            const finalPlan = await withStep("STEP8_CREATE", async () =>
                executeCreate(draftPlan, assetPool, options?.onSectionProgress)
            );
            const project = await withStep("FINAL_ADAPT", async () => adaptPlanToProject(finalPlan));
            project.assetInventory = sensingMeta;
            project.uploadedFiles = files;
            if (assetPool?.master) {
                project.primaryCutoutUrl = assetPool.master.packshotWhite || assetPool.master.alpha;
                project.primaryCutoutIndex = assetPool.master.sourceIndex;
                project.masterBundle = { ...assetPool.master };
                project.pipelineFlags = {
                    ...(project.pipelineFlags || {}),
                    primaryAnchorIndex: assetPool.master.sourceIndex,
                    masterViews: assetPool.masterViews || [],
                    masterGate: assetPool.masterGate,
                    masterQualityReport: assetPool.masterKpi || undefined,
                };
            }
            telemetry.skip("STEP9_EXPORT", "resume_path");
            project.pipelineFlags = {
                ...(project.pipelineFlags || {}),
                telemetry: finalizeTelemetry(),
            };
            project.currentStage = PipelineStage.COMPLETED;

            return {
                success: true,
                project,
                assets: sensingMeta,
                stage: "COMPLETE",
                telemetry: project.pipelineFlags?.telemetry,
            };
        }

    } catch (e: any) {
        console.error("[Pipeline Runner] Critical Error:", e);
        return {
            success: false,
            error: e.message || "Unknown error occurred",
            stage: "ERROR",
            telemetry: finalizeTelemetry(),
        };
    }
};
