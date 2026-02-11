// src/utils/gridCrop.ts
// import sharp from "sharp"; // ❌ Removed for browser safety
import { getDimsFromDataUri, cropDataUri, dataUriToBuffer, isNode } from "./imageNode";

/**
 * Node-safe Grid Crop Utilities
 * - Node: sharp 기반
 * - Browser: Canvas 기반
 */

export type GridType =
    | "single"
    | "grid_1x2"
    | "grid_2x1"
    | "grid_2x2"
    | "grid_2x3"
    | "grid_3x2";

type ProjResult = {
    w: number;
    h: number;
    colEnergy: Float32Array; // x 방향 projection (세로 경계 후보)
    rowEnergy: Float32Array; // y 방향 projection (가로 경계 후보)
};

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

const mean = (arr: Float32Array) => {
    let s = 0;
    for (let i = 0; i < arr.length; i++) s += arr[i];
    return s / Math.max(1, arr.length);
};

const std = (arr: Float32Array, m: number) => {
    let s = 0;
    for (let i = 0; i < arr.length; i++) {
        const d = arr[i] - m;
        s += d * d;
    }
    return Math.sqrt(s / Math.max(1, arr.length));
};

const movingAvg = (arr: Float32Array, win = 7) => {
    const out = new Float32Array(arr.length);
    const half = Math.floor(win / 2);
    for (let i = 0; i < arr.length; i++) {
        let s = 0;
        let c = 0;
        for (let j = i - half; j <= i + half; j++) {
            if (j < 0 || j >= arr.length) continue;
            s += arr[j];
            c++;
        }
        out[i] = s / Math.max(1, c);
    }
    return out;
};

const loadImage = (url: string): Promise<HTMLImageElement> => {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = url;
    });
};

const energyProjectionFromDataUri = async (dataUri: string, target = 256): Promise<ProjResult> => {

    // --- Browser Implementation using Canvas ---
    if (!isNode()) {
        const img = await loadImage(dataUri);
        const W = img.naturalWidth;
        const H = img.naturalHeight;
        if (!W || !H) return { w: 0, h: 0, colEnergy: new Float32Array(0), rowEnergy: new Float32Array(0) };

        const scale = target / Math.max(W, H);
        const w = Math.max(64, Math.round(W * scale));
        const h = Math.max(64, Math.round(H * scale));

        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) return { w: 0, h: 0, colEnergy: new Float32Array(0), rowEnergy: new Float32Array(0) };

        ctx.drawImage(img, 0, 0, w, h);
        const imageData = ctx.getImageData(0, 0, w, h);
        const data = imageData.data; // RGBA

        // Greyscale conversion (0.299R + 0.587G + 0.114B)
        // Store as simple array or TypedArray. Using raw single channel buffer concept.
        const raw = new Uint8Array(w * h);
        for (let i = 0; i < w * h; i++) {
            const r = data[i * 4];
            const g = data[i * 4 + 1];
            const b = data[i * 4 + 2];
            raw[i] = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
        }

        const colEnergy = new Float32Array(w);
        const rowEnergy = new Float32Array(h);

        // Compute Energy (Same logic as Node)
        for (let y = 0; y < h; y++) {
            const rowOff = y * w;
            for (let x = 1; x < w; x++) {
                const a = raw[rowOff + x];
                const b = raw[rowOff + x - 1];
                colEnergy[x] += Math.abs(a - b);
            }
        }

        for (let y = 1; y < h; y++) {
            const rowOff = y * w;
            const prevOff = (y - 1) * w;
            let s = 0;
            for (let x = 0; x < w; x++) {
                s += Math.abs(raw[rowOff + x] - raw[prevOff + x]);
            }
            rowEnergy[y] = s;
        }

        return {
            w,
            h,
            colEnergy: movingAvg(colEnergy, 9),
            rowEnergy: movingAvg(rowEnergy, 9),
        };
    }

    // --- Node Implementation using Sharp (Dynamic) ---
    const { buf } = dataUriToBuffer(dataUri);

    let sharp;
    try {
        const requireFunc = new Function('return import("sharp")');
        const mod = await requireFunc();
        sharp = mod.default;
    } catch {
        throw new Error("Failed to load sharp (Node only)");
    }

    // 다운스케일 + 그레이스케일 + raw
    const img = sharp(buf).rotate().grayscale();

    const meta = await img.metadata();
    const W = meta.width ?? 0;
    const H = meta.height ?? 0;
    if (!W || !H) {
        return { w: 0, h: 0, colEnergy: new Float32Array(0), rowEnergy: new Float32Array(0) };
    }

    const scale = target / Math.max(W, H);
    const w = Math.max(64, Math.round(W * scale));
    const h = Math.max(64, Math.round(H * scale));

    const raw = await img.resize(w, h, { fit: "fill" }).raw().toBuffer();

    // 간단 edge 에너지: |I(x)-I(x-1)|, |I(y)-I(y-1)|를 projection
    const colEnergy = new Float32Array(w);
    const rowEnergy = new Float32Array(h);

    // raw는 1채널(gray), row-major
    for (let y = 0; y < h; y++) {
        const rowOff = y * w;
        for (let x = 1; x < w; x++) {
            const a = raw[rowOff + x];
            const b = raw[rowOff + x - 1];
            const dx = Math.abs(a - b);
            colEnergy[x] += dx;
        }
    }

    for (let y = 1; y < h; y++) {
        const rowOff = y * w;
        const prevOff = (y - 1) * w;
        let s = 0;
        for (let x = 0; x < w; x++) {
            s += Math.abs(raw[rowOff + x] - raw[prevOff + x]);
        }
        rowEnergy[y] = s;
    }

    // 스무딩(노이즈 완화)
    return {
        w,
        h,
        colEnergy: movingAvg(colEnergy, 9),
        rowEnergy: movingAvg(rowEnergy, 9),
    };
};

