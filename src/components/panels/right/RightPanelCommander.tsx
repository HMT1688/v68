import React from "react";

interface RightPanelCommanderProps {
  sectionId: string;
  regenPrompt: string;
  setRegenPrompt: (value: string) => void;
  regenRole: "PRODUCT" | "SCENE";
  setRegenRole: (role: "PRODUCT" | "SCENE") => void;
  onRegenerate?: (sectionId: string, prompt: string, role: "PRODUCT" | "SCENE") => void;
  baseImageOptions?: Array<{ fileIndex: number; label: string; previewUrl?: string }>;
  selectedBaseIndex?: number;
  effectiveBasePreview?: string;
  onSelectBaseImage?: (sectionId: string, fileIndex: number) => void;
}

export const RightPanelCommander: React.FC<RightPanelCommanderProps> = ({
  sectionId,
  regenPrompt,
  setRegenPrompt,
  regenRole,
  setRegenRole,
  onRegenerate,
  baseImageOptions,
  selectedBaseIndex,
  effectiveBasePreview,
  onSelectBaseImage,
}) => {
  return (
    <div className="space-y-4 animate-fadeIn">
      <div className="bg-[rgba(255,255,255,0.03)] border border-[rgba(255,255,255,0.1)] rounded-lg p-4">
        <div className="flex justify-between items-center text-[11px] mb-3 text-[#888]">
          <span>Target Role</span>
          <span className="text-[var(--accent-lime)] font-bold">{regenRole}</span>
        </div>

        {/* Role Toggle */}
        <div style={{ display: "flex", background: "rgba(0,0,0,0.2)", padding: "2px", borderRadius: "4px", marginBottom: "12px" }}>
          <button
            onClick={() => setRegenRole("SCENE")}
            style={{ flex: 1, padding: "6px", fontSize: "10px", borderRadius: "4px", background: regenRole === "SCENE" ? "#333" : "transparent", color: regenRole === "SCENE" ? "white" : "#666" }}
          >
            🏞️ SCENE
          </button>
          <button
            onClick={() => setRegenRole("PRODUCT")}
            style={{ flex: 1, padding: "6px", fontSize: "10px", borderRadius: "4px", background: regenRole === "PRODUCT" ? "#333" : "transparent", color: regenRole === "PRODUCT" ? "white" : "#666" }}
          >
            📸 PRODUCT
          </button>
        </div>

        <textarea
          className="fashion-input mb-3"
          rows={3}
          placeholder={regenRole === "SCENE" ? "모던한 거실 배경, 밝은 채광..." : "스튜디오 조명, 흰색 배경..."}
          value={regenPrompt}
          onChange={(e) => setRegenPrompt(e.target.value)}
        />

        <button
          onClick={() => {
            if (confirm("재생성 하시겠습니까?")) {
              onRegenerate?.(sectionId, regenPrompt, regenRole);
            }
          }}
          className="btn-fashion-secondary w-full"
          style={{ borderColor: "#6366f1", color: "#a5b4fc", background: "rgba(99, 102, 241, 0.1)" }}
        >
          ⚡ AI 재생성 (Regenerate)
        </button>
      </div>

      {/* Base Image Selection */}
      {baseImageOptions && (
        <div>
          <label className="block text-[11px] font-bold text-[#888] mb-1">BASE IMAGE</label>
          <select
            className="fashion-input"
            value={typeof selectedBaseIndex === "number" ? selectedBaseIndex : ""}
            onChange={(e) => {
              const idx = Number(e.target.value);
              if (Number.isFinite(idx)) onSelectBaseImage?.(sectionId, idx);
            }}
          >
            <option value="" disabled>베이스 이미지 선택</option>
            {baseImageOptions.map((opt) => (
              <option key={opt.fileIndex} value={opt.fileIndex}>#{opt.fileIndex} {opt.label}</option>
            ))}
          </select>
          {effectiveBasePreview && (
            <img src={effectiveBasePreview} className="mt-2 w-full h-32 object-contain bg-black rounded border border-[#333]" />
          )}
        </div>
      )}
    </div>
  );
};
