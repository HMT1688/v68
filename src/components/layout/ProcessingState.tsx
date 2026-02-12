import React, { useEffect, useMemo, useRef, useState } from "react";
import { PipelineStage } from "../../types";
import type { LogEntry, PipelineTelemetryReport } from "../../types";

interface ProcessingStateProps {
    stage: PipelineStage;
    statusMessage: string;
    logs?: LogEntry[];
    progress?: number;
    stageProgress?: { stage: string; percent: number };
    telemetry?: PipelineTelemetryReport;
    sectionProgress?: Array<{
        sectionId: string;
        label: string;
        status: "pending" | "running" | "success" | "fallback" | "error";
        percent: number;
        previewUrl?: string;
    }>;
}

const STAGE_META: Record<string, { label: string; desc: string }> = {
    IDLE: { label: "대기", desc: "작업 시작을 기다리고 있어요" },
    A_IMPORT: { label: "입력 분석", desc: "이미지 구조를 분해하고 정규화합니다" },
    A_SENSING: { label: "센싱/OCR", desc: "제품/텍스트/품질 정보를 추출합니다" },
    B_MASTER_STRATEGY: { label: "정본 전략", desc: "정본 후보와 복원 전략을 결정합니다" },
    B_MASTER_LOCK: { label: "정본 고정", desc: "정본 4뷰와 품질 게이트를 확정합니다" },
    C_TRACKING: { label: "에셋 추적", desc: "유사도 게이트로 같은 제품만 선별합니다" },
    C_PLAN: { label: "기획 재개", desc: "정본 승인 후 기획/생성을 재개합니다" },
    D_SECTION_SPEC: { label: "섹션 기획", desc: "섹션별 레이아웃/카피/뷰 매핑을 구성합니다" },
    E_CREATE: { label: "이미지 생성", desc: "배경 생성 후 정본을 합성합니다" },
    F_ADAPT: { label: "렌더/정리", desc: "최종 렌더와 출력 준비를 진행합니다" },
    MASTER_READY: { label: "정본 확인", desc: "사용자 승인 대기 상태입니다" },
    MASTER_FAILED: { label: "정본 실패", desc: "정본 고정 실패로 재선택이 필요합니다" },
    COMPLETED: { label: "완료", desc: "상세페이지 생성이 완료되었습니다" },
    ERROR: { label: "오류", desc: "에러가 발생해 처리가 중단되었습니다" },
    SENSING: { label: "센싱", desc: "이미지 분석을 수행합니다" },
    PLANNING: { label: "기획", desc: "섹션 구성을 생성합니다" },
    CREATING: { label: "생성", desc: "이미지를 생성·합성합니다" },
};

const toTime = (ts?: string) => {
    if (!ts) return "--:--:--";
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return "--:--:--";
    return d.toLocaleTimeString("ko-KR", { hour12: false });
};

const toElapsed = (start?: string) => {
    if (!start) return "00:00";
    const s = new Date(start).getTime();
    if (!Number.isFinite(s)) return "00:00";
    const diff = Math.max(0, Date.now() - s);
    const sec = Math.floor(diff / 1000);
    const mm = String(Math.floor(sec / 60)).padStart(2, "0");
    const ss = String(sec % 60).padStart(2, "0");
    return `${mm}:${ss}`;
};