const hasPeakNear = (
    energy: Float32Array,
    ratio: number,
    toleranceRatio: number,
    zThreshold: number
): boolean => {
    if (energy.length < 10) return false;
    const idx = Math.round(energy.length * ratio);
    const tol = Math.max(2, Math.round(energy.length * toleranceRatio));

    const m = mean(energy);
    const s = std(energy, m) || 1;

    let best = -Infinity;
    const from = clamp(idx - tol, 0, energy.length - 1);
    const to = clamp(idx + tol, 0, energy.length - 1);
    for (let i = from; i <= to; i++) {
        const z = (energy[i] - m) / s;
        if (z > best) best = z;
    }
    return best >= zThreshold;
};

export const detectGridType = async (dataUri: string): Promise<GridType> => {
    try {
        const dims = await getDimsFromDataUri(dataUri);
        if (!dims.width || !dims.height) return "single";

        // 1) edge projection 기반 split 후보 탐지
        const proj = await energyProjectionFromDataUri(dataUri, 260);
        if (!proj.w || !proj.h) return "single";

        // tolerance: 1/2은 좀 넓게, 1/3은 조금 더 넓게(실사 콜라주 여백/테두리 편차)
        const tolHalf = 0.06; // ±6%
        const tolThird = 0.07;

        // zThreshold: 너무 낮으면 오탐, 너무 높으면 미탐
        // GST 목적: 오탐보다 미탐이 더 안전(미탐이면 single로 처리)
        const Z = 3.2;

        const vHalf = hasPeakNear(proj.colEnergy, 0.5, tolHalf, Z);
        const hHalf = hasPeakNear(proj.rowEnergy, 0.5, tolHalf, Z);

        const vThird1 = hasPeakNear(proj.colEnergy, 1 / 3, tolThird, Z);
        const vThird2 = hasPeakNear(proj.colEnergy, 2 / 3, tolThird, Z);
        const hThird1 = hasPeakNear(proj.rowEnergy, 1 / 3, tolThird, Z);
        const hThird2 = hasPeakNear(proj.rowEnergy, 2 / 3, tolThird, Z);

        const vThird = vThird1 && vThird2;
        const hThird = hThird1 && hThird2;

        // 2) 그리드 결정 (우선순위: 6분할 -> 4분할 -> 2분할)
        if (vThird && hHalf) return "grid_2x3"; // 2 rows x 3 cols
        if (vHalf && hThird) return "grid_3x2"; // 3 rows x 2 cols
        if (vHalf && hHalf) return "grid_2x2";
        if (vThird && !hHalf && !hThird) return "single"; // 1x3은 현재 파이프라인 기본지원 아님(오탐 방지)
        if (hThird && !vHalf && !vThird) return "single"; // 3x1도 동일
        if (vHalf) return "grid_1x2";
        if (hHalf) return "grid_2x1";

        // 3) 마지막 안전장치: 비율로만 2분할 추정(약하게)
        const ar = dims.width / dims.height;
        if (ar > 1.85) return "grid_1x2";
        if (ar < 0.55) return "grid_2x1";

        return "single";
    } catch (e) {
        console.warn("[GridDetect] Detection failed, defaulting to single:", e);
        return "single";
    }
};

