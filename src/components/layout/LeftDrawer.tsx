import React from "react";
import type { DrawerTab } from "../../types";

interface LeftDrawerProps {
    isOpen: boolean;
    activeTab: DrawerTab;
    onClose: () => void;
    children: React.ReactNode;
}

export const LeftDrawer: React.FC<LeftDrawerProps> = ({ isOpen, activeTab, onClose, children }) => {
    return (
        <div
            className={`glass-panel active-glow drawer-panel ${isOpen ? "open" : "closed"}`}
            style={{
                width: isOpen ? 320 : 0,
                opacity: isOpen ? 1 : 0,
                marginRight: isOpen ? -16 : 0, // Negative margin to pull canvas closer? Check mockup logic
                // Mockup: margin-right: -16px; (grid gap compensation?)
                // Mockup Grid: 80px auto 1fr...
                // If drawer is closed (width 0), it disappears.
                transition: "width 0.4s cubic-bezier(0.2, 0.8, 0.2, 1), opacity 0.3s",
                border: isOpen ? undefined : "none",
                overflow: "hidden",
                display: "flex",
                flexDirection: "column",
                height: "calc(100vh - 40px)", // Adjusted for padding
                marginTop: 20,
                marginBottom: 20,
            }}
        >
            {isOpen && (
                <>
                    <div className="panel-header" onClick={onClose} style={{
                        padding: 24,
                        fontSize: 12,
                        fontWeight: 700,
                        color: "#666",
                        letterSpacing: 1,
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        cursor: "pointer"
                    }}>
                        {activeTab.toUpperCase()} <i className="fa-solid fa-chevron-left"></i>
                    </div>
                    <div className="panel-content" style={{ padding: "0 24px 24px", overflowY: "auto", flex: 1, minWidth: 320 }}>
                        {/* Content Injection */}
                        {children}
                    </div>
                </>
            )}
        </div>
    );
};
