import React from "react";

interface LeftPanelFooterProps {
  walletBalance: number;
}

export const LeftPanelFooter: React.FC<LeftPanelFooterProps> = ({ walletBalance }) => {
  return (
    <div style={{ padding: "16px 20px", borderTop: "1px solid var(--glass-border)", display: "flex", justifyContent: "space-between", alignItems: "center", fontFamily: "var(--font-mono)", fontSize: "11px", color: "#666" }}>
      <span>👤 pixel_user</span>
      <span style={{ color: "var(--accent-lime)" }}>₩{walletBalance.toLocaleString()}</span>
    </div>
  );
};
