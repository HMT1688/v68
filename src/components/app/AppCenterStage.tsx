import React from "react";
import ProductAnalysisModal from "../modals/ProductAnalysisModal";
import VerificationModal from "../layout/VerificationModal";
import { EmptyState } from "../layout/EmptyState";
import { ProcessingState } from "../layout/ProcessingState";
import { CenterCanvas } from "../panels/CenterCanvas";
import type { AppController } from "../../hooks/useAppController";

interface AppCenterStageProps {
  controller: AppController;
}

export const AppCenterStage: React.FC<AppCenterStageProps> = ({ controller }) => {
  const {
    pipeline,
    selectedSectionId,
    setSelectedSectionId,
    canvasViewMode,
    uiMode,
    showLogin,
    showRecovery,
    handleLogin,
    handleRecoverProject,
    handleDiscardRecovery,
  } = controller;

  const sectionProgressMap = (pipeline.sectionProgress || []).reduce<Record<string, { status: string; percent: number }>>(
    (acc, item) => {
      acc[item.sectionId] = { status: item.status, percent: item.percent };
      return acc;
    },
    {}
  );

  return (
    <>


      {showRecovery && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="bg-[#0f172a] border border-gray-700 rounded-xl max-w-lg w-full p-6 shadow-2xl">
            <h3 className="text-lg font-bold text-white mb-2">크래시 복구 가능</h3>
            <p className="text-sm text-gray-300 mb-4">
              마지막 자동 저장 프로젝트를 발견했습니다. 복구하시겠습니까?
            </p>
            <div className="flex justify-end gap-3">
              <button
                onClick={handleDiscardRecovery}
                className="px-4 py-2 rounded-md text-gray-300 hover:text-white hover:bg-gray-800"
              >
                폐기
              </button>
              <button
                onClick={handleRecoverProject}
                className="px-4 py-2 rounded-md bg-blue-600 hover:bg-blue-500 text-white font-semibold"
              >
                복구
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="flex-1 w-full h-full relative bg-[#09090b]" style={{ overflow: 'hidden' }}>
        {/* The Base Canvas Surface (Always there for Drops) */}

        <CenterCanvas
          plan={pipeline.project.plan}
          selectedSectionId={selectedSectionId}
          sectionProgressMap={sectionProgressMap}
          onSelectSection={setSelectedSectionId}
          canvasViewMode={canvasViewMode}
          uiMode={uiMode}
          currentPageIndex={controller.currentPageIndex}
          setCurrentPageIndex={controller.setCurrentPageIndex}
          onUpdateTextBlockLayout={(sid, bid, patch) => pipeline.handleUpdateBlockStyle(sid, bid, patch)}
          onUpdateImageLayerLayout={pipeline.handleUpdateImageLayerLayout}
          onAddImageLayer={pipeline.handleAddImageLayer}
          onPasteTextBlock={pipeline.handlePasteTextBlock}
          onDropStage={async (source) => {
            if (typeof source === 'string' && source.startsWith('http')) {
              try {
                // Start processing UI immediately
                pipeline.runPipeline([], controller.pipeline.project.productName || "Sample Product");

                const response = await fetch(source);
                const blob = await response.blob();
                const file = new File([blob], "sample_asset.png", { type: "image/png" });

                // Restart with actual file
                pipeline.runPipeline([file], controller.pipeline.project.productName || "Sample Product");
              } catch (err) {
                console.error("Failed to process dropped asset", err);
              }
            }
          }}
          onDeleteTextBlock={pipeline.handleDeleteBlock}
          onDeleteImageLayer={pipeline.handleDeleteImageLayer}
          onUndo={pipeline.undo}
          onRedo={pipeline.redo}
        />

        {/* Overlays */}
        {pipeline.isProcessing && (
          <div className="absolute inset-0 z-30 pointer-events-auto">
            <ProcessingState
              stage={pipeline.project.currentStage}
              statusMessage={pipeline.processingStatus}
              logs={pipeline.logs}
              progress={pipeline.stageProgress?.percent}
              stageProgress={pipeline.stageProgress}
              telemetry={pipeline.project.pipelineFlags?.telemetry}
              sectionProgress={pipeline.sectionProgress}
            />
          </div>
        )}


        {!pipeline.isProcessing && !pipeline.project.plan && (
          <div className="absolute inset-0 pointer-events-none z-10">
            <div className="pointer-events-auto w-full h-full">
              <EmptyState
                currentPreset={pipeline.preset}
                onSelectPreset={pipeline.setPreset}
                onDrop={async (source) => {
                  if (typeof source === 'string' && source.startsWith('http')) {
                    try {
                      pipeline.runPipeline([], controller.pipeline.project.productName || "Sample Product");
                      const response = await fetch(source);
                      const blob = await response.blob();
                      const file = new File([blob], "sample_asset.png", { type: "image/png" });
                      pipeline.runPipeline([file], controller.pipeline.project.productName || "Sample Product");
                    } catch (err) {
                      console.error("Failed to process dropped asset", err);
                    }
                  }
                }}
              />
            </div>
          </div>
        )}
      </div>

      {/* Global Modals (High Z-Index) - Moved to bottom */}
      <div className="relative z-[100]">
        <ProductAnalysisModal
          isOpen={pipeline.showSensingModal}
          report={pipeline.sensingReport}
          imageUrl={pipeline.sensingPreviewUrl}
          onApprove={() => pipeline.handleApproveSensing()}
          onCancel={pipeline.handleCancelSensing}
        />

        <VerificationModal
          isOpen={pipeline.showVerificationModal}
          imageUrl={pipeline.verifiedImage}
          onConfirm={pipeline.handleApproveVerification}
          onClose={pipeline.handleRejectVerification}
        />
      </div>
    </>
  );
};
