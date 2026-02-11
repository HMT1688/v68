import React from "react";

interface LeftPanelHeaderProps {
  isConnected: boolean;
  onTestConnection?: () => void;
}

export const LeftPanelHeader: React.FC<LeftPanelHeaderProps> = ({ isConnected, onTestConnection }) => {
  return (
    <div style={{ height: "60px", padding: "0 20px", display: "flex", alignItems: "center", justifyContent: "space-between", borderBottom: "1px solid var(--glass-border)" }}>
      <div style={{ fontFamily: "var(--font-serif)", fontSize: "20px", fontWeight: 900 }}>V68</div>
      <div className="flex gap-2">
        <button onClick={onTestConnection} className="btn-fashion-secondary" style={{ padding: "4px 8px", fontSize: "10px" }}>Test</button>
        <div style={{
          width: "8px",
          height: "8px",
          borderRadius: "50%",
          alignSelf: "center",
          background: isConnected ? "var(--accent-lime)" : "#ff3333",
          boxShadow: isConnected ? "0 0 8px var(--accent-lime)" : "none"
        }}></div>
      </div>
    </div>
  );
};