export const cropGridImage = async (dataUri: string, gridType: GridType): Promise<string[]> => {
    const { width, height } = await getDimsFromDataUri(dataUri);
    if (!width || !height) return [dataUri];

    const W = width;
    const H = height;

    if (gridType === "single") return [dataUri];

    if (gridType === "grid_1x2") {
        const w = Math.floor(W / 2);
        return [
            await cropDataUri(dataUri, { x: 0, y: 0, w, h: H }),
            await cropDataUri(dataUri, { x: w, y: 0, w: W - w, h: H }),
        ];
    }

    if (gridType === "grid_2x1") {
        const h = Math.floor(H / 2);
        return [
            await cropDataUri(dataUri, { x: 0, y: 0, w: W, h }),
            await cropDataUri(dataUri, { x: 0, y: h, w: W, h: H - h }),
        ];
    }

    if (gridType === "grid_2x2") {
        const w = Math.floor(W / 2);
        const h = Math.floor(H / 2);
        return [
            await cropDataUri(dataUri, { x: 0, y: 0, w, h }),
            await cropDataUri(dataUri, { x: w, y: 0, w: W - w, h }),
            await cropDataUri(dataUri, { x: 0, y: h, w, h: H - h }),
            await cropDataUri(dataUri, { x: w, y: h, w: W - w, h: H - h }),
        ];
    }

    if (gridType === "grid_2x3") {
        // 2 rows x 3 cols
        const cw = Math.floor(W / 3);
        const rh = Math.floor(H / 2);

        const xs = [0, cw, cw * 2];
        const ws = [cw, cw, W - cw * 2];
        const ys = [0, rh];
        const hs = [rh, H - rh];

        const out: string[] = [];
        for (let r = 0; r < 2; r++) {
            for (let c = 0; c < 3; c++) {
                out.push(await cropDataUri(dataUri, { x: xs[c], y: ys[r], w: ws[c], h: hs[r] }));
            }
        }
        return out;
    }

    if (gridType === "grid_3x2") {
        // 3 rows x 2 cols
        const cw = Math.floor(W / 2);
        const rh = Math.floor(H / 3);

        const xs = [0, cw];
        const ws = [cw, W - cw];
        const ys = [0, rh, rh * 2];
        const hs = [rh, rh, H - rh * 2];

        const out: string[] = [];
        for (let r = 0; r < 3; r++) {
            for (let c = 0; c < 2; c++) {
                out.push(await cropDataUri(dataUri, { x: xs[c], y: ys[r], w: ws[c], h: hs[r] }));
            }
        }
        return out;
    }

    return [dataUri];
};
