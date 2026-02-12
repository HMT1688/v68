import React, { useState, useEffect, useRef, useCallback } from "react";
import { Stage, Layer, Rect, Group } from "react-konva";
import { Plan, Section, TextLayout, ViewMode } from "../../types";
import { UrlImage } from "../canvas/UrlImage";
import { KonvaTextBlock } from "../canvas/KonvaTextBlock";
import { SECTION_TONE_MAP } from "../../constants";

// [V68 Step 31] 배경색 대비 텍스트 색상 자동 결정
const getContrastColor = (bgHex: string): string => {
  const hex = bgHex.replace("#", "");
  if (hex.length < 6) return "#000000";
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  // W3C 상대 밝기 공식
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.5 ? "#1a1a1a" : "#ffffff";
};

interface CenterCanvasProps {
  plan?: Plan;
  selectedSectionId: string | null;
  sectionProgressMap?: Record<string, { status: string; percent: number }>;
  onSelectSection: (id: string) => void;
  onUpdateTextBlockLayout: (sectionId: string, blockId: string, patch: Partial<TextLayout>) => void;
  onUpdateImageLayerLayout?: (sectionId: string, layerId: string, patch: Partial<{ x: number; y: number; width: number; height: number }>) => void;
  onDeleteTextBlock?: (sectionId: string, blockId: string) => void;
  onDeleteImageLayer?: (sectionId: string, layerId: string) => void;
  onAddImageLayer?: (sectionId: string, source: string | number) => void;
  onPasteTextBlock?: (sectionId: string, block: any) => void;
  onUndo?: () => void;
  onRedo?: () => void;
  uiMode?: "PREVIEW" | "EDIT" | "OUTPUT";
  canvasViewMode: ViewMode;
  currentPageIndex: number;
  setCurrentPageIndex: (index: number) => void;
  onDropStage?: (source: string | number) => void;
}

const CANVAS_WIDTH_FIXED = 800; // px

