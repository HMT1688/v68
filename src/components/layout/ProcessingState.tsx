import React, { useEffect, useState, useRef } from 'react';
import { PipelineStage } from '../../types';

interface ProcessingStateProps {
    stage: PipelineStage;
    statusMessage: string;
    logs?: any[];
    progress?: number; // Added explicit progress
    stageProgress?: { stage: string; percent: number };
    sectionProgress?: Array<{
        sectionId: string;
        label: string;
        status: "pending" | "running" | "success" | "fallback" | "error";
        percent: number;
        previewUrl?: string;
    }>;
}

export const ProcessingState: React.FC<ProcessingStateProps> = ({ stage, statusMessage, logs = [], progress = 0, stageProgress, sectionProgress = [] }) => {
    // Determine target percentage based on stage
    const getTargetPercent = (s: PipelineStage) => {
        switch (s) {
            case "SENSING": return 30;
            case "PLANNING": return 60;
            case "CREATING": return 90;
            case "COMPLETED": return 100;
            default: return 0;
        }
    };

    // If explicit progress is provided (>0), use it. Otherwise fallback to stage defaults.
    // However, for SENSING, we want 0-30 map? No, user wants synchronization.
    // If progress is passed, it is the truth.
    const targetPercent = typeof stageProgress?.percent === "number"
        ? stageProgress.percent
        : (progress > 0 ? progress : getTargetPercent(stage));
    const [displayPercent, setDisplayPercent] = useState(0);
    const scrollRef = useRef<HTMLDivElement>(null);
    const stageSteps = [
        { key: "A_IMPORT", label: "A.분석" },
        { key: "B_MASTER_LOCK", label: "B.정본" },
        { key: "C_TRACKING", label: "C.추적" },
        { key: "D_SECTION_SPEC", label: "D.기획" },
        { key: "E_CREATE", label: "E.생성" },
        { key: "F_ADAPT", label: "F.렌더" },
    ];

    // Smooth animation for percentage
    useEffect(() => {
        const interval = setInterval(() => {
            setDisplayPercent(prev => {
                if (prev >= targetPercent) {
                    clearInterval(interval);
                    return prev;
                }
                return prev + 1;
            });
        }, 30); // Speed of animation
        return () => clearInterval(interval);
    }, [targetPercent]);

    // Auto-scroll logs
    useEffect(() => {
        if (scrollRef.current) {
            scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
        }
    }, [logs]);

    return (
        <div className="flex-1 flex flex-col items-center justify-center bg-[#09090b] text-white h-full relative overflow-hidden">
            {/* Minimal Background */}
            <div className="absolute inset-0 bg-gradient-to-b from-transparent to-black/80 pointer-events-none"></div>

            <div className="z-10 flex flex-col items-center justify-center flex-1">

                {/* Big Percentage Ring */}
                <div className="relative w-64 h-64 flex items-center justify-center mb-8">
                    {/* SVG Ring */}
                    <svg className="absolute inset-0 w-full h-full -rotate-90" viewBox="0 0 100 100">
                        <circle
                            cx="50" cy="50" r="45"
                            fill="none"
                            stroke="#333"
                            strokeWidth="4"
                        />
                        <circle
                            cx="50" cy="50" r="45"
                            fill="none"
                            stroke="var(--accent-lime)"
                            strokeWidth="4"
                            strokeDasharray="283"
                            strokeDashoffset={283 - (283 * displayPercent / 100)}
                            className="transition-all duration-300 ease-out"
                        />
                    </svg>

                    {/* Text Center */}
                    <div className="text-center">
                        <div className="text-6xl font-bold text-white tracking-tighter mb-1">
                            {displayPercent}%
                        </div>
                        <div className="text-sm text-[var(--accent-lime)] uppercase tracking-widest font-bold animate-pulse">
                            Processing
                        </div>
                    </div>
                </div>

                {/* Status Message */}
                <h2 className="text-xl text-gray-300 font-medium mb-12 text-center px-4">
                    {statusMessage || "AI가 상세페이지를 생성하고 있습니다..."}
                </h2>

                <div className="mb-8 flex items-center gap-2 flex-wrap justify-center">
                {stageSteps.map((s) => {
                        const stepPctMap: Record<string, number> = {
                            A_IMPORT: 8,
                            B_MASTER_LOCK: 46,
                            C_TRACKING: 62,
                            D_SECTION_SPEC: 74,
                            E_CREATE: 84,
                            F_ADAPT: 95,
                        };
                        const active = (stageProgress?.percent ?? targetPercent) >= (stepPctMap[s.key] || 0);
                        return (
                            <div
                                key={s.key}
                                className={`px-3 py-1 rounded-full text-[11px] border ${active ? "border-lime-400 text-lime-300 bg-lime-500/10" : "border-gray-700 text-gray-500"}`}
                            >
                                {s.label}
                            </div>
                        );
                    })}
                </div>

                {sectionProgress.length > 0 && (
                    <div className="w-[680px] max-w-[90vw] mb-8">
                        <div className="text-xs text-gray-400 mb-2 font-semibold">Section Progress</div>
                        <div className="grid grid-cols-3 gap-2">
                            {sectionProgress.map((sec) => (
                                <div key={sec.sectionId} className="rounded-lg border border-gray-700 bg-black/30 p-2">
                                    <div className="h-14 rounded bg-gray-900 overflow-hidden relative mb-1">
                                        {sec.previewUrl ? (
                                            <img
                                                src={sec.previewUrl}
                                                alt={sec.label}
                                                className="w-full h-full object-cover"
                                                style={{ filter: sec.status === "running" || sec.status === "pending" ? "blur(4px)" : "none" }}
                                            />
                                        ) : (
                                            <div className="w-full h-full bg-gray-800" />
                                        )}
                                        {sec.status === "fallback" && (
                                            <span className="absolute top-1 right-1 text-[10px] px-1.5 py-0.5 rounded bg-amber-600 text-white">기본배경</span>
                                        )}
                                        {sec.status === "error" && (
                                            <span className="absolute top-1 right-1 text-[10px] px-1.5 py-0.5 rounded bg-red-600 text-white">실패</span>
                                        )}
                                    </div>
                                    <div className="text-[11px] text-gray-300 truncate">{sec.label}</div>
                                    <div className="text-[10px] text-gray-500">{Math.round(sec.percent)}%</div>
                                </div>
                            ))}
                        </div>
                    </div>
                )}

                {/* Simple Log Stream (Optional visibility if user annoyed, but keeping generic) */}
                <div className="w-[400px] h-[32px] overflow-hidden text-center">
                    <p className="text-xs text-gray-600 font-mono">
                        {logs.length > 0 ? logs[0].message : "Initializing..."}
                    </p>
                </div>
            </div>
        </div>
    );
};
