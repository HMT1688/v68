// services/pipeline/step9_export.ts
import { getGcsAccessToken } from "../core/gcsAuth";
import type { Project, AssetMetadata } from "../../types";
// Import key directly (assuming file exists in root relative to this file)
// Note: In Vite, importing JSON outside src might need config, but often works if allowed.
// If it fails, we might need to move the key to src/assets or similar.
// For now, let's try dynamic import or assume user moved it, 
// OR simpler: Just paste the key logic or require the user to provides it.
// Wait, for this prototype, let's try to import it relative to project root.
import serviceAccount from "../../../hmt-main-server-08d41c20fdc0.json";

const BUCKET_NAME = "coupangpage";

// [V68] Step 9 toggle (Default: false)
const ENABLE_EXPORT =
    ((import.meta as any).env?.VITE_ENABLE_EXPORT as string | undefined) === "true";

// Helper: GCS Upload
async function uploadToGcs(token: string, path: string, content: any, contentType: string = "application/json") {
    const url = `https://storage.googleapis.com/upload/storage/v1/b/${BUCKET_NAME}/o?uploadType=media&name=${path}`;
    const body = typeof content === "string" ? content : JSON.stringify(content, null, 2);

    const response = await fetch(url, {
        method: "POST",
        headers: {
            "Authorization": `Bearer ${token}`,
            "Content-Type": contentType
        },
        body: body
    });

    if (!response.ok) throw new Error(`Upload failed (${path}): ${response.statusText}`);
    console.log(`[GCS] Uploaded: gs://${BUCKET_NAME}/${path}`);
    return `gs://${BUCKET_NAME}/${path}`;
}

/**
 * Step 9: GCS EXPORT - 구조화된 저장 (Tree Storage)
 * "저장은 트리로, 결과는 락으로"
 */
export const exportTrainingData = async (
    project: Project,
    assets: AssetMetadata[] // Sensing Results
) => {
    // [V68] Guard: Entry point check
    if (!ENABLE_EXPORT) {
        console.log("[Export] skipped (VITE_ENABLE_EXPORT=false)");
        return { success: true, skipped: true };
    }

    try {
        console.log("[Export] Starting Structured GCS Export...");
        const token = await getGcsAccessToken(serviceAccount);
        const timestamp = Date.now();
        const productSlug = project.productName.replace(/\s+/g, "_") || `untitled_${timestamp}`;
        const basePath = `${productSlug}/${timestamp}`; // Versioning by Timestamp

        // 1. Source (원본 보존)
        // - original_images (여기서는 메타데이터와 링크만 저장. 실제 이미지는 별도 업로드 필요 시 구현)
        // - extracted_text.json
        await uploadToGcs(token, `${basePath}/source/extracted_text.json`, {
            assets: assets.map(a => ({
                id: a.fileIndex,
                overlayText: a.overlayTextFacts,
                issues: a.issues
            }))
        });

        // 2. Factory (중간 자산)
        // - cutout, inpaint, outpaint, rebuild
        // assets 배열에서 각 상태를 추적할 수 있다면 여기서 분기 저장.
        // 현재는 AssetPool 정보가 project 객체 안에는 없으므로(Runner 스코프),
        // Runner에서 넘겨준 assets 정보 등을 활용해 구조만 잡음.
        await uploadToGcs(token, `${basePath}/factory/asset_metadata.json`, project.assetInventory);

        // 3. Planning (기획)
        // - brain_layout.json
        if (project.plan) {
            await uploadToGcs(token, `${basePath}/planning/brain_layout.json`, project.plan);
        }

        // 4. Pages (최종 결과)
        // - draft.json (Konva Input Schema 호환)
        const konvaSchema = {
            page: 1,
            background: "#ffffff",
            layers: project.plan?.sections.map(s => ({
                type: "image",
                asset: s.content?.image,
                text: s.content?.title,
                // ... map other props
            }))
        };
        await uploadToGcs(token, `${basePath}/pages/page_01/draft.json`, konvaSchema);

        // 5. Lineage (추적성)
        // "이 최종 PNG가 어떤 중간 자산에서 왔는지"
        const lineage = {
            productId: productSlug,
            timestamp,
            sourceMap: assets.map(a => ({ id: a.fileIndex, origin: `asset_${a.fileIndex}` })),
            factoryMap: project.assetInventory, // 중간 자산 상태
            finalComposition: project.plan?.sections.map(s => ({
                sectionId: s.id,
                usedAsset: s.content?.image,
                originSourceId: "trace_back_logic_needed" // 추후 매핑 필요
            }))
        };
        await uploadToGcs(token, `${basePath}/lineage.json`, lineage);

        console.log("[Export] All data exported successfully to structure.");
        return { success: true, basePath };

    } catch (e) {
        console.error("[Export] Failed to export data:", e);
        return { success: false, error: e };
    }
};
