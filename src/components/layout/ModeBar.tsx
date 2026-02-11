import React from "react";
import { PipelineStage } from "../../types";

interface ModeBarProps {
    productName: string;
    uiMode: "PREVIEW" | "EDIT" | "OUTPUT";
    setUiMode: (mode: "PREVIEW" | "EDIT" | "OUTPUT") => void;
    isProcessing: boolean;
    stage: PipelineStage;
    hasPlan: boolean;
    progressPct?: number;
    stageProgress?: { stage: string; percent: number };
    rightActions?: React.ReactNode;
}

export const ModeBar: React.FC<ModeBarProps> = ({
    productName,
    uiMode,
    setUiMode,
    isProcessing,
    stage,
    hasPlan,
    progressPct,
    stageProgress,
    rightActions,
}) => {
    // Helper to render pipeline dots/steps small
    const PipelineStepsSmall = () => (
        <div className="flex items-center gap-1 opacity-50">
            {/* 3 grey dots for 'Pipeline visualizer' placeholder */}
            <span className="text-xs font-mono text-gray-500 mr-2">Pipeline visualizer</span>
            <div className="w-2 h-2 rounded-full bg-gray-700"></div>
            <div className="w-8 h-px bg-gray-700"></div>
            <div className="w-2 h-2 rounded-full bg-gray-700"></div>
            <div className="w-8 h-px bg-gray-700"></div>
            <div className="w-2 h-2 rounded-full bg-gray-700"></div>
        </div>
    );

    // Helper for active steps
    const ActivePipeline = () => {
        const steps = [
            { id: "A", label: "A.분석" },
            { id: "B", label: "B.정본" },
            { id: "C", label: "C.추적" },
            { id: "D", label: "D.기획" },
            { id: "E", label: "E.생성" },
            { id: "F", label: "F.렌더" },
        ];
        // simple mapping
        const getStatus = (id: string) => {
            const pct = stageProgress?.percent ?? progressPct ?? 0;
            const required: Record<string, number> = {
                A: 8, B: 46, C: 62, D: 74, E: 84, F: 95
            };
            return pct >= (required[id] || 0) ? "active" : "idle";
        };

        return (
            <div className="flex items-center gap-2">
                {steps.map((s, idx) => (
                    <div key={s.id} className="flex items-center">
                        {idx > 0 && <div className="w-4 h-px bg-gray-700 mx-1"></div>}
                        <div className={`px-3 py-1 rounded-full border text-xs font-bold ${getStatus(s.id) === "active"
                                ? "bg-blue-500/20 border-blue-500 text-blue-400 shadow-[0_0_10px_rgba(59,130,246,0.5)]"
                                : "border-gray-700 text-gray-500"
                            }`}>
                            {s.label}
                        </div>
                    </div>
                ))}
            </div>
        );
    };

    return (
        <div className="h-16 bg-[#111827] border-b border-gray-800 flex items-center justify-between px-6 shrink-0 z-50 text-white shadow-md">

            {/* LEFT AREA */}
            <div className="flex items-center gap-4">
                {isProcessing ? (
                    <div className="flex items-center gap-2 animate-pulse">
                        <span className="text-lg font-bold text-gray-100">AUTO Generation In Progress</span>
                    </div>
                ) : !hasPlan ? (
                    // IDLE STATE
                    <div className="flex items-center gap-3">
                        {/* Sparkle Icon */}
                        <div className="text-blue-400 text-xl">✨</div>
                        <span className="font-bold text-gray-100 text-lg tracking-tight">V68</span>
                        <span className="px-2 py-0.5 rounded border border-gray-700 text-xs text-gray-400 bg-gray-800/50">New Project</span>
                    </div>
                ) : uiMode === "EDIT" ? (
                    // EDIT MODE
                    <div className="flex items-center gap-3">
                        <div className="w-8 h-8 bg-purple-600 rounded-lg flex items-center justify-center text-white font-bold">E</div>
                        <span className="font-bold text-gray-100 text-lg">EDIT MODE</span>
                    </div>
                ) : (
                    // PREVIEW MODE
                    <div className="flex items-center gap-3">
                        <div className="w-8 h-8 bg-blue-600 rounded-lg flex items-center justify-center text-white font-bold">V</div>
                        <span className="font-bold text-gray-100 text-lg">V6S Pipeline Visualizer</span>
                    </div>
                )}
            </div>

            {/* CENTER / RIGHT AREA */}
            <div>
                {isProcessing ? (
                    <div className="flex items-center gap-3">
                      <ActivePipeline />
                      {(typeof progressPct === "number" || typeof stageProgress?.percent === "number") && (
                        <span className="text-xs font-mono text-gray-400">
                          {Math.round(stageProgress?.percent ?? progressPct ?? 0)}%
                        </span>
                      )}
                    </div>
                ) : !hasPlan ? (
                    <PipelineStepsSmall />
                ) : (
                    // PREVIEW/EDIT Toggle when plan exists
                    <div className="flex items-center gap-2 bg-gray-800 rounded-lg p-1">
                        <button
                            onClick={() => setUiMode("PREVIEW")}
                            className={`px-4 py-1.5 rounded-md text-sm font-medium transition-all ${uiMode === "PREVIEW"
                                    ? "bg-blue-600 text-white shadow"
                                    : "text-gray-400 hover:text-gray-200"
                                }`}
                        >
                            미리보기
                        </button>
                        <button
                            onClick={() => setUiMode("EDIT")}
                            className={`px-4 py-1.5 rounded-md text-sm font-medium transition-all ${uiMode === "EDIT"
                                    ? "bg-purple-600 text-white shadow"
                                    : "text-gray-400 hover:text-gray-200"
                                }`}
                        >
                            편집
                        </button>
                        {stage === PipelineStage.COMPLETED && (
                          <button
                            onClick={() => setUiMode("OUTPUT")}
                            className={`px-4 py-1.5 rounded-md text-sm font-medium transition-all ${uiMode === "OUTPUT"
                              ? "bg-emerald-600 text-white shadow"
                              : "text-gray-400 hover:text-gray-200"
                            }`}
                          >
                            출력
                          </button>
                        )}
                    </div>
                )}
            </div>

            {/* FAR RIGHT (Actions + User) */}
            <div className="flex items-center gap-3 pl-6 border-l border-gray-800 ml-6">
                {rightActions}
                {!isProcessing && (
                    <div className="h-8 w-8 rounded-full bg-gray-700 overflow-hidden border border-gray-600 relative group cursor-pointer">
                        <div className="absolute inset-0 flex items-center justify-center text-xs font-bold text-gray-300 group-hover:bg-gray-600 transition">MY</div>
                    </div>
                )}
            </div>
        </div>
    );
};
