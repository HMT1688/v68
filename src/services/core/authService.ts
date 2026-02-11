import { GoogleGenerativeAI } from "@google/generative-ai";
import { MODELS } from "./geminiClient";
import { getFalKey } from "./falClient";

// ----------------------------
// Google (Gemini) quick ping
// ----------------------------
export const testConnection = async (apiKey: string): Promise<boolean> => {
    try {
        const genAI = new GoogleGenerativeAI(apiKey);
        const model = genAI.getGenerativeModel({ model: MODELS.SENSING });
        await model.generateContent("test");
        return true;
    } catch (e: any) {
        console.error("Google connection test failed:", e.message || e);
        // Alert specific error if useful (optional)
        return false;
    }
};

// ----------------------------
// FAL: (A) 0-cost ping (Proxy Health Check)
// ----------------------------
export const testFalPing = async (): Promise<boolean> => {
    try {
        const res = await fetch("/api/fal/health");
        const data = await res.json();
        return !!data?.ok;
    } catch (e) {
        console.warn("[FAL] health check error:", e);
        return false;
    }
};

// ----------------------------
// FAL: (B) smoke test (real execution)
// - 너희가 실제로 쓰는 fal.run 엔드포인트로 교체해야 함
// - 아래는 템플릿: model endpoint + payload를 너 프로젝트에 맞춰 바꿔
// ----------------------------
export const testFalSmoke = async (): Promise<boolean> => {
    const falKey = getFalKey();
    if (!falKey) return false;

    try {
        // TODO: 너희가 실제 쓰는 엔드포인트로 변경
        // 예) const endpoint = "https://fal.run/fal-ai/imageutils/rembg";
        const endpoint = "https://fal.run/<YOUR_MODEL_ENDPOINT>";

        const res = await fetch(endpoint, {
            method: "POST",
            headers: {
                Authorization: `Key ${falKey}`,
                "Content-Type": "application/json",
            },
            // TODO: 모델에 맞는 최소 payload로 변경 (초소형 입력 권장)
            body: JSON.stringify({
                // image_url 또는 base64 등
            }),
        });

        if (!res.ok) {
            console.warn("[FAL] smoke failed:", res.status);
            return false;
        }
        return true;
    } catch (e) {
        console.warn("[FAL] smoke error:", e);
        return false;
    }
};

// ----------------------------
// Final helper: 실작동 우선 모드
// ----------------------------
export const testFalConnection = async (
    mode: "ping" | "smoke" = "ping"
): Promise<boolean> => {
    if (mode === "ping") return testFalPing();
    return testFalSmoke();
};
