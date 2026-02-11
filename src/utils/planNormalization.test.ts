import { describe, expect, it } from "vitest";
import { normalizeIndices, normalizeTextLayer } from "./planNormalization";

describe("planNormalization", () => {
    it("returns fallback text layer when empty", () => {
        const result = normalizeTextLayer(undefined, "메인", "서브");
        expect(result).toHaveLength(2);
        expect(result[0].content).toBe("메인");
        expect(result[1].content).toBe("서브");
    });

    it("filters empty content and keeps valid items", () => {
        const result = normalizeTextLayer([
            { role: "Main_Headline", content: "" },
            { role: "Sub_Headline", content: "내용" }
        ], "대체", "");
        expect(result).toHaveLength(1);
        expect(result[0].content).toBe("내용");
    });

    it("falls back to title when no content", () => {
        const result = normalizeTextLayer([], "", "");
        expect(result).toHaveLength(1);
        expect(result[0].content).toBe("제목");
    });

    it("normalizes indices using allowed list", () => {
        const result = normalizeIndices([2, 7, "1"], [0, 2, 5]);
        expect(result).toEqual([2]);
    });

    it("returns first available index when empty", () => {
        const result = normalizeIndices([], [3, 4]);
        expect(result).toEqual([3]);
    });
});
