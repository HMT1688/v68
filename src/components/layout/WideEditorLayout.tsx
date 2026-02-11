import React from "react";
import { ModeBar } from "./ModeBar";
import { PipelineStage } from "../../types";

interface WideEditorLayoutProps {
  children: React.ReactNode;
  rightPanel: React.ReactNode;

  productName: string;
  uiMode: "PREVIEW" | "EDIT" | "OUTPUT";
  setUiMode: (mode: "PREVIEW" | "EDIT" | "OUTPUT") => void;
  isProcessing: boolean;
  pipelineStage: PipelineStage;
  hasPlan: boolean;

  panelsOpen: boolean;
  onTogglePanels: () => void;
  onExitWide: () => void;
}

/**
 * WideEditorLayout
 * - Hash route 전용(예: #/editor)
 * - StepNav/LeftDrawer 제거 → 캔버스 공간 최대로
 * - RightPanel은 overlay로 토글
 */
export const WideEditorLayout: React.FC<WideEditorLayoutProps> = ({
  children,
  rightPanel,
  productName,
  uiMode,
  setUiMode,
  isProcessing,
  pipelineStage,
  hasPlan,
  panelsOpen,
  onTogglePanels,
  onExitWide,
}) => {
  const progressPct = (() => {
    switch (pipelineStage) {
      case PipelineStage.SENSING: return 25;
      case PipelineStage.PLANNING: return 50;
      case PipelineStage.CREATING: return 90;
      case PipelineStage.COMPLETED: return 100;
      case PipelineStage.ERROR: return 100;
      default: return 0;
    }
  })();
  return (
    <div className="h-screen w-screen flex flex-col bg-slate-50 overflow-hidden font-sans">
      <ModeBar
        productName={productName}
        uiMode={uiMode}
        setUiMode={setUiMode}
        isProcessing={isProcessing}
        stage={pipelineStage}
        hasPlan={hasPlan}
        progressPct={progressPct}
        rightActions={
          <div className="flex items-center gap-2">
            <button
              onClick={onTogglePanels}
              className="px-3 py-1 rounded-md text-xs font-bold bg-gray-800/60 border border-gray-700 text-gray-200 hover:bg-gray-700"
              title="우측 패널 토글"
            >
              {panelsOpen ? "패널 숨김" : "패널 표시"}
            </button>
            <button
              onClick={onExitWide}
              className="px-3 py-1 rounded-md text-xs font-bold bg-purple-700/70 border border-purple-500 text-white hover:bg-purple-600"
              title="일반 화면으로 돌아가기"
            >
              일반 화면
            </button>
          </div>
        }
      />

      <div className="flex-1 relative bg-slate-100 overflow-hidden shadow-inner">
        {children}

        {panelsOpen && (
          <div className="absolute top-0 right-0 h-full w-[420px] max-w-[92vw] bg-white border-l border-gray-200 shadow-2xl z-50">
            {rightPanel}
          </div>
        )}
      </div>
    </div>
  );
};

