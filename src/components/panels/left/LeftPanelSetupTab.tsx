import React from "react";
import type { GenPreset, ViewMode } from "../../../types";

interface LeftPanelSetupTabProps {
  active: boolean;
  canvasViewMode: ViewMode;
  setCanvasViewMode: (mode: ViewMode) => void;
  preset: GenPreset;
  setPreset: (preset: GenPreset) => void;
  productName: string;
  setProductName: (val: string) => void;
  desc: string;
  setDesc: (val: string) => void;
  files: File[];
  fileInputRef: React.RefObject<HTMLInputElement>;
  onFilesChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onAnalyzeClick: () => void;
  isProcessing: boolean;
  onDownloadPageImageOnly: () => void;
  onDownloadAllImagesOnly: () => void;
  onDownloadPageComposite: () => void;
  onDownloadAllComposite: () => void;
  onDownloadPsd: () => void;
  saveWork: () => void;
}

export const LeftPanelSetupTab: React.FC<LeftPanelSetupTabProps> = ({
  active,
  canvasViewMode,
  setCanvasViewMode,
  preset,
  setPreset,
  productName,
  setProductName,
  desc,
  setDesc,
  files,
  fileInputRef,
  onFilesChange,
  onAnalyzeClick,
  isProcessing,
  onDownloadPageImageOnly,
  onDownloadAllImagesOnly,
  onDownloadPageComposite,
  onDownloadAllComposite,
  onDownloadPsd,
  saveWork,
}) => {
  return (
    <div style={{ flex: 1, overflowY: "auto", padding: "24px 20px", display: active ? "block" : "none" }}>
      {/* View Mode */}
      <div className="flex justify-between items-center mb-3 mt-0">
        <span className="text-[11px] font-bold text-gray-500 tracking-widest uppercase">VIEW MODE</span>
      </div>
      <div className="flex bg-[#ffffff08] rounded-lg p-1 border border-[#ffffff0d]">
        <button
          onClick={() => setCanvasViewMode("SCROLL")}
          title="모든 섹션을 한 번에 스크롤하여 확인"
          className={`flex-1 flex items-center justify-center gap-2 py-2 rounded-md text-xs transition-all ${canvasViewMode === "SCROLL" ? "bg-[#ffffff1a] text-[var(--accent-lime)] font-bold" : "text-gray-400 hover:text-gray-200"}`}
        >
          <i className="fa-solid fa-arrows-up-down"></i> Scroll View
        </button>
        <button
          onClick={() => setCanvasViewMode("PAGE")}
          title="한 섹션씩 집중해서 확인 (페이지 넘김)"
          className={`flex-1 flex items-center justify-center gap-2 py-2 rounded-md text-xs transition-all ${canvasViewMode === "PAGE" ? "bg-[#ffffff1a] text-[var(--accent-lime)] font-bold" : "text-gray-400 hover:text-gray-200"}`}
        >
          <i className="fa-solid fa-file-lines"></i> Page View
        </button>
      </div>

      {/* Presets */}
      <div className="flex justify-between items-center mb-3 mt-8">
        <span className="text-[11px] font-bold text-gray-500 tracking-widest uppercase">PRESET MODE</span>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div
          onClick={() => setPreset("FULL_PAGE")}
          title="제품 누끼와 배경을 자동으로 깔끔하게 정리 (추천)"
          className={`relative p-3 rounded-lg border text-center cursor-pointer transition-all ${preset === "FULL_PAGE" ? "bg-[var(--accent-dim)] border-[var(--accent-lime)] text-[var(--accent-lime)]" : "bg-[#ffffff05] border-[#ffffff1a] text-gray-400 hover:border-gray-600"}`}
        >
          <div className="text-sm font-medium mb-1">오토 클린</div>
          <div className="text-[10px] opacity-70">Auto Clean</div>
        </div>
        <div
          onClick={() => setPreset("HERO_CUT")}
          title="다양한 배경과 연출로 창의적인 이미지 생성"
          className={`relative p-3 rounded-lg border text-center cursor-pointer transition-all ${preset === "HERO_CUT" ? "bg-[var(--accent-dim)] border-[var(--accent-lime)] text-[var(--accent-lime)]" : "bg-[#ffffff05] border-[#ffffff1a] text-gray-400 hover:border-gray-600"}`}
        >
          <div className="text-sm font-medium mb-1">크리에이티브</div>
          <div className="text-[10px] opacity-70">Creative</div>
        </div>
      </div>

      {/* Input Data */}
      <div className="flex justify-between items-center mb-3 mt-8">
        <span className="text-[11px] font-bold text-gray-500 tracking-widest uppercase">INPUT DATA</span>
      </div>
      <div className="space-y-2">
        <input
          type="text"
          className="fashion-input w-full"
          placeholder="상품명 (Product Name)"
          value={productName}
          onChange={(e) => setProductName(e.target.value)}
        />
        <input
          type="text"
          className="fashion-input w-full"
          placeholder="설명 (Optional)"
          value={desc}
          onChange={(e) => setDesc(e.target.value)}
        />
      </div>

      {/* Dropzone */}
      <div
        onClick={() => fileInputRef.current?.click()}
        className={`mt-3 border border-dashed rounded-lg p-6 text-center cursor-pointer transition-all hover:bg-[#ffffff05] ${files.length > 0 ? "bg-[#d4ff000d] border-[var(--accent-lime)]" : "border-[#ffffff33]"}`}
      >
        <input type="file" multiple ref={fileInputRef} onChange={onFilesChange} style={{ display: "none" }} />
        <div className="text-2xl text-gray-500 mb-2">
          <i className="fa-solid fa-cloud-arrow-up"></i>
        </div>
        <div className="text-xs text-gray-400">
          {files.length > 0 ? <span className="text-[var(--accent-lime)] font-bold">{files.length} Files Selected</span> : "Drag files here or click"}
        </div>
      </div>

      <button
        onClick={onAnalyzeClick}
        disabled={isProcessing}
        className="btn-fashion-primary w-full mt-6 py-3 flex items-center justify-center gap-2"
      >
        {isProcessing ? (
          <>
            <i className="fa-solid fa-spinner fa-spin"></i> Processing...
          </>
        ) : (
          <>
            <i className="fa-solid fa-bolt"></i> Start Analysis
          </>
        )}
      </button>

      {/* Export */}
      <div className="flex justify-between items-center mb-3 mt-8">
        <span className="text-[11px] font-bold text-gray-500 tracking-widest uppercase">EXPORT</span>
      </div>

      <button onClick={saveWork} className="btn-fashion-secondary w-full mb-3 flex justify-between items-center px-3 py-2 text-xs">
        <span className="flex items-center gap-2"><i className="fa-solid fa-floppy-disk text-gray-400"></i> Save Project</span>
        <span className="text-[10px] text-gray-500">Ctrl+S</span>
      </button>

      <div className="grid grid-cols-2 gap-2 mb-2">
        <div className="flex flex-col gap-1">
          <span className="text-[9px] text-gray-500 font-bold ml-1">IMAGE ONLY</span>
          <div className="flex gap-1">
            <button onClick={onDownloadPageImageOnly} className="btn-fashion-secondary flex-1 text-[10px] py-2 px-1 flex flex-col items-center gap-1 h-auto" title="Current Page only">
              <i className="fa-regular fa-image text-gray-400"></i>
              <span>Page</span>
            </button>
            <button onClick={onDownloadAllImagesOnly} className="btn-fashion-secondary flex-1 text-[10px] py-2 px-1 flex flex-col items-center gap-1 h-auto" title="All pages as individual files">
              <i className="fa-solid fa-images text-gray-400"></i>
              <span>All</span>
            </button>
          </div>
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-[9px] text-gray-500 font-bold ml-1">COMPOSITE (MADE)</span>
          <div className="flex gap-1">
            <button onClick={onDownloadPageComposite} className="btn-fashion-secondary flex-1 text-[10px] py-2 px-1 flex flex-col items-center gap-1 h-auto" title="Current Page with layout">
              <i className="fa-solid fa-layer-group text-gray-400"></i>
              <span>Page</span>
            </button>
            <button onClick={onDownloadAllComposite} className="btn-fashion-secondary flex-1 text-[10px] py-2 px-1 flex flex-col items-center gap-1 h-auto" title="All pages with layout">
              <i className="fa-solid fa-object-group text-gray-400"></i>
              <span>All</span>
            </button>
          </div>
        </div>
      </div>

      <button onClick={onDownloadPsd} className="btn-fashion-secondary w-full mt-1 flex items-center justify-center gap-2 py-2 text-[11px] border-purple-500/20 text-purple-300 hover:bg-purple-500/10">
        <i className="fa-solid fa-file-invoice"></i> PSD Download (Expert)
      </button>
    </div>
  );
};
