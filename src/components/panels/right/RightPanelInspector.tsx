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

  // Default layouts
  const defaultTitleLayout: TextLayout = { x: 5, y: 5, width: 90, align: "left", fontSize: 64, lineHeight: 1.15, letterSpacing: 0, color: "#111827" };
  const defaultCopyLayout: TextLayout = { x: 5, y: 50, width: 90, align: "left", fontSize: 32, lineHeight: 1.4, letterSpacing: 0, color: "#374151" };

  const renderTypographyControls = (blockId: string, layout: TextLayout | undefined, label: string) => {
    const safeLayout = layout || (label === "제목" ? defaultTitleLayout : defaultCopyLayout);

    return (
      <div className="mb-4">
        <div style={{ fontSize: "10px", fontWeight: 700, color: "#888", marginBottom: "4px" }}>TYPOGRAPHY ({label})</div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
          <div>
            <div style={{ fontSize: "10px", color: "#666", marginBottom: "2px" }}>크기 (Size)</div>
            <input
              type="number"
              className="fashion-input"
              value={safeLayout.fontSize ?? 16}
              onChange={(e) => onUpdateBlockStyle(section.id, blockId, { fontSize: Number(e.target.value) })}
            />
          </div>
          <div>
            <div style={{ fontSize: "10px", color: "#666", marginBottom: "2px" }}>행간 (Line)</div>
            <input
              type="number"
              step="0.1"
              className="fashion-input"
              value={safeLayout.lineHeight ?? 1.2}
              onChange={(e) => onUpdateBlockStyle(section.id, blockId, { lineHeight: Number(e.target.value) })}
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
          <div style={{ fontSize: "11px", fontWeight: 700, color: "#888", marginBottom: "8px" }}>TEXT CONTENT</div>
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
            <button onClick={() => onDeleteBlock?.(section.id, block.id)} style={{ color: "#ff5555", fontSize: "10px" }}>삭제</button>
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
              onChange={(e) => setLayerFileIndex(Number(e.target.value))}
            >
              <option value="">이미지 선택...</option>
              {baseImageOptions.map(o => <option key={o.fileIndex} value={o.fileIndex}>#{o.fileIndex}</option>)}
            </select>
            <button
              className="btn-fashion-secondary"
              onClick={() => typeof layerFileIndex === "number" && onAddImageLayer?.(section.id, layerFileIndex)}
            >
              Add
            </button>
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
