// src/utils/imageNode.ts
// import sharp from "sharp"; // ❌ Removed for browser safety

export const isNode = () => typeof window === "undefined";

export const dataUriToBuffer = (dataUri: string): { buf: Buffer; mime: string } => {
    // Browser doesn't support Buffer in the same way, but this utility is mostly used by Node code.
    // If browser uses it, it might fail if Buffer is not polyfilled. 
    // However, looking at usage, this is mainly helper for generic logic.
    // We'll keep it as is, assuming Buffer polyfill exists or it's only called in Node paths.
    if (!dataUri.startsWith("data:")) throw new Error("NOT_DATA_URI");
    const [meta, b64] = dataUri.split(",");
    const mime = meta.split(";")[0].slice(5) || "image/jpeg";
    return { buf: Buffer.from(b64, "base64"), mime };
};

export const bufferToDataUri = (buf: Buffer, mime = "image/jpeg"): string =>
    `data:${mime};base64,${buf.toString("base64")}`;

// --- Browser Helpers ---

const loadImage = (url: string): Promise<HTMLImageElement> => {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = url;
    });
};

const getSharp = async () => {
    try {
        const requireFunc = new Function('return import("sharp")');
        const mod = await requireFunc();
        return mod.default;
    } catch (e) {
        throw new Error("Failed to load sharp (Node only)");
    }
};

export const getDimsFromDataUri = async (dataUri: string): Promise<{ width: number; height: number }> => {
    if (!isNode()) {
        const img = await loadImage(dataUri);
        return { width: img.naturalWidth, height: img.naturalHeight };
    }

    const { buf } = dataUriToBuffer(dataUri);
    const sharp = await getSharp();
    const meta = await sharp(buf).metadata();
    return { width: meta.width ?? 0, height: meta.height ?? 0 };
};

export const cropDataUri = async (
    dataUri: string,
    rect: { x: number; y: number; w: number; h: number }
): Promise<string> => {

    if (!isNode()) {
        const img = await loadImage(dataUri);
        const canvas = document.createElement("canvas");
        const w = Math.max(1, Math.floor(rect.w));
        const h = Math.max(1, Math.floor(rect.h));
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Canvas context failed");

        const sx = Math.max(0, Math.floor(rect.x));
        const sy = Math.max(0, Math.floor(rect.y));

        ctx.drawImage(img, sx, sy, w, h, 0, 0, w, h);
        return canvas.toDataURL("image/jpeg", 0.92);
    }

    const { buf } = dataUriToBuffer(dataUri);
    const sharp = await getSharp();

    const left = Math.max(0, Math.floor(rect.x));
    const top = Math.max(0, Math.floor(rect.y));
    const width = Math.max(1, Math.floor(rect.w));
    const height = Math.max(1, Math.floor(rect.h));

    const out = await sharp(buf)
        .extract({ left, top, width, height })
        .jpeg({ quality: 92 })
        .toBuffer();

    return bufferToDataUri(out, "image/jpeg");
};

/**
 * 알파 있는 PNG cutout을 "흰 배경 + contain 리사이즈" 해서 JPEG dataUri로 만들기
 */
export const whitePreviewFromImageUrl = async (imageUrl: string, size = 800): Promise<string> => {
    // ✅ Browser-safe: fetch as Blob -> ImageBitmap -> canvas -> toBlob
    if (!isNode()) {
        const res = await fetch(imageUrl, { mode: "cors" });
        if (!res.ok) throw new Error(`fetch failed: ${res.status} ${imageUrl}`);
        const blob = await res.blob();

        const bmp = await createImageBitmap(blob);

        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;

        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("no 2d ctx");

        // 1) 흰 배경
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, size, size);

        // 2) 이미지 (contain fit)
        // ImageBitmap의 크기
        const scale = Math.min(size / bmp.width, size / bmp.height);
        const w = bmp.width * scale;
        const h = bmp.height * scale;
        const x = (size - w) / 2;
        const y = (size - h) / 2;

        ctx.drawImage(bmp, x, y, w, h);

        const outBlob: Blob = await new Promise((resolve, reject) => {
            canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("toBlob failed"))), "image/jpeg", 0.90);
        });

        // dataURL로 반환(기존 인터페이스 유지)
        return await new Promise<string>((resolve, reject) => {
            const fr = new FileReader();
            fr.onload = () => resolve(String(fr.result));
            fr.onerror = reject;
            fr.readAsDataURL(outBlob);
        });
    }

    // ✅ Node implementation
    const r = await fetch(imageUrl);
    if (!r.ok) throw new Error(`FETCH_FAILED_${r.status}`);
    const arr = await r.arrayBuffer();
    const buf = Buffer.from(arr);

    const sharp = await getSharp();

    const out = await sharp(buf)
        .resize(size, size, { fit: "contain", background: { r: 255, g: 255, b: 255, alpha: 1 } })
        .flatten({ background: { r: 255, g: 255, b: 255 } })
        .jpeg({ quality: 90 })
        .toBuffer();

    return bufferToDataUri(out, "image/jpeg");
};
