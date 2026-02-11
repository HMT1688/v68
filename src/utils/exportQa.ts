import type { Section, TextBlock } from "../types";

const BANNED_COMPARE_TERMS = [
  "1위",
  "최고",
  "유일",
  "특허",
  "의학",
  "치료",
  "완치",
  "효과",
  "임상",
  "검증",
  "타사",
  "비교불가",
  "업계",
  "No.1",
  "best",
  "cure",
  "medical",
];

export type QaSeverity = "INFO" | "WARN";

export type QaItem = {
  severity: QaSeverity;
  code: string;
  message: string;
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function checkTextBlockSafeArea(block: TextBlock, safePct: number): QaItem[] {
  const items: QaItem[] = [];
  const safe = clamp(safePct, 0, 20);
  const x2 = block.layout.x + block.layout.width;
  if (block.layout.x < safe || x2 > 100 - safe || block.layout.y < safe || block.layout.y > 100 - safe) {
    items.push({
      severity: "WARN",
      code: "TEXT_OUT_OF_SAFE_AREA",
      message: `${block.id}(${block.type})가 안전영역(${safePct}%)을 벗어남: x=${block.layout.x.toFixed(1)}, y=${block.layout.y.toFixed(1)}, w=${block.layout.width.toFixed(1)}`,
    });
  }
  if (!block.text || !block.text.trim()) {
    items.push({
      severity: "WARN",
      code: "EMPTY_TEXT",
      message: `${block.id}(${block.type}) 텍스트가 비어있음`,
    });
  }
  return items;
}

function containsBannedCompareTerms(text: string): string[] {
  const lower = text.toLowerCase();
  return BANNED_COMPARE_TERMS.filter((t) => lower.includes(t.toLowerCase()));
}

export function qaSection(section: Section, safePct = 5): QaItem[] {
  const items: QaItem[] = [];

  // Basic: product layer exists
  const hasProductLayer = (section.imageLayers || []).some((l) => l.role === "product") || (section.imageLayers || []).some((l) => l.id.includes("master"));
  if (!hasProductLayer) {
    items.push({
      severity: "WARN",
      code: "MISSING_PRODUCT_LAYER",
      message: `${section.id}(${section.type})에 product 레이어가 없음`,
    });
  }

  // Basic: title exists for HERO/USP
  const hasTitle = (section.textBlocks || []).some((b) => b.type === "TITLE" && b.text?.trim());
  if ((section.type === "HERO" || section.type === "USP") && !hasTitle) {
    items.push({
      severity: "WARN",
      code: "MISSING_TITLE",
      message: `${section.id}(${section.type}) TITLE 누락`,
    });
  }

  // Safe area + empty text checks
  (section.textBlocks || []).forEach((b) => {
    items.push(...checkTextBlockSafeArea(b, safePct));
  });

  // Compare copy guard
  if (section.type === "COMPARE") {
    const allText = (section.textBlocks || []).map((b) => b.text).join("\n");
    const banned = containsBannedCompareTerms(allText);
    if (banned.length) {
      items.push({
        severity: "WARN",
        code: "COMPARE_BANNED_TERMS",
        message: `${section.id} COMPARE 금칙어 감지: ${banned.join(", ")}`,
      });
    }
  }

  return items;
}

export function buildQaReport(sections: Section[], safePct = 5): string {
  const lines: string[] = [];
  lines.push(`QA_REPORT (safeArea=${safePct}%)`);
  lines.push(`sections=${sections.length}`);
  lines.push("");

  let warnCount = 0;
  for (const s of sections) {
    const items = qaSection(s, safePct);
    if (items.length === 0) continue;
    lines.push(`--- ${s.id} (${s.type}) ---`);
    for (const it of items) {
      if (it.severity === "WARN") warnCount++;
      lines.push(`[${it.severity}] ${it.code}: ${it.message}`);
    }
    lines.push("");
  }

  lines.push(`WARN_TOTAL=${warnCount}`);
  return lines.join("\n");
}
