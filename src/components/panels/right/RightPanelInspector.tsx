import React from "react";
import type { Section, TextLayout } from "../../../types";

interface RightPanelInspectorProps {
  section: Section;
  onUpdateBlockText: (sectionId: string, blockId: string, text: string) => void;
  onUpdateBlockStyle: (sectionId: string, blockId: string, patch: any) => void;
  onAddBlock: (sectionId: string) => void;
  onDeleteBlock?: (sectionId: string, blockId: string) => void;
  baseImageOptions?: Array<{ fileIndex: number; label: string; previewUrl?: string }>;
  layerFileIndex: number | "";
  setLayerFileIndex: (value: number | "") => void;
  onAddImageLayer?: (sectionId: string, fileIndex: number) => void;
  onDeleteImageLayer?: (sectionId: string, layerId: string) => void;
}

export const RightPanelInspector: React.FC<RightPanelInspectorProps> = ({
  section,
  onUpdateBlockText,
  onUpdateBlockStyle,
  onAddBlock,
  onDeleteBlock,
  baseImageOptions,
  layerFileIndex,
  setLayerFileIndex,
  onAddImageLayer,
  onDeleteImageLayer,
}) => {
  const titleBlock = section.textBlocks.find((b) => b.type === "TITLE");
  const copyBlocks = section.textBlocks.filter((b) => b.type === "COPY");
  const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

  const compactCopy = (text: string, mode: "title" | "copy") => {
    const cleaned = (text || "")
      .replace(/[“”"']/g, "")
      .replace(/[ \t]+/g, " ")
      .replace(/\n{2,}/g, "\n")
      .trim();
    if (!cleaned) return cleaned;

    const noisyWords = /(최고|완벽|혁신|극강|초특가|무조건|반드시|레전드)/g;
    const normalized = cleaned.replace(noisyWords, "").replace(/\s{2,}/g, " ").trim();

    if (mode === "title") {
      return normalized.length > 24 ? `${normalized.slice(0, 23).trim()}…` : normalized;
    }

    const chunks = normalized
      .split(/\n|•|·|- /g)
      .map((s) => s.trim())
      .filter(Boolean);
    const dedup: string[] = [];
    chunks.forEach((line) => {
      const short = line.length > 34 ? `${line.slice(0, 33).trim()}…` : line;
      if (!dedup.includes(short)) dedup.push(short);
    });
    return dedup.slice(0, 3).join("\n");
  };

  // Default layouts
  const defaultTitleLayout: TextLayout = { x: 5, y: 5, width: 90, align: "left", fontSize: 62, lineHeight: 1.12, letterSpacing: -1.2, color: "#111827", weight: 800 };
  const defaultCopyLayout: TextLayout = { x: 5, y: 50, width: 90, align: "left", fontSize: 26, lineHeight: 1.42, letterSpacing: -0.2, color: "#374151", weight: 600 };
  const selectedLayerOption = baseImageOptions?.find((o) => o.fileIndex === layerFileIndex);

  const renderTypographyControls = (blockId: string, layout: TextLayout | undefined, label: string) => {
    const safeLayout = layout || (label === "제목" ? defaultTitleLayout : defaultCopyLayout);
    const currentWeight = Number(safeLayout.weight ?? (label === "제목" ? 700 : 500));
    const currentSize = Number(safeLayout.fontSize ?? 16);
    const currentAlign = safeLayout.align || "left";

    return (
      <div className="mb-4">
        <div style={{ fontSize: "10px", fontWeight: 700, color: "#888", marginBottom: "4px" }}>TYPOGRAPHY ({label})</div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "6px", marginBottom: "8px" }}>
          <button
            className="btn-fashion-secondary"
            style={{ fontSize: "11px", padding: "6px 8px" }}
            onClick={() => onUpdateBlockStyle(section.id, blockId, { fontSize: clamp(currentSize - 2, 14, 200) })}
          >
            A-
          </button>
          <button
            className="btn-fashion-secondary"
            style={{ fontSize: "11px", padding: "6px 8px" }}
            onClick={() => onUpdateBlockStyle(section.id, blockId, { fontSize: clamp(currentSize + 2, 14, 200) })}
          >
            A+
          </button>
          <button
            className="btn-fashion-secondary"
            style={{ fontSize: "11px", padding: "6px 8px" }}
            onClick={() => onUpdateBlockStyle(section.id, blockId, { weight: currentWeight >= 700 ? 500 : 700 })}
          >
            {currentWeight >= 700 ? "보통" : "볼드"}
          </button>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "6px", marginBottom: "8px" }}>
          {[
            { key: "left", label: "좌" },
            { key: "center", label: "중" },
            { key: "right", label: "우" },
          ].map((item) => (
            <button
              key={item.key}
              className="btn-fashion-secondary"
              style={{
                fontSize: "11px",
                padding: "6px 8px",
                borderColor: currentAlign === item.key ? "#3b82f6" : undefined,
                color: currentAlign === item.key ? "#bfdbfe" : undefined,
              }}
              onClick={() => onUpdateBlockStyle(section.id, blockId, { align: item.key })}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
          <div>
            <div style={{ fontSize: "10px", color: "#666", marginBottom: "2px" }}>크기 (Size)</div>
            <input
              type="number"
              className="fashion-input"
              value={currentSize}
              onChange={(e) => onUpdateBlockStyle(section.id, blockId, { fontSize: clamp(Number(e.target.value), 14, 200) })}
            />
          </div>
          <div>
            <div style={{ fontSize: "10px", color: "#666", marginBottom: "2px" }}>행간 (Line)</div>
            <input
              type="number"
              step="0.1"
              className="fashion-input"
              value={safeLayout.lineHeight ?? 1.2}
              onChange={(e) => onUpdateBlockStyle(section.id, blockId, { lineHeight: clamp(Number(e.target.value), 1.1, 2.2) })}
            />
          </div>
          <div>
            <div style={{ fontSize: "10px", color: "#666", marginBottom: "2px" }}>자간 (Letter)</div>
            <input
              type="number"
              step="0.1"
              className="fashion-input"
              value={safeLayout.letterSpacing ?? 0}
              onChange={(e) => onUpdateBlockStyle(section.id, blockId, { letterSpacing: Number(e.target.value) })}
            />
          </div>
          <div>
            <div style={{ fontSize: "10px", color: "#666", marginBottom: "2px" }}>굵기 (Weight)</div>
            <select
              className="fashion-input"
              value={currentWeight}
              onChange={(e) => onUpdateBlockStyle(section.id, blockId, { weight: Number(e.target.value) })}
            >
              <option value={400}>400 Regular</option>
              <option value={500}>500 Medium</option>
              <option value={700}>700 Bold</option>
              <option value={800}>800 ExtraBold</option>
            </select>
          </div>
          <div>
            <div style={{ fontSize: "10px", color: "#666", marginBottom: "2px" }}>색상 (Color)</div>
            <div className="flex gap-1">
              <input
                type="color"
                className="h-8 w-8 bg-transparent border-0 cursor-pointer"
                value={safeLayout.color || "#000000"}
                onChange={(e) => onUpdateBlockStyle(section.id, blockId, { color: e.target.value })}
              />
              <input
                type="text"
                className="fashion-input" style={{ width: "60px" }}
                value={safeLayout.color || "#000000"}
                onChange={(e) => onUpdateBlockStyle(section.id, blockId, { color: e.target.value })}
              />
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* Quick Info */}
      <div style={{ padding: "10px", background: "rgba(255,255,255,0.02)", borderRadius: "6px" }}>
        <div style={{ fontSize: "10px", color: "#666" }}>SECTION ID</div>
        <div style={{ fontSize: "12px", fontFamily: "monospace" }}>{section.id.slice(0, 8)}...</div>
      </div>

      {/* Title Edit */}
      {titleBlock && (
        <div>
          <div style={{ fontSize: "11px", fontWeight: 700, color: "#888", marginBottom: "8px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span>TEXT CONTENT</span>
            <button
              className="btn-fashion-secondary"
              style={{ fontSize: "10px", padding: "4px 8px" }}
              onClick={() => onUpdateBlockText(section.id, titleBlock.id, compactCopy(titleBlock.text, "title"))}
            >
              제목 간결화
            </button>
          </div>
          <textarea
            className="fashion-input mb-2 font-bold"
            value={titleBlock.text}
            onChange={(e) => onUpdateBlockText(section.id, titleBlock.id, e.target.value)}
          />
          {renderTypographyControls(titleBlock.id, titleBlock.layout, "제목")}
        </div>
      )}

      {/* Copy Blocks */}
      {copyBlocks.map((block, idx) => (
        <div key={block.id} className="pt-4 border-t border-[rgba(255,255,255,0.1)]">
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "4px" }}>
            <span style={{ fontSize: "10px", fontWeight: 700, color: "#888" }}>본문 {idx + 1}</span>
            <div className="flex gap-1">
              <button
                className="btn-fashion-secondary"
                style={{ fontSize: "10px", padding: "3px 7px" }}
                onClick={() => onUpdateBlockText(section.id, block.id, compactCopy(block.text, "copy"))}
              >
                문구 정리
              </button>
              <button onClick={() => onDeleteBlock?.(section.id, block.id)} style={{ color: "#ff5555", fontSize: "10px" }}>삭제</button>
            </div>
          </div>
          <textarea
            className="fashion-input mb-2"
            value={block.text}
            onChange={(e) => onUpdateBlockText(section.id, block.id, e.target.value)}
          />
          {renderTypographyControls(block.id, block.layout, "본문")}
        </div>
      ))}

      <button
        onClick={() => onAddBlock(section.id)}
        className="btn-fashion-secondary w-full"
      >
        + 텍스트 블록 추가
      </button>

      {/* Layer Management */}
      <div className="pt-6 border-t border-[rgba(255,255,255,0.1)]">
        <div style={{ fontSize: "11px", fontWeight: 700, color: "#888", marginBottom: "8px" }}>LAYERS</div>
        {section.imageLayers?.map((l, idx) => (
          <div key={l.id} style={{ display: "flex", justifyContent: "space-between", padding: "8px", background: "rgba(255,255,255,0.03)", marginBottom: "4px", borderRadius: "4px", fontSize: "11px" }}>
            <span>Layer {idx + 1}</span>
            <button onClick={() => onDeleteImageLayer?.(section.id, l.id)} style={{ color: "#ff5555" }}>✕</button>
          </div>
        ))}

        {/* Add Layer */}
        {baseImageOptions && (
          <div className="flex gap-2 mt-2">
            <select
              className="fashion-input flex-1" style={{ padding: "6px" }}
              value={layerFileIndex}
              onChange={(e) => {
                const v = e.target.value;
                setLayerFileIndex(v === "" ? "" : Number(v));
              }}
            >
              <option value="">이미지 선택...</option>
              {baseImageOptions.map(o => <option key={o.fileIndex} value={o.fileIndex}>#{o.fileIndex} · {o.label}</option>)}
            </select>
            <button
              className="btn-fashion-secondary"
              onClick={() => typeof layerFileIndex === "number" && onAddImageLayer?.(section.id, layerFileIndex)}
            >
              Add
            </button>
          </div>
        )}

        {selectedLayerOption?.previewUrl && (
          <div className="mt-2 rounded border border-[rgba(255,255,255,0.12)] p-2">
            <div style={{ fontSize: "10px", color: "#888", marginBottom: "6px" }}>선택 미리보기</div>
            <img
              src={selectedLayerOption.previewUrl}
              alt="layer preview"
              style={{ width: "100%", maxHeight: "140px", objectFit: "contain", background: "rgba(255,255,255,0.03)", borderRadius: "4px" }}
            />
          </div>
        )}
      </div>

      {/* WYSIWYG Trigger */}
      <div className="pt-6 mt-6 border-t border-[rgba(255,255,255,0.1)]">
        <button
          onClick={() => window.location.hash = "/preview"}
          className="btn-fashion-primary w-full"
          style={{ background: "#fff", color: "#000" }}
        >
          👁️ 전체 미리보기 (WYSIWYG)
        </button>
      </div>
    </div>
  );
};
