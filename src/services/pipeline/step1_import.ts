// services/pipeline/step1_import.ts
import { fileToPart } from "../core/utils";

export interface NormalizedAsset {
    file: File;
    dataUri: string;
    meta: {
        width: number;
        height: number;
        format: string;
        sizeBytes: number;
        isValid: boolean;
        issues: string[];
        fileIndex?: number; // Added for tracking
    };
}

/**
 * Step 1: IMPORT - 입력 정규화 및 유효성 검사
 * Error Rate Goal: 0% (Strict Validation)
 */
export const normalizeInputs = async (files: File[]): Promise<NormalizedAsset[]> => {
    const normalized: NormalizedAsset[] = [];

    for (const file of files) {
        // 1. 기본 파일 체크
        if (!file.type.startsWith("image/")) {
            console.warn(`[Import] Skipping non-image file: ${file.name}`);
            continue;
        }

        try {
            // 2. 데이터 로딩 + 이미지 메타데이터 추출
            const part = await fileToPart(file);
            const dataUri = `data:${part.inlineData.mimeType};base64,${part.inlineData.data}`;

            const img = new Image();
            img.src = dataUri;
            await new Promise((resolve) => (img.onload = resolve));

            const issues: string[] = [];

            // 3. 품질 검문 (Validation)
            if (img.width < 500 || img.height < 500) {
                issues.push("low_resolution"); // 경고만 하고 통과 (나중에 업스케일링 가능)
            }

            if (file.size > 10 * 1024 * 1024) {
                issues.push("large_file_size"); // 10MB 이상
            }

            // 4. 포맷 통일 (Normalization) - TODO: 만약 HEIC 등이면 여기서 변환

            normalized.push({
                file,
                dataUri,
                meta: {
                    width: img.width,
                    height: img.height,
                    format: file.type,
                    sizeBytes: file.size,
                    isValid: true,
                    issues
                }
            });

        } catch (e) {
            console.error(`[Import] Failed to process ${file.name}:`, e);
            // 여기서 터지면 아예 리스트에 안 넣음 (Self-Healing)
        }
    }

    return normalized;
};
