import React from "react";
import { PipelineStage } from "../../types";

export type Step = "INPUT" | "GENERATE" | "EDIT" | "EXPORT";

interface StepNavProps {
    currentStep: Step;
    setStep: (step: Step) => void;
    pipelineStage: PipelineStage;
}

export const StepNav: React.FC<StepNavProps> = ({
    currentStep,
    setStep,
    pipelineStage,
}) => {
    const steps: { id: Step; label: string; icon: string; desc: string }[] = [
        { id: "INPUT", label: "입력", icon: "📥", desc: "상품/이미지" },
        { id: "GENERATE", label: "생성", icon: "⚙️", desc: "AI 자동구성" },
        { id: "EDIT", label: "편집", icon: "🎨", desc: "WYSIWYG" },
        { id: "EXPORT", label: "출력", icon: "📤", desc: "다운로드" },
    ];

    // Determine which steps are enabled based on pipeline stage
    const isStepEnabled = (stepId: Step): boolean => {
        if (stepId === "INPUT") return true; // Always enabled

        // After COMPLETED or if there's a plan
        const hasCompleted = pipelineStage === PipelineStage.COMPLETED;
        const isProcessing = pipelineStage === PipelineStage.SENSING ||
            pipelineStage === PipelineStage.PLANNING ||
            pipelineStage === PipelineStage.CREATING;

        if (isProcessing) return false; // Disable all except INPUT during processing

        if (stepId === "GENERATE") return true; // Can always try to generate
        if (stepId === "EDIT" || stepId === "EXPORT") return hasCompleted;

        return false;
    };

    // Helper to determine if a step is "complete" or "active" based on pipeline stage
    const getStatusColor = (stepId: Step) => {
        const enabled = isStepEnabled(stepId);
        if (!enabled) return "text-gray-300 cursor-not-allowed opacity-50";
        if (currentStep === stepId) return "bg-indigo-600 text-white shadow-md shadow-indigo-200 scale-105"; // Active
        return "text-gray-500 hover:bg-gray-100 hover:text-gray-900"; // Inactive
    };

    const handleClick = (stepId: Step) => {
        if (isStepEnabled(stepId)) {
            setStep(stepId);
        }
    };

    return (
        <div className="w-20 bg-white border-r border-gray-200 flex flex-col items-center py-6 shrink-0 z-40">
            <div className="flex flex-col gap-6 w-full px-2">
                {steps.map((step) => (
                    <button
                        key={step.id}
                        onClick={() => handleClick(step.id)}
                        disabled={!isStepEnabled(step.id)}
                        className={`flex flex-col items-center justify-center py-3 rounded-xl transition-all duration-200 group relative ${getStatusColor(
                            step.id
                        )}`}
                    >
                        <span className="text-2xl mb-1 group-hover:scale-110 transition-transform duration-200">
                            {step.icon}
                        </span>
                        <span className="text-[10px] font-bold tracking-tight">
                            {step.label}
                        </span>

                        {/* Active Indicator Bar */}
                        {currentStep === step.id && (
                            <div className="absolute left-0 top-1/2 -translate-y-1/2 w-1 h-8 bg-indigo-600 rounded-r-md" />
                        )}
                    </button>
                ))}
            </div>

            <div className="mt-auto">
                <button className="w-10 h-10 rounded-full bg-gray-50 flex items-center justify-center text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition-colors">
                    ?
                </button>
            </div>
        </div>
    );
};
