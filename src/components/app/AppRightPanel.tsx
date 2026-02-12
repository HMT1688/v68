import React from "react";
import RightPanel from "../panels/RightPanel";
import type { AppController } from "../../hooks/useAppController";

interface AppRightPanelProps {
  controller: AppController;
}

export const AppRightPanel: React.FC<AppRightPanelProps> = ({ controller }) => {
  const { pipeline, selectedSection, uiMode } = controller;
  const telemetry = pipeline.project.pipelineFlags?.telemetry;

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
    <div className="h-full flex flex-col">
      {telemetry && (
        <div className="mx-3 mt-3 mb-2 rounded-lg border border-slate-700 bg-slate-900/80 p-3 text-[11px] text-slate-200">
          <div className="flex items-center justify-between mb-2">
            <span className="font-semibold text-slate-100">Pipeline Telemetry</span>
            <span className="text-slate-400">{Math.round((telemetry.totalMs || 0) / 1000)}s</span>
          </div>
          <div className="max-h-28 overflow-auto space-y-1">
            {(telemetry.steps || []).map((step, idx) => (
              <div key={`${step.step}-${idx}`} className="flex items-center justify-between">
                <span className="truncate mr-2">{step.step}</span>
                <span className={`${step.status === "error" ? "text-red-300" : "text-emerald-300"}`}>
                  {Math.round((step.durationMs || 0) / 1000)}s
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="flex-1 min-h-0">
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
      </div>
    </div>
  );
};