export const CenterCanvas: React.FC<CenterCanvasProps> = ({
  plan,
  selectedSectionId,
  sectionProgressMap,
  onSelectSection,
  onUpdateTextBlockLayout,
  onUpdateImageLayerLayout,
  onDeleteTextBlock,
  onDeleteImageLayer,
  onAddImageLayer,
  onPasteTextBlock,
  onUndo,
  onRedo,
  uiMode = "PREVIEW",
  canvasViewMode,
  currentPageIndex,
  setCurrentPageIndex,
  onDropStage
}) => {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [lastAction, setLastAction] = useState<string | null>(null); // For Tooltip
  const [clipboard, setClipboard] = useState<any>(null); // [V68 Step 31] Ctrl+C 클립보드
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => {
    try {
      const v = localStorage.getItem("uiTheme");
      if (v === "dark") return true;
      if (v === "light") return false;
      return window.matchMedia?.("(prefers-color-scheme: dark)")?.matches ?? false;
    } catch {
      return false;
    }
  });
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
      if (!mq) return;
      const onChange = () => {
        const v = localStorage.getItem("uiTheme");
        if (v === "dark") setIsDarkMode(true);
        else if (v === "light") setIsDarkMode(false);
        else setIsDarkMode(mq.matches);
      };
      mq.addEventListener?.("change", onChange);
      return () => mq.removeEventListener?.("change", onChange);
    } catch {
      return;
    }
  }, []);

  const stageWidth = CANVAS_WIDTH_FIXED;

  // Helper: Convert % to px
  const toPx = (pct: number, max: number) => (pct / 100) * max;
  // Helper: Convert px to %
  const toPct = (px: number, max: number) => (px / max) * 100;

  // [V68 Step 16] Grid snap + Safe area
  const SNAP_STEP_PCT = 0.5; // 0.5% ≈ 4px at 800px width
  const SAFE_MARGIN_PCT = 5; // 5% safe area margin (aligns with export QA)
  const snapPct = (v: number, step = SNAP_STEP_PCT) => Math.round(v / step) * step;

  // ──────────────────────────────────────────────
  // [Step 17] Alignment & Distribution
  // ──────────────────────────────────────────────
  const showTooltip = (msg: string) => {
    setLastAction(msg);
    setTimeout(() => setLastAction(null), 2000);
  };

  const alignSelected = useCallback((mode: "left" | "centerX" | "right" | "top" | "centerY" | "bottom") => {
    if (selectedIds.length < 1) return;
    const currentSection = plan?.sections.find(s => s.id === selectedSectionId);
    if (!currentSection) return;

    // Get selected objects
    const objects = [
      ...(currentSection.imageLayers || []),
      ...(currentSection.textBlocks || [])
    ].filter(obj => selectedIds.includes(obj.id));

    if (objects.length === 0) return;

    // Calculate Bounding Box of all selected objects
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    objects.forEach(obj => {
      const { x, y, width, height } = obj.layout;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x + width);
      maxY = Math.max(maxY, y + (height || 0));
    });

    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;

    objects.forEach(obj => {
      let patch: any = {};
      const { width, height } = obj.layout;
      if (mode === "left") patch.x = minX;
      if (mode === "centerX") patch.x = centerX - width / 2;
      if (mode === "right") patch.x = maxX - width;
      if (mode === "top") patch.y = minY;
      if (mode === "centerY") patch.y = centerY - (height || 0) / 2;
      if (mode === "bottom") patch.y = maxY - (height || 0);

      // Snap the result
      if (patch.x !== undefined) patch.x = snapPct(patch.x);
      if (patch.y !== undefined) patch.y = snapPct(patch.y);

      if ("text" in obj) onUpdateTextBlockLayout(selectedSectionId!, obj.id, patch);
      else onUpdateImageLayerLayout?.(selectedSectionId!, obj.id, patch);
    });

    showTooltip(`Aligned ${mode.charAt(0).toUpperCase() + mode.slice(1)}`);
  }, [selectedIds, plan, selectedSectionId, onUpdateTextBlockLayout, onUpdateImageLayerLayout, snapPct]);

  const distributeSelected = useCallback((axis: "x" | "y") => {
    if (selectedIds.length < 3) {
      showTooltip("Select 3+ objects to distribute");
      return;
    }
    const currentSection = plan?.sections.find(s => s.id === selectedSectionId);
    if (!currentSection) return;

    const objects = [
      ...(currentSection.imageLayers || []),
      ...(currentSection.textBlocks || [])
    ].filter(obj => selectedIds.includes(obj.id))
      .sort((a, b) => a.layout[axis] - b.layout[axis]);

    if (objects.length < 3) return;

    const first = objects[0];
    const last = objects[objects.length - 1];
    const totalSpace = last.layout[axis] - first.layout[axis];
    const step = totalSpace / (objects.length - 1);

    for (let i = 1; i < objects.length - 1; i++) {
      const obj = objects[i];
      const patch = { [axis]: snapPct(first.layout[axis] + i * step) };
      if ("text" in obj) onUpdateTextBlockLayout(selectedSectionId!, obj.id, patch);
      else onUpdateImageLayerLayout?.(selectedSectionId!, obj.id, patch);
    }
    showTooltip(`Distributed ${axis.toUpperCase()}`);
  }, [selectedIds, plan, selectedSectionId, onUpdateTextBlockLayout, onUpdateImageLayerLayout, snapPct]);

  const handleKeyDown = useCallback((e: KeyboardEvent) => {
    // [Step 17] Typing Guard - Move to top
    const el = document.activeElement as HTMLElement | null;
    const isTyping = el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || (el as any).isContentEditable);
    if (isTyping) return;

    if (uiMode !== "EDIT" || selectedIds.length === 0 || !selectedSectionId) return;

    const mod = e.ctrlKey || (e as any).metaKey;
    const shift = e.shiftKey;
    const currentSection = plan?.sections.find(s => s.id === selectedSectionId);
    if (!currentSection) return;

    // [Step 17] Alignment/Distribution Shortcuts
    if (mod && shift) {
      const key = e.key.toLowerCase();
      if (key === "l") { e.preventDefault(); alignSelected("left"); return; }
      if (key === "e") { e.preventDefault(); alignSelected("centerX"); return; }
      if (key === "r") { e.preventDefault(); alignSelected("right"); return; }
      if (key === "t") { e.preventDefault(); alignSelected("top"); return; }
      if (key === "m") { e.preventDefault(); alignSelected("centerY"); return; }
      if (key === "b") { e.preventDefault(); alignSelected("bottom"); return; }
      if (key === "h") { e.preventDefault(); distributeSelected("x"); return; }
      if (key === "v") { e.preventDefault(); distributeSelected("y"); return; }
    }

    // Delete
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      selectedIds.forEach(id => {
        const isTextBlock = currentSection.textBlocks?.some(b => b.id === id);
        const isImageLayer = currentSection.imageLayers?.some(l => l.id === id);
        if (isTextBlock) onDeleteTextBlock?.(selectedSectionId, id);
        else if (isImageLayer && !id.startsWith("bg-")) onDeleteImageLayer?.(selectedSectionId, id);
      });
      setSelectedIds([]);
      return;
    }

    // Undo/Redo
    if (mod && !shift && e.key.toLowerCase() === "z") { e.preventDefault(); onUndo?.(); return; }
    if ((mod && shift && e.key.toLowerCase() === "z") || (mod && e.key.toLowerCase() === "y")) { e.preventDefault(); onRedo?.(); return; }

    // Duplicate (Ctrl+J) - only handles the first one for simplicity or we can loop
    if (mod && e.key.toLowerCase() === "j") {
      e.preventDefault();
      selectedIds.forEach(id => {
        const imgLayer = currentSection.imageLayers?.find(l => l.id === id);
        const textBlock = currentSection.textBlocks?.find(b => b.id === id);
        if (imgLayer && onAddImageLayer) onAddImageLayer(selectedSectionId, imgLayer.url);
        if (textBlock && onPasteTextBlock) onPasteTextBlock(selectedSectionId, textBlock);
      });
      return;
    }

    // Ctrl+C/V
    if (mod && e.key.toLowerCase() === "c") {
      const id = selectedIds[0];
      const imgLayer = currentSection.imageLayers?.find(l => l.id === id);
      const textBlock = currentSection.textBlocks?.find(b => b.id === id);
      if (imgLayer) setClipboard({ type: "image", data: { ...imgLayer } });
      else if (textBlock) setClipboard({ type: "text", data: { ...textBlock } });
      return;
    }
    if (mod && e.key.toLowerCase() === "v" && clipboard) {
      if (clipboard.type === "image" && onAddImageLayer) onAddImageLayer(selectedSectionId, clipboard.data.url);
      else if (clipboard.type === "text" && onPasteTextBlock) onPasteTextBlock(selectedSectionId, clipboard.data);
      return;
    }

    // Nudge
    if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) {
      e.preventDefault();
      let ratioVal = 1;
      const [aw, ah] = (currentSection.aspectRatio || "1:1").split(":").map(Number);
      ratioVal = aw / ah;
      const stageHeight = stageWidth / ratioVal;

      const stepPx = shift ? 10 : 1;
      const dx = e.key === "ArrowLeft" ? -stepPx : e.key === "ArrowRight" ? stepPx : 0;
      const dy = e.key === "ArrowUp" ? -stepPx : e.key === "ArrowDown" ? stepPx : 0;

      selectedIds.forEach(id => {
        const il = currentSection.imageLayers?.find(l => l.id === id);
        const tb = currentSection.textBlocks?.find(b => b.id === id);
        if (il && onUpdateImageLayerLayout) {
          onUpdateImageLayerLayout(selectedSectionId, id, {
            x: snapPct(il.layout.x + toPct(dx, stageWidth)),
            y: snapPct(il.layout.y + toPct(dy, stageHeight))
          });
        } else if (tb) {
          onUpdateTextBlockLayout(selectedSectionId, id, {
            x: snapPct(tb.layout.x + toPct(dx, stageWidth)),
            y: snapPct(tb.layout.y + toPct(dy, stageHeight))
          });
        }
      });
    }
  }, [uiMode, selectedIds, selectedSectionId, plan, clipboard, onDeleteTextBlock, onDeleteImageLayer, onAddImageLayer, onPasteTextBlock, onUndo, onRedo, onUpdateImageLayerLayout, onUpdateTextBlockLayout, stageWidth, alignSelected, distributeSelected]);

  useEffect(() => {
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleKeyDown]);

  const checkDeselect = (e: any) => {
    const clickedOnEmpty = e.target === e.target.getStage();
    if (clickedOnEmpty) {
      setSelectedIds([]);
    }
  };

  const toggleSelection = useCallback((id: string, multi?: boolean) => {
    if (multi) {
      setSelectedIds(prev => prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]);
    } else {
      setSelectedIds([id]);
    }
  }, []);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  };

  const handleDrop = (e: React.DragEvent, sectionId: string) => {
    e.preventDefault();
    try {
      const dataStr = e.dataTransfer.getData("application/json");
      if (!dataStr) return;
      const data = JSON.parse(dataStr);

      if (data.type === 'image' && data.url && onAddImageLayer) {
        onAddImageLayer(sectionId, data.url);
      }
    } catch (err) {
      console.error("Drop failed", err);
    }
  };

  const handleDropStage = (e: React.DragEvent) => {
    e.preventDefault();
    try {
      const dataStr = e.dataTransfer.getData("application/json");
      if (!dataStr) return;
      const data = JSON.parse(dataStr);
      if (data.url && onDropStage) {
        onDropStage(data.url);
      }
    } catch (err) {
      console.error("Stage drop failed", err);
    }
  };

  const sectionsToRender = plan
    ? (canvasViewMode === "PAGE" ? [plan.sections[currentPageIndex]].filter(Boolean) : plan.sections)
    : [];

  return (
    <div
      className="flex-1 w-full h-full relative"
      style={{ overflow: 'hidden', display: 'flex', flexDirection: 'column' }}
    >
      {/* 1. Main Canvas Area */}
      <div
        className="flex-1 w-full overflow-y-auto custom-scrollbar"
        style={{ background: isDarkMode ? '#0b0b0f' : '#f8f9fa', padding: '40px 0' }}
        ref={containerRef}
      >
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: '100%', minHeight: '100%' }}>
          {sectionsToRender.length > 0 ? (
            sectionsToRender.map((section, i) => {
              let ratioVal = 1;
              const [w, h] = section.aspectRatio ? section.aspectRatio.split(":").map(Number) : [1, 1];
              if (w && h) ratioVal = w / h;

              const stageHeight = stageWidth / ratioVal;
              const textSafeArea = section.textSafeArea || { top: SAFE_MARGIN_PCT, left: SAFE_MARGIN_PCT, right: SAFE_MARGIN_PCT, bottom: SAFE_MARGIN_PCT };
              const contentPadding = Number.isFinite(section.contentPadding as any) ? Number(section.contentPadding) : 2;
              const safeLeftPct = Math.max(0, Math.min(100, textSafeArea.left + contentPadding));
              const safeTopPct = Math.max(0, Math.min(100, textSafeArea.top + contentPadding));
              const safeRightEdgePct = Math.max(safeLeftPct + 1, Math.min(100, 100 - textSafeArea.right - contentPadding));
              const safeBottomEdgePct = Math.max(safeTopPct + 1, Math.min(100, 100 - textSafeArea.bottom - contentPadding));
              const safeBounds = {
                x: toPx(safeLeftPct, stageWidth),
                y: toPx(safeTopPct, stageHeight),
                width: toPx(safeRightEdgePct - safeLeftPct, stageWidth),
                height: toPx(safeBottomEdgePct - safeTopPct, stageHeight),
              };
              const bgColor = SECTION_TONE_MAP[section.type]?.bg || "#ffffff";
              const isSectionSelected = selectedSectionId === section.id;
              const progress = sectionProgressMap?.[section.id];
              const showProgress = !!progress && progress.status !== "success";
              const progressColor =
                progress?.status === "error" ? "#ef4444" :
                  progress?.status === "fallback" ? "#f59e0b" :
                    "#60a5fa";

              return (
                <div
                  key={section.id}
                  className={`mb-8 shadow-2xl transition-all ${isSectionSelected ? "ring-2 ring-[#D4FF00] ring-offset-4" : ""}`}
                  style={{ width: stageWidth, height: stageHeight, background: bgColor, flexShrink: 0, position: "relative" }}
                  onClick={() => onSelectSection(section.id)}
                  onDragOver={handleDragOver}
                  onDrop={(e) => handleDrop(e, section.id)}
                >
                  {showProgress && (
                    <div
                      style={{
                        position: "absolute",
                        margin: 8,
                        zIndex: 5,
                        padding: "4px 8px",
                        borderRadius: 999,
                        background: "rgba(0,0,0,0.72)",
                        color: "#fff",
                        fontSize: 11,
                        fontWeight: 700,
                        border: `1px solid ${progressColor}`,
                      }}
                    >
                      {progress?.status === "fallback" ? "Fallback" : "Generating"} · {Math.round(progress?.percent || 0)}%
                    </div>
                  )}
                  <Stage
                    width={stageWidth}
                    height={stageHeight}
                    onMouseDown={checkDeselect}
                    onTouchStart={checkDeselect}
                  >
                    <Layer>
                      {/* [V68 Step 16] Stage background fill (prevents alpha transparency showing dark UI) */}
                      <Rect
                        x={0}
                        y={0}
                        width={stageWidth}
                        height={stageHeight}
                        fill={bgColor}
                        listening={false}
                      />

                      {/* [V68 Step 16] Safe area guide (5% margin) */}
                      {uiMode === "EDIT" && (
                        <Rect
                          x={safeBounds.x}
                          y={safeBounds.y}
                          width={safeBounds.width}
                          height={safeBounds.height}
                          stroke="rgba(255,0,0,0.35)"
                          dash={[10, 8]}
                          listening={false}
                        />
                      )}

                      {/* Background Image */}
                      {section.imageUrl && !(uiMode === "EDIT" && section.imageLayers?.length) && (
                        <UrlImage
                          fit="cover"
                          image={{ url: section.imageUrl, x: 0, y: 0, width: stageWidth, height: stageHeight }}
                          isSelected={false}
                          onSelect={() => { }}
                          onChange={() => { }}
                          draggable={false}
                        />
                      )}


                      {/* Image Layers */}
                      {section.imageLayers?.map((layer) => (
                        <UrlImage
                          key={layer.id}
                          image={{
                            url: layer.url,
                            x: toPx(layer.layout.x, stageWidth),
                            y: toPx(layer.layout.y, stageHeight),
                            width: toPx(layer.layout.width, stageWidth),
                            height: toPx(layer.layout.height, stageHeight)
                          }}
                          isSelected={selectedIds.includes(layer.id) && uiMode === "EDIT"}
                          onSelect={(multi) => {
                            if (uiMode === "EDIT") {
                              toggleSelection(layer.id, multi);
                              onSelectSection(section.id);
                            }
                          }}
                          onChange={(patch) => onUpdateImageLayerLayout?.(section.id, layer.id, {
                            x: snapPct(toPct(patch.x || 0, stageWidth)),
                            y: snapPct(toPct(patch.y || 0, stageHeight)),
                            width: toPct(patch.width || stageWidth, stageWidth),
                            height: toPct(patch.height || stageHeight, stageHeight)
                          })}
                          shadow={layer.role === "product" ? { enabled: true, color: "rgba(0,0,0,0.22)", blur: 24, offsetX: 0, offsetY: 14, opacity: 1 } : undefined}
                          sourceCrop={layer.crop}
                          draggable={uiMode === "EDIT"}
                        />
                      ))}

                      {/* Text Blocks */}
                      {section.textBlocks?.map((block) => (
                        <KonvaTextBlock
                          key={block.id}
                          block={{
                            ...block,
                            x: toPx(block.layout.x, stageWidth),
                            y: toPx(block.layout.y, stageHeight),
                            width: toPx(block.layout.width, stageWidth),
                            height: block.layout.height ? toPx(block.layout.height, stageHeight) : undefined,
                            fontSize: block.layout.fontSize || 24,
                            lineHeight: block.layout.lineHeight || 1.2,
                            color: block.layout.color || getContrastColor(SECTION_TONE_MAP[section.type]?.bg || "#ffffff"),
                            text: block.text,
                            align: block.layout.align || "left",
                            fontFamily: block.layout.fontFamily || "sans-serif",
                            fontWeight: block.layout.weight
                          }}
                          isSelected={selectedIds.includes(block.id) && uiMode === "EDIT"}
                          onSelect={(multi) => {
                            if (uiMode === "EDIT") {
                              toggleSelection(block.id, multi);
                              onSelectSection(section.id);
                            }
                          }}
                          onChange={(patch) => onUpdateTextBlockLayout(section.id, block.id, {
                            x: snapPct(toPct(patch.x || 0, stageWidth)),
                            y: snapPct(toPct(patch.y || 0, stageHeight)),
                            width: toPct(patch.width || stageWidth, stageWidth)
                          })}
                          draggable={uiMode === "EDIT"}
                          showGuides={uiMode === "EDIT"}
                          stageWidth={stageWidth}
                          stageHeight={stageHeight}
                          safeAreaPct={SAFE_MARGIN_PCT}
                          safeBounds={safeBounds}
                          autoFontScale={section.autoFontScale !== false}
                          overflowGuard={section.overflowGuard !== false}
                          minFontSize={Math.max(24, Number(section.minFontSize || 24))}
                          maxLines={block.type === "TITLE" ? Math.max(1, Number(section.maxTitleLines || 2)) : undefined}
                        />
                      ))}
                    </Layer>
                  </Stage>
                </div>
              );
            })
          ) : (
            /* Base Drop Zone for Empty Stage - REMOVED to avoid overlap with EmptyState */
            <div
              onDragOver={handleDragOver}
              onDrop={handleDropStage}
              className="flex flex-col items-center justify-center h-full w-full"
            />
          )}
        </div>
      </div>

      {/* 2. Floating Pagination Controls */}
      {canvasViewMode === "PAGE" && plan && (
        <div className="absolute bottom-10 left-1/2 -translate-x-1/2 z-[100] flex items-center gap-4 px-6 py-3 bg-black/90 backdrop-blur-xl border border-white/10 rounded-full shadow-2xl">
          <button
            onClick={() => setCurrentPageIndex(Math.max(0, currentPageIndex - 1))}
            disabled={currentPageIndex === 0}
            className="w-10 h-10 flex items-center justify-center rounded-full hover:bg-white/10 disabled:opacity-20 disabled:cursor-not-allowed transition"
          >
            <i className="fa-solid fa-chevron-left text-white"></i>
          </button>

          <div className="flex items-center gap-1 font-mono text-[13px] tracking-widest text-[#D4FF00] font-bold">
            <span>{String(currentPageIndex + 1).padStart(2, '0')}</span>
            <span className="opacity-30">/</span>
            <span className="opacity-50 text-white">{String(plan?.sections?.length || 0).padStart(2, '0')}</span>
          </div>

          <button
            onClick={() => setCurrentPageIndex(Math.min((plan?.sections?.length || 1) - 1, currentPageIndex + 1))}
            disabled={currentPageIndex >= (plan?.sections?.length || 1) - 1}
            className="w-10 h-10 flex items-center justify-center rounded-full hover:bg-white/10 disabled:opacity-20 disabled:cursor-not-allowed transition"
          >
            <i className="fa-solid fa-chevron-right text-white"></i>
          </button>
        </div>
      )}
      {/* 4. Action Tooltip */}
      {lastAction && (
        <div className="absolute top-10 right-1/2 translate-x-1/2 z-[200] px-4 py-2 bg-[#ff3b30] text-white text-[12px] font-bold rounded-full shadow-lg animate-bounce">
          {lastAction}
        </div>
      )}
    </div>
  );
};
