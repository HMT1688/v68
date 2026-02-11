export type RawTextLayerItem = { role?: string; content?: string };

const toStringSafe = (value: unknown, fallback = "") =>
    typeof value === "string" ? value : fallback;

export const normalizeTextLayer = (
    textLayer: unknown,
    mainText = "",
    subText = ""
): RawTextLayerItem[] => {
    const raw = Array.isArray(textLayer) ? textLayer : [];
    const cleaned = raw
        .map((item) => ({
            role: toStringSafe((item as any)?.role, ""),
            content: toStringSafe((item as any)?.content, "")
        }))
        .filter((item) => item.content.trim().length > 0);

    if (cleaned.length > 0) return cleaned;

    const fallback: RawTextLayerItem[] = [];
    if (mainText) fallback.push({ role: "Main_Headline", content: mainText });
    if (subText) fallback.push({ role: "Sub_Headline", content: subText });
    return fallback.length > 0 ? fallback : [{ role: "Main_Headline", content: "제목" }];
};

export const normalizeIndices = (
    indices: unknown,
    availableIndices: number[] = []
): number[] => {
    const allowed = new Set(availableIndices.filter((n) => Number.isFinite(n)));
    const raw = Array.isArray(indices) ? indices : [];
    const normalized = raw
        .map((n) => Number(n))
        .filter((n) => Number.isFinite(n))
        .filter((n) => allowed.size === 0 || allowed.has(n));

    if (normalized.length > 0) return normalized;
    if (availableIndices.length > 0) return [availableIndices[0]];
    return [0];
};
