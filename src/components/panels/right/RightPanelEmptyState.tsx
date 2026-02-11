import React from "react";

export const RightPanelEmptyState: React.FC = () => {
  return (
    <div className="flex items-center justify-center h-full text-[#666] text-xs">
      <div>
        <div style={{ fontSize: "24px", marginBottom: "8px", textAlign: "center" }}>👆</div>
        <div>섹션을 선택하세요</div>
      </div>
    </div>
  );
};
