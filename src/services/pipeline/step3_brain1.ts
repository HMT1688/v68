// services/pipeline/step3_brain1.ts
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

const resolveSourceIndex = (asset: AssetMetadata): number =>
    typeof asset.sourceFileIndex === "number" && Number.isFinite(asset.sourceFileIndex)
        ? Number(asset.sourceFileIndex)
        : Number(asset.fileIndex);

const actionPriority: Record<RefineInstruction["action"], number> = {
    reconstruct: 100,
    regenerate_product: 90,
    outpaint_extend: 80,
    inpaint_text: 70,
    inpaint_watermark: 60,
    use_as_is: 10,
};

const decideInstructionForAsset = (
    asset: AssetMetadata,
    allowProductRegeneration: boolean
): RefineInstruction => {
    const issues = asset.issues || {};
    const textRatio = calculateTextRatio(asset); // 0 ~ 100 (%)
    const sourceIndex = resolveSourceIndex(asset);

    console.log(`[Brain 1] Assessing Asset ${asset.fileIndex} (src=${sourceIndex}): Text Ratio ~${textRatio}%`);

    // 1. 텍스트/워터마크 처리 (비율 기반 분기)
    if (textRatio > 0) {
        if (textRatio < 8) {
            return {
                assetIndex: sourceIndex,
                action: "inpaint_text",
                reason: `Low text density (${textRatio}%) - Safe to inpaint`,
                params: { method: "simple_inpaint" }
            };
        } else if (textRatio < 20) {
            return {
                assetIndex: sourceIndex,
                action: "inpaint_text",
                reason: `Medium text density (${textRatio}%) - Inpaint with Flux Refine`,
                params: { method: "flux_refine" }
            };
        } else {
            if (allowProductRegeneration) {
                return {
                    assetIndex: sourceIndex,
                    action: "regenerate_product",
                    reason: `High text density (${textRatio}%) - Redraw allowed by approval.`,
                    params: { method: "product_photography", approvalFlag: true }
                };
            }
            return {
                assetIndex: sourceIndex,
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
                assetIndex: sourceIndex,
                action: "outpaint_extend",
                reason: "Image is cropped (background extension only)",
                params: { backgroundOnly: true }
            };
        }
        if (allowProductRegeneration) {
            return {
                assetIndex: sourceIndex,
                action: "regenerate_product",
                reason: "Image is blurred (regeneration allowed)",
                params: { method: "product_photography", approvalFlag: true }
            };
        }
        return {
            assetIndex: sourceIndex,
            action: "use_as_is",
            reason: "Image is blurred but regeneration disabled (D0)"
        };
    }

    // 3. 문제 없으면 그대로 사용
    return {
        assetIndex: sourceIndex,
        action: "use_as_is",
        reason: "High quality, clean image"
    };
};

export const planRefinement = async (
    assets: AssetMetadata[],
    options: RefinementOptions = {}
): Promise<RefineInstruction[]> => {
    const allowProductRegeneration = options.allowProductRegeneration === true;
    const masterIdx = options.masterCandidateIndex;

    const masterAsset = typeof masterIdx === "number"
        ? assets.find((asset) =>
            Number(asset.fileIndex) === Number(masterIdx) ||
            Number(asset.sourceFileIndex) === Number(masterIdx)
        )
        : undefined;
    const masterSourceIdx =
        typeof masterIdx === "number"
            ? (masterAsset ? resolveSourceIndex(masterAsset) : Number(masterIdx))
            : undefined;

    const bySource = new Map<number, RefineInstruction>();
    for (const asset of assets) {
        const sourceIndex = resolveSourceIndex(asset);
        const next = decideInstructionForAsset(asset, allowProductRegeneration);
        next.assetIndex = sourceIndex;

        if (typeof masterSourceIdx === "number" && sourceIndex === masterSourceIdx) {
            bySource.set(sourceIndex, {
                assetIndex: sourceIndex,
                action: "reconstruct",
                reason: "Selected by Sensing as best Master Prototype candidate",
                params: { holistic: true }
            });
            continue;
        }

        const prev = bySource.get(sourceIndex);
        if (!prev || actionPriority[next.action] > actionPriority[prev.action]) {
            bySource.set(sourceIndex, next);
        }
    }

    if (typeof masterSourceIdx === "number" && !bySource.has(masterSourceIdx)) {
        bySource.set(masterSourceIdx, {
            assetIndex: masterSourceIdx,
            action: "reconstruct",
            reason: "Selected by Sensing as best Master Prototype candidate",
            params: { holistic: true }
        });
    }

    return Array.from(bySource.values()).sort((a, b) => a.assetIndex - b.assetIndex);
};
