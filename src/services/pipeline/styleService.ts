import {
    BACKEND_ENDPOINTS,
    backendCall,
    getBackendConfig,
    runBackendShadow,
    shouldShadowBackend,
    shouldUseBackend,
    type BackendAnalyzeReferenceStyleRequest,
    type BackendAnalyzeReferenceStyleResponse,
} from "../core/backendClient";
import { getGeminiClient, MODELS, callGeminiWithRetry } from "../core/geminiClient";
import { cleanJsonText, dataUriFromInline, fileToPart, withRetry } from "../core/utils";

// ----------------------------
// LEARNING CENTER (Reference Analysis)
// ----------------------------
export const analyzeReferenceStyle = async (
    files: File[],
    text: string = "",
    urls: string[] = []
): Promise<{
    visualPrompt: string;
    layoutHint: string;
    colorPalette: string[];
    keywords: string[];
}> => {
    // 1. Process Files
    const fileParts = await Promise.all(files.map((f) => fileToPart(f)));
    const backendConfig = getBackendConfig();
    const backendImages = fileParts
        .map((p, idx) => {
            const dataUri = dataUriFromInline(p.inlineData);
            if (!dataUri) return null;
            return {
                fileIndex: idx,
                imageDataUri: dataUri,
                name: files[idx]?.name,
            };
        })
        .filter(Boolean) as BackendAnalyzeReferenceStyleRequest["images"];
    const backendPayload: BackendAnalyzeReferenceStyleRequest = {
        text,
        urls,
        images: backendImages && backendImages.length > 0 ? backendImages : undefined,
    };

    // 2. Process URLs (Try to fetch as Image, ignore if CORS fails or not image)
    // Note: Client-side fetch often fails CORS. We try best effort or treat as text if needed.
    // For this v1, we will add valid URLs to the prompt text as context, or if possible fetch.
    // Given client-side limitations, we will just pass the URLs as "Context links" to Gemini,
    // expecting Gemini might not read them directly unless they are public image URLs it can access?
    // Actually, standard Gemini API doesn't fetch URLs. We must fetch.
    // We'll skip complex URL fetching to avoid CORS hell for now and focus on TEXT input which is reliable.
    // If user provides URL, we assume they want us to look at the text content (if we were an agent)
    // but since this is an App function, let's treat URLs as "metadata" for now or text overrides.

    // Refined Strategy: Just support TEXT input for now as "Style Description".
    // URLs will be treated as part of the text description.

    const prompt = `
  You are an expert Art Director.
  Analyze the provided reference inputs to extract a **Visual Style**.
  
  **INPUTS**:
  - Images: ${files.length} provided
  - User URL/Links: ${urls.join(", ")}
  - User Description: "${text}"
  
  **GOAL**: Extract the **COMMON VISUAL DNA** (Style, Mood, Lighting, Composition).
  **IGNORE**: Specific products (unless described in text), perspective distortions. We want the "Vibe".

  1. **Lighting**: Soft, hard, neon, natural?
  2. **Color**: Dominant palette?
  3. **Composition**: Layout structure?
  4. **Text Instructions**: If User Description is provided, prioritize it for specific details.

  OUTPUT JSON:
  {
    "visualPrompt": "A highly detailed description of the style/mood/lighting. Combine visual analysis with user text instructions.",
    "layoutHint": "minimalist_center | dynamic_diagonal | grid_system",
    "colorPalette": ["#hex", ...],
    "keywords": ["tag1", "tag2"]
  }
  `.trim();

    const runLocal = () =>
        callGeminiWithRetry(
            async () => {
                const { genAI } = getGeminiClient();
                const model = genAI.getGenerativeModel({
                    model: MODELS.SENSING,
                    generationConfig: { responseMimeType: "application/json" },
                });

                // Combine parts: Text Prompt + Image Parts
                const contentParts: any[] = [{ text: prompt }];
                if (fileParts.length > 0) contentParts.push(...fileParts);

                const result = await model.generateContent(contentParts);
                return JSON.parse(cleanJsonText(result.response.text()));
            },
            "Learning Center: Style Analysis",
            { tier: "flash" }
        );

    if (shouldUseBackend(backendConfig)) {
        try {
            return await backendCall<
                BackendAnalyzeReferenceStyleRequest,
                BackendAnalyzeReferenceStyleResponse
            >(BACKEND_ENDPOINTS.analyzeReferenceStyle, backendPayload, {
                timeoutMs: backendConfig.timeoutMs,
            });
        } catch (err) {
            console.warn("[BACKEND] analyzeReferenceStyle failed, fallback to local.", err);
        }
    }

    const localResult = await runLocal();

    if (shouldShadowBackend(backendConfig)) {
        void runBackendShadow<
            BackendAnalyzeReferenceStyleRequest,
            BackendAnalyzeReferenceStyleResponse
        >(BACKEND_ENDPOINTS.analyzeReferenceStyle, backendPayload, "analyzeReferenceStyle", {
            timeoutMs: backendConfig.timeoutMs,
        });
    }

    return localResult;
};
