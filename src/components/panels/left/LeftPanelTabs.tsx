import React from "react";

interface LeftPanelTabsProps {
  activeTab: "SETUP" | "LEARNING";
  onChange: (tab: "SETUP" | "LEARNING") => void;
}

export const LeftPanelTabs: React.FC<LeftPanelTabsProps> = ({ activeTab, onChange }) => {
  return (
    <div style={{ display: "flex", padding: "16px 20px 0", background: '#000', borderBottom: "1px solid rgba(255,255,255,0.05)", gap: "24px" }}>
      <div
        onClick={() => onChange("SETUP")}
        title="프로젝트 설정 및 데이터 입력"
        style={{
          paddingBottom: "12px",
          fontSize: "12px",
          fontWeight: 800,
          cursor: "pointer",
          borderBottom: "2px solid",
          color: activeTab === "SETUP" ? "var(--accent-lime)" : "#444",
          borderColor: activeTab === "SETUP" ? "var(--accent-lime)" : "transparent",
          transition: "0.3s",
          letterSpacing: 1
        }}
      >
        <i className="fa-solid fa-sliders mr-2"></i> SETUP
      </div>
      <div
        onClick={() => onChange("LEARNING")}
        title="사용법 가이드 및 팁 모음 (준비중)"
        style={{
          paddingBottom: "12px",
          fontSize: "12px",
          fontWeight: 800,
          cursor: "pointer",
          borderBottom: "2px solid",
          color: activeTab === "LEARNING" ? "var(--accent-lime)" : "#444",
          borderColor: activeTab === "LEARNING" ? "var(--accent-lime)" : "transparent",
          transition: "0.3s",
          letterSpacing: 1
        }}
      >
        <i className="fa-solid fa-graduation-cap mr-2"></i> LEARNING CENTER
      </div>
    </div>
  );
};
