// services/templates/baseTemplates.ts
// V68 기본 템플릿: 국제 이커머스(Amazon, IKEA) 패턴 기반

export interface SectionRole {
    role: "HERO" | "USAGE" | "DETAIL" | "COMPARISON" | "PROBLEM_SOLUTION" | "SPEC" | "TRUST" | "CTA";
    title: string;
    description: string;
    visualHint: string;
    aspectRatio: "1:1" | "4:3" | "16:9" | "3:1" | "4:1";
    textPosition: "LEFT" | "CENTER" | "RIGHT" | "OVERLAY";
}

export interface BaseTemplate {
    id: string;
    name: string;
    nameKo: string;
    category: string;
    description: string;
    roles: SectionRole[];
}

// =========================================================
// 🎯 5대 기본 템플릿 (국제 표준 기반)
// =========================================================

export const BASE_TEMPLATES: BaseTemplate[] = [
    // ---------------------------------------------------------
    // 1. 프리미엄 홈 제품 (가구/인테리어)
    // ---------------------------------------------------------
    {
        id: "premium_home",
        name: "Premium Home & Living",
        nameKo: "프리미엄 홈 리빙",
        category: "HOME",
        description: "IKEA/Wayfair 스타일. 공간 연출 중심, 라이프스타일 강조.",
        roles: [
            { role: "HERO", title: "히어로 (첫인상)", description: "제품이 놓인 완벽한 공간", visualHint: "Bright living room, natural light, styled space", aspectRatio: "16:9", textPosition: "OVERLAY" },
            { role: "USAGE", title: "사용 시나리오", description: "실제 사용 모습 (사람 포함 가능)", visualHint: "Person using product in daily life", aspectRatio: "4:3", textPosition: "LEFT" },
            { role: "DETAIL", title: "디테일 컷", description: "질감, 소재, 마감 클로즈업", visualHint: "Macro shot of texture, stitching, material", aspectRatio: "1:1", textPosition: "RIGHT" },
            { role: "SPEC", title: "규격/스펙", description: "치수, 무게, 구성품", visualHint: "Clean infographic, dimensions, icons", aspectRatio: "4:3", textPosition: "CENTER" },
            { role: "TRUST", title: "신뢰 요소", description: "인증, 리뷰, 보증", visualHint: "Badges, certifications, customer quotes", aspectRatio: "3:1", textPosition: "CENTER" },
        ],
    },

    // ---------------------------------------------------------
    // 2. 생활용품 (욕실/주방/수납)
    // ---------------------------------------------------------
    {
        id: "daily_essentials",
        name: "Daily Essentials",
        nameKo: "생활 필수품",
        category: "DAILY",
        description: "Amazon A+ 스타일. 기능/문제해결 중심, 비교 차트 포함.",
        roles: [
            { role: "HERO", title: "히어로 (제품 소개)", description: "깨끗한 배경의 제품 정면", visualHint: "Product on white/gradient background, studio lighting", aspectRatio: "1:1", textPosition: "CENTER" },
            { role: "PROBLEM_SOLUTION", title: "문제 → 해결", description: "기존 불편함 vs 이 제품의 해결", visualHint: "Before/After split image, red X vs green check", aspectRatio: "4:3", textPosition: "LEFT" },
            { role: "USAGE", title: "사용법 안내", description: "설치 또는 사용 단계 시각화", visualHint: "Step 1, 2, 3 icons with short text", aspectRatio: "4:3", textPosition: "CENTER" },
            { role: "DETAIL", title: "디테일/기능", description: "핵심 기능 포인트 3~4개", visualHint: "Annotated product image with callouts", aspectRatio: "1:1", textPosition: "RIGHT" },
            { role: "COMPARISON", title: "비교 (선택 유도)", description: "경쟁사 또는 라인업 비교", visualHint: "Comparison table, checkmarks", aspectRatio: "4:3", textPosition: "CENTER" },
        ],
    },

    // ---------------------------------------------------------
    // 3. 패션/뷰티 (착용컷 필수)
    // ---------------------------------------------------------
    {
        id: "fashion_beauty",
        name: "Fashion & Beauty",
        nameKo: "패션 & 뷰티",
        category: "FASHION",
        description: "착용/사용 모습 필수. 모델컷 중심, 컬러 옵션 강조.",
        roles: [
            { role: "HERO", title: "히어로 (착용컷)", description: "모델 착용 풀샷", visualHint: "Model wearing product, lifestyle setting", aspectRatio: "4:3", textPosition: "OVERLAY" },
            { role: "DETAIL", title: "디테일 컷", description: "소재, 디자인 포인트 클로즈업", visualHint: "Close-up of fabric, pattern, button", aspectRatio: "1:1", textPosition: "LEFT" },
            { role: "USAGE", title: "스타일링 예시", description: "다양한 코디/사용 예시", visualHint: "Grid of 3-4 styling options", aspectRatio: "1:1", textPosition: "CENTER" },
            { role: "SPEC", title: "사이즈 가이드", description: "치수, 핏 정보", visualHint: "Size chart, model info (height, size worn)", aspectRatio: "4:3", textPosition: "CENTER" },
            { role: "CTA", title: "구매 유도", description: "컬러 옵션 + 한정 수량 강조", visualHint: "Color swatches, urgency badge", aspectRatio: "3:1", textPosition: "CENTER" },
        ],
    },

    // ---------------------------------------------------------
    // 4. 전자제품/가전 (스펙 중심)
    // ---------------------------------------------------------
    {
        id: "electronics",
        name: "Electronics & Appliances",
        nameKo: "전자제품 & 가전",
        category: "ELECTRONICS",
        description: "기술 스펙 중심. 기능 다이어그램, 비교 차트 필수.",
        roles: [
            { role: "HERO", title: "히어로 (제품 정면)", description: "제품 전체 모습, 프리미엄 느낌", visualHint: "Product on dark/gradient background, sleek lighting", aspectRatio: "16:9", textPosition: "OVERLAY" },
            { role: "DETAIL", title: "핵심 기능", description: "3~5개 주요 기능 포인트", visualHint: "Annotated image with feature callouts", aspectRatio: "4:3", textPosition: "LEFT" },
            { role: "USAGE", title: "사용 시나리오", description: "실 사용 환경 연출", visualHint: "Product in use, modern home setting", aspectRatio: "4:3", textPosition: "RIGHT" },
            { role: "SPEC", title: "기술 사양", description: "상세 스펙 테이블", visualHint: "Clean table, icons for specs", aspectRatio: "4:3", textPosition: "CENTER" },
            { role: "COMPARISON", title: "모델 비교", description: "라인업 내 비교 또는 경쟁사 비교", visualHint: "Comparison chart with checkmarks", aspectRatio: "4:3", textPosition: "CENTER" },
            { role: "TRUST", title: "인증/보증", description: "KC 인증, AS 정보, 에너지 등급", visualHint: "Certification badges, warranty info", aspectRatio: "3:1", textPosition: "CENTER" },
        ],
    },

    // ---------------------------------------------------------
    // 5. 식품/건강 (성분/효능 중심)
    // ---------------------------------------------------------
    {
        id: "food_health",
        name: "Food & Health",
        nameKo: "식품 & 건강",
        category: "FOOD",
        description: "성분/효능 중심. 신뢰감, 원산지, 인증 강조.",
        roles: [
            { role: "HERO", title: "히어로 (제품 연출)", description: "제품 + 원재료 함께 연출", visualHint: "Product with fresh ingredients, clean background", aspectRatio: "4:3", textPosition: "OVERLAY" },
            { role: "DETAIL", title: "핵심 성분/효능", description: "3~4개 주요 성분 및 효능 설명", visualHint: "Icons with ingredient names, benefit descriptions", aspectRatio: "4:3", textPosition: "LEFT" },
            { role: "USAGE", title: "섭취/사용 방법", description: "복용량, 타이밍, 권장 방법", visualHint: "Step-by-step icons, dosage info", aspectRatio: "4:3", textPosition: "CENTER" },
            { role: "TRUST", title: "원산지/인증", description: "HACCP, 유기농 인증, 원산지 정보", visualHint: "Map, certification badges, farm image", aspectRatio: "4:3", textPosition: "RIGHT" },
            { role: "SPEC", title: "영양 정보", description: "영양성분표, 알러지 정보", visualHint: "Nutrition facts table, clean layout", aspectRatio: "4:3", textPosition: "CENTER" },
        ],
    },
];

// =========================================================
// Helper: 템플릿 선택
// =========================================================
export const getTemplateById = (id: string): BaseTemplate | undefined => {
    return BASE_TEMPLATES.find((t) => t.id === id);
};

export const getTemplatesByCategory = (category: string): BaseTemplate[] => {
    return BASE_TEMPLATES.filter((t) => t.category === category);
};

export const getAllTemplates = (): BaseTemplate[] => {
    return BASE_TEMPLATES;
};
