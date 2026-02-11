import React from "react";
import type { DrawerTab } from "../../types";

interface IconRailProps {
  activeTab: DrawerTab;
  isDrawerOpen: boolean;
  onTabChange: (tab: DrawerTab) => void;
  onToggleDrawer: () => void;
}

export const IconRail: React.FC<IconRailProps> = ({
  activeTab,
  isDrawerOpen,
  onTabChange,
  onToggleDrawer,
}) => {
  const handleTabClick = (tab: DrawerTab) => {
    if (activeTab === tab && isDrawerOpen) {
      onToggleDrawer(); // Close if clicking active
    } else {
      if (!isDrawerOpen) onToggleDrawer(); // Open if closed
      onTabChange(tab);
    }
  };

  return (
    <div className="glass-panel icon-rail">
      <div
        className={`rail-btn ${activeTab === "setup" && isDrawerOpen ? "active" : ""}`}
        onClick={() => handleTabClick("setup")}
        title="Project Setup"
      >
        <i className="fa-solid fa-sliders"></i>
      </div>
      <div
        className={`rail-btn ${activeTab === "library" && isDrawerOpen ? "active" : ""}`}
        onClick={() => handleTabClick("library")}
        title="Asset Library"
      >
        <i className="fa-solid fa-layer-group"></i>
      </div>
      <div
        className={`rail-btn ${activeTab === "samples" && isDrawerOpen ? "active" : ""}`}
        onClick={() => handleTabClick("samples")}
        title="Sample Templates"
      >
        <i className="fa-solid fa-magnifying-glass"></i>
      </div>
      <div
        className={`rail-btn ${activeTab === "log" && isDrawerOpen ? "active" : ""}`}
        onClick={() => handleTabClick("log")}
        title="Real-time Logs"
      >
        <i className="fa-solid fa-terminal"></i>
      </div>
      <div
        className={`rail-btn ${activeTab === "timeline" && isDrawerOpen ? "active" : ""}`}
        onClick={() => handleTabClick("timeline")}
        title="Time Travel"
      >
        <i className="fa-solid fa-clock-rotate-left"></i>
      </div>

      <div style={{ flex: 1 }}></div>

      <div className="rail-btn" title="Settings">
        <i className="fa-solid fa-gear"></i>
      </div>
    </div>
  );
};
