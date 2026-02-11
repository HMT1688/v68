import React from "react";
import { AppLeftPanel } from "./AppLeftPanel";
import { AppRightPanel } from "./AppRightPanel";
import { AppCenterStage } from "./AppCenterStage";
import { WideEditorLayout } from "../layout/WideEditorLayout";
import { WysiwygPreview } from "../layout/WysiwygPreview";
import { FashionTheme } from "../../styles/FashionTheme";
import { AppMegaLayout } from "../layout/AppMegaLayout";
import type { AppController } from "../../hooks/useAppController";

interface AppWorkspaceProps {
  controller: AppController;
}

export const AppWorkspace: React.FC<AppWorkspaceProps> = ({ controller }) => {
  const {
    pipeline,
    uiMode,
    setUiMode,
    route,
    isWideEditor,
    widePanelsOpen,
    setWidePanelsOpen,
    handleExitWideEditor,
  } = controller;

  const leftDrawerNode = <AppLeftPanel controller={controller} />;
  const rightPanelNode = <AppRightPanel controller={controller} />;
  const centerStageNode = <AppCenterStage controller={controller} />;

  // WYSIWYG Preview Mode
  if (route === "/preview" && pipeline.project.plan) {
    return (
      <>
        <FashionTheme />
        <WysiwygPreview project={pipeline.project} onClose={() => window.location.hash = "/"} />
      </>
    );
  }

  // Wide editor (Legacy, kept just in case)
  if (isWideEditor) {
    return (
      <WideEditorLayout
        productName={pipeline.project.productName}
        uiMode={uiMode}
        setUiMode={setUiMode}
        isProcessing={pipeline.isProcessing}
        pipelineStage={pipeline.project.currentStage}
        hasPlan={!!pipeline.project.plan}
        rightPanel={rightPanelNode}
        panelsOpen={widePanelsOpen}
        onTogglePanels={() => setWidePanelsOpen((v) => !v)}
        onExitWide={handleExitWideEditor}
      >
        {centerStageNode}
      </WideEditorLayout>
    );
  }

  // New Mega Layout (Replaces AppPanelLayout)
  return (
    <AppMegaLayout
      controller={controller}
      leftPanelContent={leftDrawerNode}
      centerPanelContent={centerStageNode}
      rightPanelContent={rightPanelNode}
    />
  );
};
