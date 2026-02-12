import React from "react";
import { ProductAnalysisReport } from "../../types";

interface ProductAnalysisModalProps {
    isOpen: boolean;
    report: ProductAnalysisReport | null; // Contains masterCuts & description
    imageUrl?: string; // Fallback legacy single image
    onApprove: () => void;
    onCancel: () => void;
}

const ProductAnalysisModal: React.FC<ProductAnalysisModalProps> = ({
    isOpen,
    report,
    imageUrl,
    onApprove,
    onCancel,
}) => {
    if (!isOpen || !report) return null;

    // Dual-Master Check
    const masterCuts = report.masterCuts || [];
    const hasDualMaster = masterCuts.length > 0;
    const masterGate = report.masterGate;
    const gatePass = masterGate?.pass ?? (masterCuts.length >= 4);
    const gateReasons = masterGate?.reasons || [];
    const gateSoftWarnings = masterGate?.softWarnings || [];
    const gateMode = masterGate?.gateMode || "strict95";
    const gateChecks = masterGate?.checks;
    const hasDiversityWarning = !!gateChecks && !gateChecks.diversityPass &&
        gateSoftWarnings.some((w) => String(w).includes("MASTER_DIVERSITY"));

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[95vh] overflow-y-auto animate-fadeInScale relative flex flex-col">

                {/* Header */}
                <div className="bg-gradient-to-r from-blue-600 to-indigo-700 p-5 sticky top-0 z-20 flex items-center justify-between shadow-md">
                    <div className="flex items-center gap-3 text-white">
                        <div className="p-2 bg-white/20 rounded-lg backdrop-blur-sm">
                            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                            </svg>
                        </div>
                        <div>
                            <h3 className="font-bold text-lg leading-tight">Final Master Review</h3>
                            <p className="text-[11px] text-blue-100 opacity-90 font-mono">
                                Powered by Gemini 3.0 Pro & BiRefNet v2
                            </p>
                        </div>
                    </div>
                    <button onClick={onCancel} className="text-white/70 hover:text-white p-2 hover:bg-white/10 rounded-full transition-all">
                        <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                        </svg>
                    </button>
                </div>

                <div className="p-6 space-y-6 flex-1 overflow-y-auto">

                    {/* 1. Dual-Master Visual Confirmation */}
                    <div>
                        <div className="flex items-center justify-between mb-3 px-1">
                            <span className="text-sm font-bold text-gray-800 flex items-center gap-2">
                                <span className="w-2 h-2 rounded-full bg-green-500 animate-pulse"></span>
                                FINAL MASTER (LOCKED)
                            </span>
                            <span className="text-xs text-gray-400">These assets will be used for creation</span>
                        </div>

                        <div className="mb-3 flex flex-wrap items-center gap-2 text-[11px]">
                            <span className={`px-2 py-1 rounded-full border ${masterCuts.length >= 4 ? "bg-green-50 text-green-700 border-green-200" : "bg-red-50 text-red-700 border-red-200"}`}>
                                4-View {masterCuts.length >= 4 ? "PASS" : "FAIL"}
                            </span>
                            {gateChecks && (
                                <>
                                    <span className={`px-2 py-1 rounded-full border ${gateChecks.identityPass ? "bg-green-50 text-green-700 border-green-200" : "bg-red-50 text-red-700 border-red-200"}`}>
                                        IDENTITY {gateChecks.identityPass ? "PASS" : "FAIL"}
                                    </span>
                                    <span className={`px-2 py-1 rounded-full border ${gateChecks.diversityPass
                                        ? "bg-green-50 text-green-700 border-green-200"
                                        : hasDiversityWarning
                                            ? "bg-amber-50 text-amber-700 border-amber-200"
                                            : "bg-red-50 text-red-700 border-red-200"}`}>
                                        DIVERSITY {gateChecks.diversityPass ? "PASS" : hasDiversityWarning ? "WARN" : "FAIL"}
                                    </span>
                                    <span className={`px-2 py-1 rounded-full border ${gateChecks.qualityPass ? "bg-green-50 text-green-700 border-green-200" : "bg-red-50 text-red-700 border-red-200"}`}>
                                        QUALITY {gateChecks.qualityPass ? "PASS" : "FAIL"}
                                    </span>
                                </>
                            )}
                            <span className={`px-2 py-1 rounded-full border ${masterGate?.kpiPass95 ? "bg-green-50 text-green-700 border-green-200" : "bg-red-50 text-red-700 border-red-200"}`}>
                                KPI95 {masterGate?.kpiPass95 ? "PASS" : "FAIL"}
                            </span>
                            {typeof masterGate?.kpiPassUsable === "boolean" && (
                                <span className={`px-2 py-1 rounded-full border ${masterGate?.kpiPassUsable ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-red-50 text-red-700 border-red-200"}`}>
                                    KPI-USABLE {masterGate?.kpiPassUsable ? "PASS" : "FAIL"}
                                </span>
                            )}
                            <span className="px-2 py-1 rounded-full border bg-slate-50 text-slate-700 border-slate-200">
                                MODE {gateMode.toUpperCase()}
                            </span>
                            <span className={`px-2 py-1 rounded-full border font-bold ${gatePass ? "bg-blue-50 text-blue-700 border-blue-200" : "bg-red-50 text-red-700 border-red-200"}`}>
                                HARD GATE {gatePass ? "OPEN" : "LOCKED"}
                            </span>
                            {!gatePass && gateReasons.length > 0 && (
                                <span className="text-red-600">사유: {gateReasons.join(", ")}</span>
                            )}
                            {gatePass && gateSoftWarnings.length > 0 && (
                                <span className="text-amber-600">경고: {gateSoftWarnings.join(", ")}</span>
                            )}
                        </div>

                        {hasDualMaster ? (
                            <div className="grid grid-cols-2 gap-4">
                                {masterCuts.map((cut, idx) => (
                                    <div key={cut.id || idx} className="group relative aspect-square bg-gray-50 rounded-xl overflow-hidden border-2 border-dashed border-gray-200 hover:border-blue-400 transition-colors">
                                        {/* Checkerboard Pattern for Transparency feel (optional, but preview is white bg) */}
                                        <img
                                            src={cut.previewUrl || (cut as any).sourcePreviewUrl}
                                            alt={`Master ${idx + 1}`}
                                            className="w-full h-full object-contain p-4 transition-transform duration-500 group-hover:scale-105"
                                        />
                                        <div className="absolute top-3 left-3 flex gap-2">
                                            <span className="bg-black/70 backdrop-blur-md text-white text-[10px] font-bold px-2.5 py-1 rounded-full border border-white/20 shadow-sm uppercase tracking-wide">
                                                {cut.viewType || `Angle ${idx + 1}`}
                                            </span>
                                            {idx === 0 && (
                                                <span className="bg-blue-600/90 text-white text-[10px] font-bold px-2 py-1 rounded-full shadow-sm">
                                                    MAIN
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        ) : (
                            // Fallback Single View
                            <div className="flex flex-col items-center justify-center p-8 bg-gray-50 rounded-xl border-2 border-dashed border-gray-200">
                                <div className="w-48 h-48 relative mb-2">
                                    {imageUrl ? (
                                        <img src={imageUrl} alt="Identified Product" className="w-full h-full object-contain" />
                                    ) : (
                                        <div className="flex items-center justify-center h-full text-gray-300">No Image</div>
                                    )}
                                </div>
                                <span className="text-xs text-orange-500 font-medium px-3 py-1 bg-orange-50 rounded-full border border-orange-100">
                                    ⚠ Single Source Only
                                </span>
                            </div>
                        )}
                    </div>

                    {/* 2. Gemini Analysis Report */}
                    <div className="space-y-4">
                        <div className="text-center space-y-2">
                            {report.category && (
                                <span className="inline-block px-3 py-1 bg-blue-50 text-blue-600 rounded-lg text-xs font-bold uppercase tracking-wider border border-blue-100">
                                    {report.category}
                                </span>
                            )}
                            <h2 className="text-2xl font-extrabold text-gray-900 leading-tight">
                                {report.productName}
                            </h2>
                            <p className="text-sm text-gray-500 font-medium">{report.targetAudience}</p>
                        </div>

                        {/* Description Box (Gemini 3.0) */}
                        {report.productDescription && (
                            <div className="bg-slate-50 border-l-4 border-blue-500 p-4 rounded-r-lg italic text-gray-700 text-sm leading-relaxed shadow-sm">
                                "{report.productDescription}"
                            </div>
                        )}

                        {/* Analysis Grid */}
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            {/* Features */}
                            <div className="bg-white rounded-xl p-5 border border-gray-200 shadow-sm">
                                <h4 className="font-bold text-gray-800 text-sm mb-3 flex items-center gap-2">
                                    <span>✨</span> Key Features
                                </h4>
                                <ul className="space-y-2">
                                    {report.features.slice(0, 4).map((feat, idx) => (
                                        <li key={idx} className="flex items-start gap-2.5 text-sm text-gray-600">
                                            <div className="mt-1.5 w-1.5 h-1.5 rounded-full bg-blue-500 shrink-0" />
                                            <span className="leading-snug">{feat}</span>
                                        </li>
                                    ))}
                                </ul>
                            </div>

                            {/* Strategy */}
                            <div className="bg-gradient-to-br from-purple-50 to-white rounded-xl p-5 border border-purple-100 shadow-sm">
                                <h4 className="font-bold text-purple-800 text-sm mb-3">🎨 Visual Strategy</h4>
                                <p className="text-xs text-gray-600 leading-relaxed mb-4">
                                    {report.designStrategy}
                                </p>
                                <div className="flex items-center justify-between pt-3 border-t border-purple-100">
                                    <span className="text-xs font-semibold text-gray-500">Suggested Volume</span>
                                    <span className="text-sm font-bold text-purple-600 bg-purple-100 px-2 py-1 rounded">
                                        {report.recommendedPageCount} Pages
                                    </span>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div className="text-center px-4 py-2 bg-yellow-50 rounded-lg border border-yellow-100 text-xs text-yellow-700 flex items-start gap-2 justify-center">
                        <span className="text-base">💡</span>
                        <span className="text-left">
                            This is the <b>final master after Factory QA</b>. <br />
                            Approving here will proceed directly to section planning and rendering.
                        </span>
                    </div>

                </div>

                {/* Actions */}
                <div className="p-5 border-t border-gray-100 bg-gray-50/50 backdrop-blur rounded-b-2xl flex gap-3 z-20">
                    <button
                        onClick={onCancel}
                        className="flex-1 py-3.5 px-6 bg-white border border-gray-300 text-gray-700 font-bold rounded-xl hover:bg-gray-100 hover:border-gray-400 transition-all text-sm"
                    >
                        RETRY / CANCEL
                    </button>
                    <button
                        onClick={onApprove}
                        disabled={!gatePass}
                        className={`flex-[2] py-3.5 px-6 text-white font-bold rounded-xl shadow-lg transition-all flex items-center justify-center gap-2 text-sm ${gatePass
                            ? "bg-blue-600 hover:bg-blue-700 shadow-blue-200/50 hover:shadow-xl hover:shadow-blue-300/50 transform hover:-translate-y-0.5"
                            : "bg-gray-400 cursor-not-allowed opacity-70"
                            }`}
                    >
                        <span>{gatePass ? "APPROVE FINAL MASTER & START" : "4-VIEW + KPI PASS REQUIRED"}</span>
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14 5l7 7m0 0l-7 7m7-7H3" />
                        </svg>
                    </button>
                </div>
            </div>
        </div>
    );
};

export default ProductAnalysisModal;