export const ProcessingState: React.FC<ProcessingStateProps> = ({
    stage,
    statusMessage,
    logs = [],
    progress = 0,
    stageProgress,
    telemetry,
    sectionProgress = [],
}) => {
    const getTargetPercent = (s: PipelineStage) => {
        switch (s) {
            case "SENSING": return 30;
            case "PLANNING": return 60;
            case "CREATING": return 90;
            case "COMPLETED": return 100;
            default: return 0;
        }
    };

    const targetPercent = typeof stageProgress?.percent === "number"
        ? stageProgress.percent
        : (progress > 0 ? progress : getTargetPercent(stage));

    const [displayPercent, setDisplayPercent] = useState(0);
    const scrollRef = useRef<HTMLDivElement>(null);
    const currentStageKey = stageProgress?.stage || stage || "IDLE";
    const currentMeta = STAGE_META[currentStageKey] || STAGE_META.IDLE;
    const latestLogs = logs.slice(0, 14);
    const firstLogTs = logs[logs.length - 1]?.ts || logs[0]?.ts;
    const [copyState, setCopyState] = useState<"idle" | "ok" | "fail">("idle");
    const currentPercent = Math.round(stageProgress?.percent ?? targetPercent ?? displayPercent);

    const sectionSummary = useMemo(() => {
        const total = sectionProgress.length;
        const done = sectionProgress.filter((s) => s.status === "success" || s.status === "fallback").length;
        const running = sectionProgress.filter((s) => s.status === "running").length;
        const failed = sectionProgress.filter((s) => s.status === "error").length;
        return { total, done, running, failed };
    }, [sectionProgress]);

    const stageSteps = [
        { key: "A_IMPORT", label: "A.입력" },
        { key: "B_MASTER_LOCK", label: "B.정본" },
        { key: "C_TRACKING", label: "C.추적" },
        { key: "D_SECTION_SPEC", label: "D.기획" },
        { key: "E_CREATE", label: "E.생성" },
        { key: "F_ADAPT", label: "F.렌더" },
    ];

    useEffect(() => {
        const interval = setInterval(() => {
            setDisplayPercent((prev) => {
                if (prev === targetPercent) return prev;
                const step = prev < targetPercent ? 1 : -1;
                return prev + step;
            });
        }, 22);
        return () => clearInterval(interval);
    }, [targetPercent]);

    useEffect(() => {
        if (scrollRef.current) {
            scrollRef.current.scrollTop = 0;
        }
    }, [latestLogs.length]);

    const formatDuration = (ms?: number) => {
        if (!Number.isFinite(ms as number)) return "0s";
        const sec = Math.max(0, Math.round((ms || 0) / 1000));
        return `${sec}s`;
    };

    const copyPayload = useMemo(() => {
        const safeLogs = Array.isArray(logs) ? logs : [];
        const sorted = [...safeLogs].sort((a, b) => {
            const ta = new Date(a.ts).getTime();
            const tb = new Date(b.ts).getTime();
            return ta - tb;
        });
        const startTs = sorted[0]?.ts || telemetry?.startedAt || new Date().toISOString();
        const endTs = sorted[sorted.length - 1]?.ts || telemetry?.endedAt || new Date().toISOString();
        const totalSec = telemetry?.totalMs
            ? Math.round(telemetry.totalMs / 1000)
            : Math.max(0, Math.round((new Date(endTs).getTime() - new Date(startTs).getTime()) / 1000));

        const stageLines = (telemetry?.steps || []).map((s) =>
            `${s.step}: ${formatDuration(s.durationMs)} (${s.status})`
        );
        const warningLogs = sorted.filter((l) => l.status === "WARNING" || l.status === "ERROR");

        const lines = [
            `[Run]`,
            `start: ${toTime(startTs)}`,
            `end: ${toTime(endTs)}`,
            `total_sec: ${totalSec}`,
            ``,
            `[Stage]`,
            `current_stage: ${currentMeta.label}`,
            `progress_percent: ${currentPercent}`,
            ...(stageLines.length ? stageLines : [`(telemetry not ready)`]),
            ``,
            `[Section]`,
            `done: ${sectionSummary.done}/${sectionSummary.total || 0}`,
            `running: ${sectionSummary.running}`,
            `failed: ${sectionSummary.failed}`,
            ``,
            `[Errors/Warnings]`,
            ...(warningLogs.length
                ? warningLogs.map((l) => `${toTime(l.ts)} ${l.source} ${l.status} ${l.message}`)
                : [`(none)`]),
            ``,
            `[Realtime Logs]`,
            ...sorted.map((l) => `${toTime(l.ts)} ${l.source} ${l.status} ${l.message}`),
        ];
        return lines.join("\n");
    }, [logs, telemetry, currentMeta.label, currentPercent, sectionSummary]);

    const errorPayload = useMemo(() => {
        const sorted = [...(logs || [])].sort((a, b) => new Date(a.ts).getTime() - new Date(b.ts).getTime());
        const warningLogs = sorted.filter((l) => l.status === "WARNING" || l.status === "ERROR");
        return warningLogs.length
            ? warningLogs.map((l) => `${toTime(l.ts)} ${l.source} ${l.status} ${l.message}`).join("\n")
            : "(none)";
    }, [logs]);

    const copyAll = async () => {
        try {
            if (navigator?.clipboard?.writeText) {
                await navigator.clipboard.writeText(copyPayload);
            } else {
                const ta = document.createElement("textarea");
                ta.value = copyPayload;
                ta.style.position = "fixed";
                ta.style.left = "-9999px";
                document.body.appendChild(ta);
                ta.focus();
                ta.select();
                document.execCommand("copy");
                ta.remove();
            }
            setCopyState("ok");
        } catch {
            setCopyState("fail");
        } finally {
            setTimeout(() => setCopyState("idle"), 1800);
        }
    };

    const copyErrors = async () => {
        try {
            if (navigator?.clipboard?.writeText) {
                await navigator.clipboard.writeText(errorPayload);
            } else {
                const ta = document.createElement("textarea");
                ta.value = errorPayload;
                ta.style.position = "fixed";
                ta.style.left = "-9999px";
                document.body.appendChild(ta);
                ta.focus();
                ta.select();
                document.execCommand("copy");
                ta.remove();
            }
            setCopyState("ok");
        } catch {
            setCopyState("fail");
        } finally {
            setTimeout(() => setCopyState("idle"), 1800);
        }
    };

    return (
        <div className="flex-1 flex flex-col items-center justify-center bg-[#09090b] text-white h-full relative overflow-hidden">
            <div className="absolute inset-0 bg-gradient-to-b from-transparent to-black/80 pointer-events-none" />

            <div className="z-10 flex flex-col items-center justify-center flex-1 w-full px-6 py-8">
                <div className="relative w-56 h-56 flex items-center justify-center mb-6">
                    <svg className="absolute inset-0 w-full h-full -rotate-90" viewBox="0 0 100 100">
                        <circle cx="50" cy="50" r="45" fill="none" stroke="#303030" strokeWidth="4" />
                        <circle
                            cx="50"
                            cy="50"
                            r="45"
                            fill="none"
                            stroke="var(--accent-lime)"
                            strokeWidth="4"
                            strokeDasharray="283"
                            strokeDashoffset={283 - (283 * displayPercent / 100)}
                            className="transition-all duration-300 ease-out"
                        />
                    </svg>

                    <div className="text-center">
                        <div className="text-6xl font-bold text-white tracking-tighter mb-1">{displayPercent}%</div>
                        <div className="text-xs text-[var(--accent-lime)] tracking-[0.18em] font-bold animate-pulse">
                            처리 중
                        </div>
                    </div>
                </div>

                <h2 className="text-2xl text-white font-bold mb-1 text-center px-4">
                    {currentMeta.label}
                </h2>
                <p className="text-sm text-gray-400 mb-2 text-center px-4">
                    {currentMeta.desc}
                </p>
                <p className="text-lg text-gray-200 font-medium mb-8 text-center px-4">
                    {statusMessage || "AI가 상세페이지를 생성하고 있습니다"}
                </p>

                <div className="mb-5 flex items-center gap-2 flex-wrap justify-center">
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

                <div className="w-[980px] max-w-[95vw] grid grid-cols-1 lg:grid-cols-[1fr_1.2fr] gap-3">
                    <div className="rounded-xl border border-gray-800 bg-black/35 p-4">
                        <div className="flex items-center justify-between mb-2">
                            <span className="text-xs text-gray-400">실시간 진행 요약</span>
                            <span className="text-xs text-lime-300">경과 {toElapsed(firstLogTs)}</span>
                        </div>
                        <div className="space-y-2 text-sm">
                            <div className="flex justify-between">
                                <span className="text-gray-400">현재 단계</span>
                                <span className="text-white font-semibold">{currentMeta.label}</span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-gray-400">전체 진행률</span>
                                <span className="text-lime-300 font-semibold">{Math.round(displayPercent)}%</span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-gray-400">섹션 진행</span>
                                <span className="text-white">{sectionSummary.done}/{sectionSummary.total || 0}</span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-gray-400">실행 중 섹션</span>
                                <span className="text-amber-300">{sectionSummary.running}</span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-gray-400">오류 섹션</span>
                                <span className={sectionSummary.failed ? "text-red-300" : "text-gray-500"}>{sectionSummary.failed}</span>
                            </div>
                            {!!telemetry?.steps?.length && (
                                <div className="pt-2 mt-2 border-t border-gray-800">
                                    <div className="text-[11px] text-gray-500 mb-1">Pipeline Telemetry</div>
                                    <div className="space-y-1 max-h-[94px] overflow-y-auto pr-1">
                                        {telemetry.steps.map((s) => (
                                            <div key={`${s.step}-${s.startedAt}`} className="text-[11px] flex justify-between gap-2">
                                                <span className="text-gray-400 truncate">{s.step}</span>
                                                <span className={s.status === "error" ? "text-red-300" : s.status === "skipped" ? "text-amber-300" : "text-lime-300"}>
                                                    {formatDuration(s.durationMs)}
                                                </span>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>

                    <div className="rounded-xl border border-gray-800 bg-black/35 p-3">
                        <div className="flex items-center justify-between mb-2">
                            <span className="text-xs text-gray-300 font-semibold">실시간 디버그 로그</span>
                            <div className="flex items-center gap-2">
                                <span className="text-[11px] text-gray-500">{latestLogs.length}건 표시</span>
                                <button
                                    onClick={copyErrors}
                                    className="text-[11px] px-2 py-1 rounded border border-amber-700/40 bg-[#171717] hover:bg-[#222]"
                                >
                                    에러만 복사
                                </button>
                                <button
                                    onClick={copyAll}
                                    className="text-[11px] px-2 py-1 rounded border border-gray-600 bg-[#171717] hover:bg-[#222]"
                                >
                                    통으로 복사
                                </button>
                            </div>
                        </div>
                        <div ref={scrollRef} className="h-[180px] overflow-y-auto pr-1 space-y-1">
                            {latestLogs.length === 0 ? (
                                <div className="text-xs text-gray-600">로그 수집 중...</div>
                            ) : latestLogs.map((log: any) => (
                                <div key={log.id} className="text-[11px] leading-relaxed rounded bg-[#111] border border-[#1f1f1f] px-2 py-1">
                                    <span className="text-gray-500 mr-2">{toTime(log.ts)}</span>
                                    <span className="text-cyan-300 mr-2">{log.source || "PIPE"}</span>
                                    <span className={log.status === "ERROR" ? "text-red-300" : log.status === "WARNING" ? "text-amber-300" : "text-lime-300"}>
                                        {log.status || "INFO"}
                                    </span>
                                    <span className="text-gray-200 ml-2">{log.message}</span>
                                </div>
                            ))}
                        </div>
                        <div className="mt-2">
                            <div className="text-[11px] text-gray-500 mb-1">복붙용 통합 리포트 (자동 생성)</div>
                            <textarea
                                readOnly
                                value={copyPayload}
                                className="w-full h-24 bg-[#0d0d0d] border border-[#202020] rounded p-2 text-[10px] text-gray-300 resize-none"
                            />
                            {copyState === "ok" && <div className="text-[11px] text-lime-300 mt-1">복사 완료</div>}
                            {copyState === "fail" && <div className="text-[11px] text-red-300 mt-1">복사 실패 (브라우저 권한 확인)</div>}
                        </div>
                    </div>
                </div>

                {sectionProgress.length > 0 && (
                    <div className="w-[980px] max-w-[95vw] mt-3">
                        <div className="text-xs text-gray-400 mb-2 font-semibold">섹션별 진행 현황</div>
                        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2">
                            {sectionProgress.map((sec) => (
                                <div key={sec.sectionId} className="rounded-lg border border-gray-700 bg-black/25 p-2">
                                    <div className="h-14 rounded bg-gray-900 overflow-hidden relative mb-1">
                                        {sec.previewUrl ? (
                                            <img
                                                src={sec.previewUrl}
                                                alt={sec.label}
                                                className="w-full h-full object-cover"
                                                style={{ filter: sec.status === "running" || sec.status === "pending" ? "blur(3px)" : "none" }}
                                            />
                                        ) : (
                                            <div className="w-full h-full bg-gray-800" />
                                        )}
                                        {sec.status === "fallback" && (
                                            <span className="absolute top-1 right-1 text-[10px] px-1 py-0.5 rounded bg-amber-600 text-white">폴백</span>
                                        )}
                                        {sec.status === "error" && (
                                            <span className="absolute top-1 right-1 text-[10px] px-1 py-0.5 rounded bg-red-600 text-white">오류</span>
                                        )}
                                    </div>
                                    <div className="text-[11px] text-gray-300 truncate">{sec.label}</div>
                                    <div className="text-[10px] text-gray-500">{Math.round(sec.percent)}%</div>
                                </div>
                            ))}
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};
