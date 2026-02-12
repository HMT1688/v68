// services/pipeline/adapter.ts
import { PipelineStage, type Plan, type Project, type Section } from "../../types";

/**
 * ADAPTER: Pipeline Plan -> App Project State
 * Error Rate Goal: 0% (Strict Null Checking & Default Value Injection)
 */
export const adaptPlanToProject = (plan: Plan): Project => {
    // 1. 섹션 변환 (Safe Mapping)
    const safeSections: Section[] = (plan.sections || []).map(s => ({
        id: s.id || `section_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
        type: s.type || "INFO",
        title: s.content?.title || plan.productName || "Untitled Section", // Legacy field
        copy: s.content?.description || "", // Legacy field
        content: {
            title: s.content?.title || "",
            subHeading: s.content?.subHeading || "",
            description: s.content?.description || "",
            image: s.content?.image || "",
            features: s.content?.features || [],
            specs: s.content?.specs || [],
            direction: s.content?.direction || "left"
        },
        layout: s.layout || "text_block_v1",
        textBlocks: s.textBlocks || [],
        generationParams: s.generationParams,
        templateId: s.templateId,
        templateClass: s.templateClass,
        templateSlots: s.templateSlots,
        layerStack: s.layerStack,
        assetOrder: s.assetOrder,
        imageLayers: s.imageLayers,                                       // [V68 Fix] Step 8 레이어 보존
        imageUrl: s.content?.image || (s as any).imageUrl || "",          // [V68 Fix] content.image → imageUrl 매핑

        // Backward Compatibility Defaults
        aspectRatio: s.aspectRatio || "1:1",                              // [V68 Fix] 원본 비율 유지
        isGenerating: false,
        sourceFileIndex: 0
    }));

    // 2. 프로젝트 객체 조립
    return {
        productName: plan.productName || "Untitled Product",
        // 기존 상태 유지하면서 plan만 교체
        // 실제로는 App.tsx에서 prevProject와 합치겠지만, 여기서는 Plan 기반의 새 객체 반환
        plan: {
            productName: plan.productName,
            sections: safeSections,
            metadata: plan.metadata,
        },
        // 메타데이터 등 부가 정보는 필요시 추가
        currentStage: PipelineStage.COMPLETED,
        assetInventory: [], // 이건 별도로 채워야 함 (Asset Pool에서)
    } as unknown as Project; // 타입 단언 (일부 필드 생략 가능성 있음)
};
