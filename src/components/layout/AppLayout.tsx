import React from "react";
import { ModeBar } from "./ModeBar";
import { StepNav, Step } from "./StepNav";
import { PipelineStage } from "../../types";

interface AppLayoutProps {
    children: React.ReactNode; // The content (Canvas, etc)
    rightPanel: React.ReactNode; // The context panel
    leftDrawer?: React.ReactNode; // Optional drawer for step details
    modeBarRightActions?: React.ReactNode;

    // State Props passed from App
    productName: string;
    uiMode: "PREVIEW" | "EDIT" | "OUTPUT";
    setUiMode: (mode: "PREVIEW" | "EDIT" | "OUTPUT") => void;
    isProcessing: boolean;
    pipelineStage: PipelineStage;
    hasPlan: boolean;
    stageProgress?: { stage: string; percent: number };

    // Step Navigation (lifted from App)
    currentStep: Step;
    setStep: (step: Step) => void;
}

export const AppLayout: React.FC<AppLayoutProps> = ({
    children,
    rightPanel,
    leftDrawer,
    modeBarRightActions,
    productName,
    uiMode,
    setUiMode,
    isProcessing,
    pipelineStage,
    hasPlan,
    stageProgress,
    currentStep,
    setStep,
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
            {/* 1. Top Header */}
            <ModeBar
                productName={productName}
                uiMode={uiMode}
                setUiMode={setUiMode}
                isProcessing={isProcessing}
                stage={pipelineStage}
                hasPlan={hasPlan}
                progressPct={progressPct}
                stageProgress={stageProgress}
                rightActions={modeBarRightActions}
            />

            {/* 2. Main Body (Grid) */}
            <div className="flex-1 flex overflow-hidden">

                {/* A. Left Nav (Fixed) */}
                <StepNav
                    currentStep={currentStep}
                    setStep={setStep}
                    pipelineStage={pipelineStage}
                />

                {/* B. Left Drawer (Contextual Option Panel) - Optional */}
                {leftDrawer && (
                    <div className="w-80 bg-white border-r border-gray-200 h-full flex flex-col shadow-lg z-30">
                        {leftDrawer}
                    </div>
                )}

                {/* C. Center Stage (Canvas) */}
                <div className="flex-1 relative bg-slate-100 overflow-hidden shadow-inner">
                    {/* Canvas Container */}
                    {children}

                    {/* Overlays / Toasts could go here */}
                </div>

                {/* D. Right Panel (Commander) - Persistent/Collapsible */}
                <div className="h-full z-40 shadow-xl">
                    {rightPanel}
                </div>

            </div>
        </div>
    );
};
