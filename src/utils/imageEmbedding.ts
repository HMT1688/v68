import type { MasterEmbedding } from "../types";

const EPS = 1e-8;

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

const normalizeL2 = (arr: number[]) => {
    const norm = Math.sqrt(arr.reduce((acc, v) => acc + v * v, 0)) || 1;
    return arr.map((v) => v / norm);
};

const loadImage = (url: string) =>
    new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = url;
    });

const toDataUrlFromRemote = async (url: string): Promise<string> => {
    const resp = await fetch(url);
    const blob = await resp.blob();
    return await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = reject;
        reader.readAsDataURL(blob);
    });
};

const fallbackVectorFromText = (seed: string, dims = 96): number[] => {
    const out = Array.from({ length: dims }, () => 0);
    for (let i = 0; i < seed.length; i++) {
        const idx = i % dims;
        out[idx] += (seed.charCodeAt(i) % 127) / 127;
    }
    return normalizeL2(out);
};

export const createImageEmbedding = async (urlOrDataUri: string): Promise<MasterEmbedding> => {
    try {
        const src = urlOrDataUri.startsWith("data:") ? urlOrDataUri : await toDataUrlFromRemote(urlOrDataUri);
        const img = await loadImage(src);
        const size = 32;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("canvas context unavailable");
        ctx.drawImage(img, 0, 0, size, size);
        const data = ctx.getImageData(0, 0, size, size).data;

        const grayVec: number[] = [];
        const hist = Array.from({ length: 64 }, () => 0);
        let meanR = 0;
        let meanG = 0;
        let meanB = 0;

        for (let y = 0; y < size; y += 2) {
            for (let x = 0; x < size; x += 2) {
                const i = (y * size + x) * 4;
                const r = data[i] / 255;
                const g = data[i + 1] / 255;
                const b = data[i + 2] / 255;
                const gray = clamp01(0.299 * r + 0.587 * g + 0.114 * b);
                grayVec.push(gray);

                meanR += r;
                meanG += g;
                meanB += b;

                const rb = Math.min(3, Math.floor(r * 4));
                const gb = Math.min(3, Math.floor(g * 4));
                const bb = Math.min(3, Math.floor(b * 4));
                const bin = rb * 16 + gb * 4 + bb;
                hist[bin] += 1;
            }
        }

        const n = grayVec.length || 1;
        meanR /= n;
        meanG /= n;
        meanB /= n;

        const varRGB = [0, 0, 0];
        for (let y = 0; y < size; y += 2) {
            for (let x = 0; x < size; x += 2) {
                const i = (y * size + x) * 4;
                const r = data[i] / 255;
                const g = data[i + 1] / 255;
                const b = data[i + 2] / 255;
                varRGB[0] += (r - meanR) ** 2;
                varRGB[1] += (g - meanG) ** 2;
                varRGB[2] += (b - meanB) ** 2;
            }
        }
        const stdR = Math.sqrt(varRGB[0] / n);
        const stdG = Math.sqrt(varRGB[1] / n);
        const stdB = Math.sqrt(varRGB[2] / n);

        const histNorm = hist.map((v) => v / n);
        const vector = normalizeL2([
            ...grayVec,                    // 256 dims (texture/shape proxy)
            ...histNorm,                   // 64 dims (color proxy)
            meanR, meanG, meanB, stdR, stdG, stdB // 6 dims (global stats)
        ]);

        return {
            version: "embed-v1-local-cv",
            method: "local_cv",
            dims: vector.length,
            vector,
        };
    } catch (e) {
        const vector = fallbackVectorFromText(urlOrDataUri, 128);
        return {
            version: "embed-v1-fallback",
            method: "local_cv",
            dims: vector.length,
            vector,
        };
    }
};

export const cosineSimilarity = (a: number[], b: number[]) => {
    const n = Math.min(a.length, b.length);
    if (n <= 0) return 0;
    let dot = 0;
    let normA = 0;
    let normB = 0;
    for (let i = 0; i < n; i++) {
        dot += a[i] * b[i];
        normA += a[i] * a[i];
        normB += b[i] * b[i];
    }
    return dot / (Math.sqrt(normA + EPS) * Math.sqrt(normB + EPS));
};
