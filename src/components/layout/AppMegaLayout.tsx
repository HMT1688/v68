import React from "react";
import { FashionTheme } from "../../styles/FashionTheme";
import { LibraryPanel } from "../panels/LibraryPanel";
import LoginModal from "../modals/LoginModal";

import { LogPanel } from "../panels/LogPanel";
import { SamplesPanel } from "../panels/SamplesPanel";
import type { AppController } from "../../hooks/useAppController";

interface AppMegaLayoutProps {
    controller: AppController;
    leftPanelContent: React.ReactNode;
    centerPanelContent: React.ReactNode;
    rightPanelContent: React.ReactNode;
}

export const AppMegaLayout: React.FC<AppMegaLayoutProps> = ({
    controller,
    leftPanelContent,
    centerPanelContent,
    rightPanelContent,
}) => {
    const {
        uiMode,
        setUiMode,
        // isDrawerOpen, // Unused in MVP
        // setIsDrawerOpen, // Unused in MVP
        // activeDrawerTab, // Unused in MVP
        // setActiveDrawerTab, // Unused in MVP
        isRightPanelOpen,
        setIsRightPanelOpen,
        pipeline,
    } = controller;

    const doneSections = (pipeline.sectionProgress || []).filter((s) => s.status === "success" || s.status === "fallback").length;
    const totalSections = (pipeline.sectionProgress || []).length || pipeline.project.plan?.sections?.length || 0;
    const stageLabelMap: Record<string, string> = {
        IDLE: "대기",
        A_IMPORT: "입력",
        A_SENSING: "센싱/OCR",
        B_MASTER_STRATEGY: "정본 전략",
        B_MASTER_LOCK: "정본 고정",
        C_TRACKING: "에셋 추적",
        C_PLAN: "재개",
        D_SECTION_SPEC: "섹션 기획",
        E_CREATE: "이미지 생성",
        F_ADAPT: "렌더/정리",
        MASTER_READY: "정본 확인",
        MASTER_FAILED: "정본 실패",
        COMPLETED: "완료",
        ERROR: "오류",
        SENSING: "센싱",
        PLANNING: "기획",
        CREATING: "생성",
    };
    const stageCode = pipeline.stageProgress?.stage || pipeline.project.currentStage || "IDLE";
    const stageLabel = stageLabelMap[stageCode] || stageCode;

    // MVP Mode: Force Dark Theme & Simplified Layout
    // const isControlPanelOpen = true; // Always open left panel as main control
    const isToolsOpen = isRightPanelOpen;

    return (
        <>
            <FashionTheme />

            {controller.pipeline.connectionStatus.google === 'ok' && (
                <div style={{ position: 'absolute', display: 'none' }}></div>
            )}

            {/* 2. Main Grid Container - Simplified MVP Layout (Black Tone) */}
            <div
                style={{
                    display: "grid",
                    gridTemplateColumns: `360px 1fr ${isToolsOpen ? "320px" : "0px"}`, // Fixed Control (360px) - Canvas - Tools
                    height: "100vh",
                    width: "100vw",
                    backgroundColor: "#000000", // Force Black Background
                    color: "#ffffff",
                    padding: 0, // Remove outer padding for full bleed
                    gap: 0, // Seamless
                    transition: "grid-template-columns 0.4s cubic-bezier(0.2, 0.8, 0.2, 1)",
                    opacity: uiMode === "OUTPUT" ? 0 : 1, // Output Effect (Hide Main)
                }}
            >
                {/* A. Icon Rail Removed for MVP */}

                {/* B. Left Control Panel (Fixed Column) */}
                <div style={{
                    borderRight: '1px solid #222',
                    background: '#050505',
                    display: 'flex',
                    flexDirection: 'column',
                    overflow: 'hidden',
                    position: 'relative',
                    zIndex: 10
                }}>
                    {/* Header for Control Panel */}
                    <div style={{ height: 60, display: 'flex', alignItems: 'center', padding: '0 20px', borderBottom: '1px solid #222' }}>
                        <div className="brand" style={{ fontWeight: 800, letterSpacing: -0.5, fontSize: 18, color: '#fff' }}>
                            V68 <span style={{ color: '#D4FF00' }}>STUDIO</span>
                        </div>
                    </div>

                    {/* Main Content (Directly render leftPanelContent) */}
                    <div style={{ flex: 1, overflow: 'hidden', position: 'relative' }}>
                        {/* We inject leftPanelContent directly, bypassing the drawer tabs for MVP */}
                        {/* Ensure it takes full height/width of container */}
                        <div style={{ height: '100%', overflowY: 'auto' }}>
                            {leftPanelContent}
                        </div>
                    </div>
                </div>

                {/* C. Center Canvas */}
                <div className="canvas-area" style={{ position: 'relative', display: 'flex', flexDirection: 'column', overflow: 'hidden', background: '#000' }}>

                    {/* Top Toolbar (Anchored) */}
                    {controller.pipeline.connectionStatus.google === 'ok' && (
                        <div className="app-toolbar" style={{ borderBottom: '1px solid #222', background: 'rgba(0,0,0,0.8)', height: 60, display: 'flex', alignItems: 'center', padding: '0 20px' }}>

                            {/* ModeSwitcher Removed as per User Request */}

                            <div className="glass-panel" style={{ padding: "4px 10px", borderRadius: 999, marginLeft: 10, background: '#111', border: '1px solid #333' }}>
                                <span style={{ fontSize: 11, color: '#D4FF00', fontWeight: 700 }}>
                                    {stageLabel} · {Math.round(pipeline.stageProgress?.percent || 0)}%
                                </span>
                            </div>

                            <div style={{ flex: 1 }}></div>

                            {/* Wallet / Status (Primary Action) */}
                            <button
                                onClick={controller.handleOpenLogin}
                                className="glass-panel hover:bg-white/10 transition"
                                style={{
                                    padding: '6px 16px',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: 8,
                                    borderRadius: 8,
                                    cursor: 'pointer',
                                    background: '#D4FF00', // Highlight Login/Wallet
                                    border: 'none'
                                }}
                            >
                                <i className="fa-solid fa-wallet text-black"></i>
                                <span style={{ fontSize: 13, color: '#000', fontWeight: 700 }}>
                                    {controller.pipeline.walletBalance > 0 ? `${controller.pipeline.walletBalance} Cr` : 'Login / Wallet'}
                                </span>
                            </button>
                        </div>
                    )}

                    <div style={{ flex: 1, width: '100%', height: '100%', overflow: 'hidden', position: 'relative' }}>
                        {centerPanelContent}
                    </div>
                </div>

                {/* D. Right Stack (Optional Tools) */}
                <div className="right-stack" style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: 16,
                    height: '100%',
                    overflow: 'hidden',
                    position: 'relative',
                    background: '#050505',
                    borderLeft: '1px solid #222'
                }}>
                    <div
                        className="glass-panel active-glow"
                        style={{
                            flex: 1,
                            padding: 0,
                            opacity: isRightPanelOpen ? 1 : 0,
                            transform: isRightPanelOpen ? 'translateX(0)' : 'translateX(20px)',
                            transition: '0.3s'
                        }}
                    >
                        <div className="panel-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', height: 60, padding: '0 16px', borderBottom: '1px solid #222' }}>
                            <span style={{ fontWeight: 700, fontSize: 13 }}>TOOLS & LAYERS</span>
                            <i
                                className="fa-solid fa-chevron-right"
                                style={{ cursor: 'pointer', opacity: 0.5 }}
                                onClick={() => setIsRightPanelOpen(false)}
                            ></i>
                        </div>
                        <div className="panel-content" style={{ padding: 0, overflowY: 'auto', height: 'calc(100% - 60px)' }}>
                            {rightPanelContent}
                        </div>
                    </div>

                    {!isRightPanelOpen && (
                        <div
                            className="glass-panel hover:bg-white/10"
                            onClick={() => setIsRightPanelOpen(true)}
                            style={{
                                position: 'absolute',
                                right: 0,
                                top: 0,
                                width: 40,
                                height: 40,
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                cursor: 'pointer',
                                borderRadius: '0 0 0 12px',
                                background: '#111',
                                border: '1px solid #333'
                            }}
                        >
                            <i className="fa-solid fa-chevron-left"></i>
                        </div>
                    )}
                </div>
            </div>

            {/* StatusIsland Removed (V68 Ready removed) */}

            {/* Output/Preview Overlays Removed */}


            <LoginModal
                isOpen={controller.showLogin}
                onLogin={controller.handleLogin}
                onClose={() => controller.setShowLogin?.(false)}
                isTesting={false}
            />
        </>
    );
};
