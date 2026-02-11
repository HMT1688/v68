import React from "react";
import RightPanel from "../panels/RightPanel";
import type { AppController } from "../../hooks/useAppController";

interface AppRightPanelProps {
  controller: AppController;
}

export const AppRightPanel: React.FC<AppRightPanelProps> = ({ controller }) => {
  const { pipeline, selectedSection, uiMode } = controller;

  const baseImageOptions = pipeline.project.assetInventory.map((asset) => {
    const flags: string[] = [];
    if (asset.overlayTextFacts?.hasNonKoreanText || asset.overlayTextFacts?.hasChinese) flags.push("FOREIGN");
    if (asset.overlayTextFacts?.hasLargeOverlay) flags.push("TEXT");
    if (asset.isCutoff) flags.push("CUTOFF");
    const flagText = flags.length ? ` · ${flags.join(",")}` : "";
    const label = `${asset.viewType || "asset"} · q${Math.round(asset.qualityScore || 0)}${flagText}`;
    const previewUrl =
      pipeline.project.cleanedAssets?.[asset.fileIndex] ||
      pipeline.project.cleanedAssetMeta?.[asset.fileIndex]?.url ||
      undefined;
    return { fileIndex: asset.fileIndex, label, previewUrl };
  });

  return (
    <RightPanel
      section={selectedSection}
      onUpdateBlockText={pipeline.handleUpdateBlockText}
      onUpdateBlockStyle={pipeline.handleUpdateBlockStyle}
      onAddBlock={pipeline.handleAddTextBlock}
      onDeleteBlock={pipeline.handleDeleteBlock}
      uiMode={uiMode}
      logs={pipeline.logs}
      baseImageOptions={baseImageOptions}
      onSelectBaseImage={(sectionId, fileIndex) => {
        pipeline.handleUpdateSection(sectionId, { sourceFileIndex: fileIndex });
        pipeline.addLog(`베이스 이미지비경: #${fileIndex}`, "PIPE", "INFO");
      }}
      onAddImageLayer={pipeline.handleAddImageLayer}
      onDeleteImageLayer={pipeline.handleDeleteImageLayer}
      onRegenerate={pipeline.handleRegenerateSection}
    />
  );
};
