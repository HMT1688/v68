import type { RawManifest } from "../types";

const CATEGORY_KEYWORDS: Record<string, string[]> = {
    CANE: ["지팡이", "보행", "워킹스틱", "walking", "cane", "stick"],
    MAT: ["매트", "발매트", "러그", "카펫", "mat", "rug", "carpet"],
    CABLE: ["케이블", "충전선", "전선", "usb", "cable", "cord", "wire", "adapter", "젠더"],
    BEDDING: ["침구", "이불", "베개", "매트리스", "bedding", "blanket", "pillow", "mattress"],
    PET: ["반려", "강아지", "고양이", "펫", "pet", "dog", "cat"],
    BEAUTY: ["화장", "뷰티", "미용", "beauty", "cosmetic", "skincare"],
};

const STOPWORDS = new Set([
    "general",
    "category",
    "product",
    "item",
    "etc",
    "unknown",
    "기타",
    "일반",
    "제품",
    "상품",
]);

const normalize = (value: string) => String(value || "").toLowerCase();

const tokenize = (value: string): Set<string> => {
    const matches = normalize(value).match(/[a-z0-9가-힣]+/g) || [];
    return new Set(
        matches
            .map((t) => t.trim())
            .filter((t) => t.length >= 2)
            .filter((t) => !STOPWORDS.has(t))
    );
};

const inferCategory = (value: string): { label: string; score: number } => {
    const text = normalize(value);
    let best = { label: "UNKNOWN", score: 0 };
    Object.entries(CATEGORY_KEYWORDS).forEach(([label, keywords]) => {
        const score = keywords.reduce((acc, kw) => (text.includes(kw) ? acc + 1 : acc), 0);
        if (score > best.score) best = { label, score };
    });
    return best;
};

const jaccard = (a: Set<string>, b: Set<string>) => {
    if (a.size === 0 || b.size === 0) return 0;
    let inter = 0;
    a.forEach((token) => {
        if (b.has(token)) inter += 1;
    });
    const union = new Set([...Array.from(a), ...Array.from(b)]).size;
    return union > 0 ? inter / union : 0;
};

export interface SensingDriftCheckInput {
    productName: string;
    rawManifest?: RawManifest | null;
    sensedCategory?: string | null;
    threshold?: number;
}

export interface SensingDriftCheckResult {
    drift: boolean;
    similarity: number;
    expectedCategory: string;
    sensedCategory: string;
    method: "keyword_map" | "token_jaccard" | "expected_unknown";
}

export const checkSensingDrift = ({
    productName,
    rawManifest,
    sensedCategory,
    threshold = 0.34,
}: SensingDriftCheckInput): SensingDriftCheckResult => {
    const manifestText = [
        productName || "",
        ...(rawManifest?.files || []).map((f) => f?.name || ""),
    ].join(" ");
    const sensed = String(sensedCategory || "").trim();

    const expected = inferCategory(manifestText);
    const inferredSensed = inferCategory(sensed);

    if (expected.score === 0) {
        return {
            drift: false,
            similarity: 1,
            expectedCategory: "UNKNOWN",
            sensedCategory: inferredSensed.label,
            method: "expected_unknown",
        };
    }

    let similarity = 0;
    let method: SensingDriftCheckResult["method"] = "keyword_map";

    if (inferredSensed.score > 0) {
        similarity = expected.label === inferredSensed.label ? 1 : 0;
    } else {
        method = "token_jaccard";
        similarity = jaccard(tokenize(manifestText), tokenize(sensed));
    }

    return {
        drift: similarity < threshold,
        similarity,
        expectedCategory: expected.label,
        sensedCategory: inferredSensed.label,
        method,
    };
};

