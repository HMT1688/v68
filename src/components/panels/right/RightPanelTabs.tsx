import React from "react";

interface RightPanelTabsProps {
  activeTab: "INSPECTOR" | "COMMANDER";
  onChange: (tab: "INSPECTOR" | "COMMANDER") => void;
}

export const RightPanelTabs: React.FC<RightPanelTabsProps> = ({ activeTab, onChange }) => {
  return (
    <div style={{ display: "flex", padding: "16px 20px 0", borderBottom: "1px solid var(--glass-border)", gap: "20px" }}>
      <div
        onClick={() => onChange("INSPECTOR")}
        style={{
          paddingBottom: "12px",
          fontSize: "13px",
          fontWeight: 600,
          cursor: "pointer",
          borderBottom: "2px solid transparent",
          color: activeTab === "INSPECTOR" ? "var(--accent-lime)" : "#666",
          borderColor: activeTab === "INSPECTOR" ? "var(--accent-lime)" : "transparent",
          transition: "0.2s",
        }}
      >
        INSPECTOR
      </div>
      <div
        onClick={() => onChange("COMMANDER")}
        style={{
          paddingBottom: "12px",
          fontSize: "13px",
          fontWeight: 600,
          cursor: "pointer",
          borderBottom: "2px solid transparent",
          color: activeTab === "COMMANDER" ? "var(--accent-lime)" : "#666",
          borderColor: activeTab === "COMMANDER" ? "var(--accent-lime)" : "transparent",
          transition: "0.2s",
        }}
      >
        COMMANDER
      </div>
    </div>
  );
};
