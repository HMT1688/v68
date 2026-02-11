import React from "react";
import type { LogEntry, Section } from "../../types";
import { RightPanelTabs } from "./right/RightPanelTabs";
import { RightPanelCommander } from "./right/RightPanelCommander";
import { RightPanelInspector } from "./right/RightPanelInspector";
import { RightPanelEmptyState } from "./right/RightPanelEmptyState";
import { useRightPanelState } from "./right/useRightPanelState";

interface RightPanelProps {
  section: Section | null;
  onUpdateBlockText: (sectionId: string, blockId: string, text: string) => void;
  onUpdateBlockStyle: (sectionId: string, blockId: string, patch: any) => void;
  onAddBlock: (sectionId: string) => void;
  onDeleteBlock?: (sectionId: string, blockId: string) => void;
  logs: LogEntry[];
  uiMode?: "PREVIEW" | "EDIT" | "OUTPUT";
  onRegenerate?: (sectionId: string, prompt: string, role: "PRODUCT" | "SCENE") => void;
  onSelectBaseImage?: (sectionId: string, fileIndex: number) => void;
  baseImageOptions?: Array<{ fileIndex: number; label: string; previewUrl?: string }>;
  onAddImageLayer?: (sectionId: string, fileIndex: number) => void;
  onDeleteImageLayer?: (sectionId: string, layerId: string) => void;
}

const RightPanel: React.FC<RightPanelProps> = ({
  section,
  onUpdateBlockText,
  onUpdateBlockStyle,
  onAddBlock,
  onDeleteBlock,
  onRegenerate,
  onSelectBaseImage,
  baseImageOptions,
  onAddImageLayer,
  onDeleteImageLayer,
  logs,
  uiMode,
}) => {
  const {
    activeTab,
    setActiveTab,
    regenPrompt,
    setRegenPrompt,
    regenRole,
    setRegenRole,
    layerFileIndex,
    setLayerFileIndex,
  } = useRightPanelState(section);

  if (!section) {
    return <RightPanelEmptyState />;
  }

  const effectiveBaseIndex = typeof section.sourceFileIndex === "number" ? section.sourceFileIndex : (section.sourceAssetIndices?.[0] ?? null);
  const effectiveBasePreview = effectiveBaseIndex !== null && baseImageOptions ? baseImageOptions.find((opt) => opt.fileIndex === effectiveBaseIndex)?.previewUrl : undefined;

  return (
    <div className="flex flex-col h-full text-white">
      {/* TABS */}
      <RightPanelTabs activeTab={activeTab} onChange={setActiveTab} />

      <div style={{ flex: 1, overflowY: "auto", padding: "24px 20px" }}>

        {/* COMMANDER CONSOLE */}
        {activeTab === "COMMANDER" && uiMode === "EDIT" && (
          <RightPanelCommander
            sectionId={section.id}
            regenPrompt={regenPrompt}
            setRegenPrompt={setRegenPrompt}
            regenRole={regenRole}
            setRegenRole={setRegenRole}
            onRegenerate={onRegenerate}
            baseImageOptions={baseImageOptions}
            selectedBaseIndex={typeof section.sourceFileIndex === "number" ? section.sourceFileIndex : undefined}
            effectiveBasePreview={effectiveBasePreview}
            onSelectBaseImage={onSelectBaseImage}
          />
        )}

        {/* INSPECTOR */}
        {activeTab === "INSPECTOR" && (
          <RightPanelInspector
            section={section}
            onUpdateBlockText={onUpdateBlockText}
            onUpdateBlockStyle={onUpdateBlockStyle}
            onAddBlock={onAddBlock}
            onDeleteBlock={onDeleteBlock}
            baseImageOptions={baseImageOptions}
            layerFileIndex={layerFileIndex}
            setLayerFileIndex={setLayerFileIndex}
            onAddImageLayer={onAddImageLayer}
            onDeleteImageLayer={onDeleteImageLayer}
          />
        )}
      </div>
    </div>
  );
};

export default RightPanel;



