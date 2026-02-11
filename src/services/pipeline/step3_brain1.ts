// services/pipeline/step3_brain1.ts
import { getGeminiClient, MODELS } from "../core/geminiClient";
import type { AssetMetadata } from "../../types";

export interface RefineInstruction {
    assetIndex: number;
    action: "inpaint_text" | "inpaint_watermark" | "outpaint_extend" | "regenerate_product" | "reconstruct" | "use_as_is";
    reason: string;
    params?: any;
}

/**
 * Step 3: BRAIN 1차 - 정제 전략 수립
 * Error Rate Goal: 0% (Logic based decision)
 */
// Brain Decision Logic: Text Area Ratio
const calculateTextRatio = (asset: AssetMetadata): number => {
    // SENSING 단계에서 boundingBox(xywh) 정보를 가져왔다고 가정.
    // 현재는 Mock으로 asset.overlayTextFacts.hasLargeOverlay 등을 참고하여 추정.
    if (!asset.overlayTextFacts) return 0;

    // 만약 큰 텍스트라고 표시되어 있으면 대략 25% 가정
    if (asset.overlayTextFacts.hasLargeOverlay) return 25;

    // 텍스트가 조금 있으면 5% 가정 (Default)
    if (asset.issues?.hasChineseText || asset.issues?.hasWatermark) return 5;

    return 0;
};

export interface RefinementOptions {
    allowProductRegeneration?: boolean;
    masterCandidateIndex?: number; // 🟢 NEW: Guided by Sensing
}

export const planRefinement = async (
    assets: AssetMetadata[],
    options: RefinementOptions = {}
): Promise<RefineInstruction[]> => {
    const allowProductRegeneration = options.allowProductRegeneration === true;
    const masterIdx = options.masterCandidateIndex;

    return assets.map(asset => {
        const issues = asset.issues || {};
        const textRatio = calculateTextRatio(asset); // 0 ~ 100 (%)

        // 🟢 Master Selection: Override everything for the chosen prototype candidate
        if (masterIdx !== undefined && Number(asset.fileIndex) === Number(masterIdx)) {
            return {
                assetIndex: asset.fileIndex,
                action: "reconstruct",
                reason: "Selected by Sensing as best Master Prototype candidate",
                params: { holistic: true }
            };
        }

        console.log(`[Brain 1] Assessing Asset ${asset.fileIndex}: Text Ratio ~${textRatio}%`);

        // 1. 텍스트/워터마크 처리 (비율 기반 분기)
        if (textRatio > 0) {
            // Case A: 8% 미만 (가벼운 텍스트) -> 단순 Inpaint
            if (textRatio < 8) {
                return {
                    assetIndex: asset.fileIndex,
                    action: "inpaint_text",
                    reason: `Low text density (${textRatio}%) - Safe to inpaint`,
                    params: { method: "simple_inpaint" }
                };
            }
            // Case B: 8% ~ 20% (중간) -> Inpaint + Flux 보정
            else if (textRatio < 20) {
                return {
                    assetIndex: asset.fileIndex,
                    action: "inpaint_text",
                    reason: `Medium text density (${textRatio}%) - Inpaint with Flux Refine`,
                    params: { method: "flux_refine" } // Factory에서 처리
                };
            }
            // Case C: 20% 이상 (과도한 텍스트) -> 재생성 (지우기 금지)
            else {
                if (allowProductRegeneration) {
                    return {
                        assetIndex: asset.fileIndex,
                        action: "regenerate_product",
                        reason: `High text density (${textRatio}%) - Redraw allowed by approval.`,
                        params: { method: "product_photography", approvalFlag: true }
                    };
                }
                return {
                    assetIndex: asset.fileIndex,
                    action: "use_as_is",
                    reason: `High text density (${textRatio}%) - Product regeneration disabled (D0)`,
                    params: { approvalFlag: false }
                };
            }
        }

        // 2. 이미지가 너무 작거나 잘렸으면
        if (issues.isCropped || issues.isBlurred) {
            if (issues.isCropped) {
                return {
                    assetIndex: asset.fileIndex,
                    action: "outpaint_extend",
                    reason: "Image is cropped (background extension only)",
                    params: { backgroundOnly: true }
                };
            }
            if (allowProductRegeneration) {
                return {
                    assetIndex: asset.fileIndex,
                    action: "regenerate_product",
                    reason: "Image is blurred (regeneration allowed)",
                    params: { method: "product_photography", approvalFlag: true }
                };
            }
            return {
                assetIndex: asset.fileIndex,
                action: "use_as_is",
                reason: "Image is blurred but regeneration disabled (D0)"
            };
        }

        // 3. 문제 없으면 그대로 사용
        return {
            assetIndex: asset.fileIndex,
            action: "use_as_is",
            reason: "High quality, clean image"
        };
    });
};
