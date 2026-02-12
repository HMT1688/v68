const normalizeText = (v: string) => v.trim().toLowerCase().replace(/\s+/g, " ");

const fallbackHash = (input: string): string => {
    let h = 2166136261;
    for (let i = 0; i < input.length; i++) {
        h ^= input.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return `fnv1a_${(h >>> 0).toString(16).padStart(8, "0")}`;
};

const toHex = (buffer: ArrayBuffer) =>
    Array.from(new Uint8Array(buffer))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");

export interface FingerprintFileLike {
    hash?: string;
    name?: string;
    size?: number;
    lastModified?: number;
}

export const buildProductFingerprint = async (
    productName: string,
    files: FingerprintFileLike[]
): Promise<string> => {
    const normalizedProduct = normalizeText(productName || "");
    const parts = (files || [])
        .map((f) => {
            const strong = String(f?.hash || "").trim();
            if (strong) return `h:${strong}`;
            return `m:${String(f?.name || "").trim()}|${Number(f?.size || 0)}|${Number(f?.lastModified || 0)}`;
        })
        .sort();

    const payload = JSON.stringify({
        productName: normalizedProduct,
        files: parts,
    });

    try {
        if (typeof crypto !== "undefined" && crypto.subtle) {
            const bytes = new TextEncoder().encode(payload);
            const digest = await crypto.subtle.digest("SHA-256", bytes);
            return `sha256_${toHex(digest)}`;
        }
    } catch {
        // fallback below
    }

    return fallbackHash(payload);
};
