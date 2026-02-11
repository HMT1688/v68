// src/services/core/falSmokeTest.ts
import { getFalKey } from "./falClient";

/**
 * Minimal FAL smoke test.
 * - Runs a real fal.run request (not platform models list)
 * - Uses a tiny 1x1 PNG data URL by default (almost free + fast)
 * - Returns output payload (often includes image URL) for verification
 *
 * IMPORTANT:
 * - endpoint must be a fal.run model endpoint string, e.g.
 *   "fal-ai/imageutils/rembg"  (example)
 *   "fal-ai/flux/dev"          (example)
 */
export type FalSmokeResult = {
    ok: boolean;
    status: number;
    endpoint: string;
    elapsedMs: number;
    data?: any;          // response json
    errorText?: string;  // response text when non-json
};

const TINY_PNG_1X1 =
    "data:image/png;base64," +
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMB/axl3ZkAAAAASUVORK5CYII=";

function buildFalRunUrl(endpoint: string): string {
    // normalize user-provided endpoint
    // allow either full url or "fal-ai/xxx"
    if (endpoint.startsWith("http://") || endpoint.startsWith("https://")) return endpoint;
    return `https://fal.run/${endpoint.replace(/^\/+/, "")}`;
}

/**
 * Runs a smoke test against a fal.run endpoint.
 *
 * @param endpoint - fal.run endpoint path or full URL
 * @param payload  - optional payload override
 * @param timeoutMs - request timeout
 */
export async function runFalSmokeTest(
    endpoint: string,
    payload?: Record<string, any>,
    timeoutMs: number = 30_000
): Promise<FalSmokeResult> {
    const falKey = getFalKey();
    if (!falKey) {
        return {
            ok: false,
            status: 0,
            endpoint,
            elapsedMs: 0,
            errorText: "Missing FAL key (VITE_FAL_KEY).",
        };
    }

    const url = buildFalRunUrl(endpoint);

    // Default payload tries common input keys.
    // Many image utils models accept `image_url`.
    // If your model requires another schema, pass `payload`.
    const body = payload ?? {
        image_url: TINY_PNG_1X1,
    };

    const controller = new AbortController();
    const t0 = performance.now();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);

    try {
        const res = await fetch(url, {
            method: "POST",
            headers: {
                Authorization: `Key ${falKey}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify(body),
            signal: controller.signal,
        });

        const elapsedMs = Math.round(performance.now() - t0);

        // Try JSON first
        const text = await res.text();
        let data: any = null;
        try {
            data = text ? JSON.parse(text) : null;
        } catch {
            // keep text
        }

        return {
            ok: res.ok,
            status: res.status,
            endpoint,
            elapsedMs,
            data: data ?? undefined,
            errorText: !res.ok ? (data ? JSON.stringify(data) : text) : undefined,
        };
    } catch (e: any) {
        const elapsedMs = Math.round(performance.now() - t0);
        return {
            ok: false,
            status: 0,
            endpoint,
            elapsedMs,
            errorText: e?.name === "AbortError" ? `Timeout after ${timeoutMs}ms` : String(e),
        };
    } finally {
        window.clearTimeout(timer);
    }
}

/**
 * Helper to extract first image url from common FAL responses.
 * Many models return: { images: [{ url: "..." }, ...] } or { image: { url } }.
 */
export function pickFirstImageUrl(data: any): string | null {
    if (!data) return null;
    if (Array.isArray(data.images) && data.images[0]?.url) return data.images[0].url;
    if (data.image?.url) return data.image.url;
    if (typeof data.url === "string") return data.url;
    return null;
}
