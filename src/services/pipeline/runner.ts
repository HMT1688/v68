// services/pipeline/runner.ts
import { normalizeInputs } from "./step1_import";
import { analyzeSensing } from "./step2_sensing";
import { planRefinement } from "./step3_brain1";
import { executeRefinement } from "./step4_factory";
import { createAssetPool } from "./step5_assets";
// import { popupApproval } from "./step6_popup"; // UI 단계라 Runner에서는 건너뜀 (App.tsx에서 제어)
import { planSections } from "./step7_brain2";
import { executeCreate, type SectionProgressUpdate } from "./step8_create";
import { adaptPlanToProject } from "./adapter";
import { PipelineStage, type Project, type AssetMetadata } from "../../types";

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

        // ✅ Step5(정본+풀)까지 만든 뒤, Brain/Render 전에 UI 승인 모달을 띄우기 위한 옵션
        stopAfterMasterLock?: boolean;
    }
): Promise<PipelineResult> => {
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
            const normalized = await normalizeInputs(files);
            if (normalized.length === 0) throw new Error("No valid images found");

            // -----------------------------------------------------
            // Step 2: SENSING (Skip if already sensed in UI)
            // -----------------------------------------------------
            if (!sensingMeta || sensingMeta.length === 0) {
                onProgress("Step 2/8: 심층 분석 중 (Sensing & Vision)...");
                const res = await analyzeSensing(normalized, productName);
                sensingMeta = res.assets;
                unifiedProfile = res.unifiedProfile;
            } else {
                onProgress("Step 2/8: 분석 데이터 로드됨 (Sensed data cached)...");
            }

            // -----------------------------------------------------
            // Step 3: BRAIN 1차 (Refinement Strategy)
            // -----------------------------------------------------
            onProgress("Step 3/8: 제품 원형 분석 및 전략 수립 (Master Strategy)...");
            const selectedMasterIndex =
                typeof options?.masterCandidateIndex === "number"
                    ? options.masterCandidateIndex
                    : unifiedProfile?.bestShapeAssetIndex;
            const refineInstructions = await planRefinement(sensingMeta, {
                // 정본 고정 원칙: 제품 재생성은 기본 OFF (Master 단계만 허용)
                allowProductRegeneration: false,
                masterCandidateIndex: selectedMasterIndex // user-selected anchor > sensing fallback
            });

            // -----------------------------------------------------
            // Step 4: FACTORY (Master Prototype Reconstruction)
            // -----------------------------------------------------
            onProgress("Step 4/8 [A]: 정본 고정 (Master Reconstruction & Lock)...");
            const { refinedAssets, master } = await executeRefinement(normalized, refineInstructions, sensingMeta, unifiedProfile);

            // -----------------------------------------------------
            // Step 5: ASSET POOL (Master & Refined Assets)
            // -----------------------------------------------------
            onProgress("Step 5/8 [B]: 유사도 게이트/에셋 풀 구성 (Tracking & Pool)...");
            assetPool = await createAssetPool(normalized, sensingMeta, refinedAssets, master, unifiedProfile?.masterCuts);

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
                };
            }

            // -----------------------------------------------------
            // Step 7: BRAIN 2차 (Section Planning)
            // -----------------------------------------------------
            onProgress("Step 7/8 [C]: 섹션 스펙/기획 (Section Planning)...");
            let draftPlan = await planSections(assetPool, productName);
            // Step 10: prune/flag evidence tags against extracted specs
            draftPlan = clampEvidenceTags(draftPlan, assetPool);

            // Step 8: CREATE
            onProgress("Step 8/8 [D/E]: 배경 생성 + 정본 합성 + 렌더 (Final Synthesis)...");
            const finalPlan = await executeCreate(draftPlan, assetPool, options?.onSectionProgress);

            // -----------------------------------------------------
            // Final: ADAPT
            // -----------------------------------------------------
            onProgress("마무리: 프로젝트 변환 중...");
            const project = adaptPlanToProject(finalPlan);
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
                    masterQualityReport: assetPool.masterKpi || undefined,
                };
            }
            project.currentStage = PipelineStage.COMPLETED;

            // Step 9: Export
            try {
                const { exportTrainingData } = await import("./step9_export");
                await exportTrainingData(project, sensingMeta);
            } catch (e) {
                console.warn("[Runner] Export failed:", e);
            }

            return {
                success: true,
                project,
                assets: sensingMeta,
                stage: "COMPLETE"
            };

        } else {
            onProgress("🔒 Approval Lock Active: Skipping Sensing/Factory (Using cached assets).");
            // Use original assets for inventory display
            sensingMeta = options?.preSensedAssets || [];

            // Re-run planning and creation with cached pool
            let draftPlan = await planSections(assetPool, productName);
            draftPlan = clampEvidenceTags(draftPlan, assetPool);
            const finalPlan = await executeCreate(draftPlan, assetPool, options?.onSectionProgress);
            const project = adaptPlanToProject(finalPlan);
            project.assetInventory = sensingMeta;
            project.uploadedFiles = files;
            if (assetPool?.master) {
                project.primaryCutoutUrl = assetPool.master.packshotWhite || assetPool.master.alpha;
                project.primaryCutoutIndex = assetPool.master.sourceIndex;
                project.masterBundle = { ...assetPool.master };
                project.pipelineFlags = {
                    ...(project.pipelineFlags || {}),
                    primaryAnchorIndex: assetPool.master.sourceIndex,
                    masterQualityReport: assetPool.masterKpi || undefined,
                };
            }
            project.currentStage = PipelineStage.COMPLETED;

            return {
                success: true,
                project,
                assets: sensingMeta,
                stage: "COMPLETE"
            };
        }

    } catch (e: any) {
        console.error("[Pipeline Runner] Critical Error:", e);
        return {
            success: false,
            error: e.message || "Unknown error occurred",
            stage: "ERROR"
        };
    }
};
