import React from "react";
import LeftPanel from "../panels/LeftPanel";
import type { AppController } from "../../hooks/useAppController";

interface AppLeftPanelProps {
  controller: AppController;
  activeTab?: "SETUP" | "LEARNING";
  showTabs?: boolean;
  onTabChange?: (tab: "SETUP" | "LEARNING") => void;
}

export const AppLeftPanel: React.FC<AppLeftPanelProps> = ({ controller, activeTab, showTabs, onTabChange }) => {
  const {
    pipeline,
    setStep,
    canvasViewMode,
    setCanvasViewMode,
    showLogin,
    handleDownloadPageImageOnly,
    handleDownloadAllImagesOnly,
    handleDownloadPageComposite,
    handleDownloadAllComposite,
    handleDownloadPsd,
    handleOpenLogin,
    handleTestConnection,
  } = controller;

  return (
    <LeftPanel
      preset={pipeline.preset}
      setPreset={pipeline.setPreset}
      onAnalyze={pipeline.runPipeline}
      onStartGenerate={() => setStep("GENERATE")}
      isProcessing={pipeline.isProcessing}
      stage={pipeline.project.currentStage}
      walletBalance={pipeline.walletBalance}
      processingStatus={pipeline.processingStatus}
      isConnected={!showLogin && pipeline.connectionStatus.google === "ok"}
      connectionStatus={pipeline.connectionStatus}
      canvasViewMode={canvasViewMode}
      setCanvasViewMode={setCanvasViewMode}
      onDownloadPageImageOnly={handleDownloadPageImageOnly}
      onDownloadAllImagesOnly={handleDownloadAllImagesOnly}
      onDownloadPageComposite={handleDownloadPageComposite}
      onDownloadAllComposite={handleDownloadAllComposite}
      onDownloadPsd={handleDownloadPsd}
      onOpenLogin={handleOpenLogin}
      onTestConnection={handleTestConnection}
      saveWork={pipeline.saveWork}
      loadWork={pipeline.loadWork}
      savedProjects={pipeline.savedProjects}
      activeTab={activeTab}
      showTabs={showTabs}
      onTabChange={onTabChange}
    />
  );
};
