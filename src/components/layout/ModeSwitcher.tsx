import React from "react";
import type { UiMode } from "../../hooks/useAppController";

interface ModeSwitcherProps {
  currentMode: UiMode;
  onModeChange: (mode: UiMode) => void;
}

export const ModeSwitcher: React.FC<ModeSwitcherProps> = ({ currentMode, onModeChange }) => {
  return (
    <div className="mode-bar">
      <div
        className={`mode-btn ${currentMode === "EDIT" ? "active" : ""}`}
        onClick={() => onModeChange("EDIT")}
      >
        <i className="fa-solid fa-pen-ruler"></i> EDIT
      </div>
      <div
        className={`mode-btn ${currentMode === "PREVIEW" ? "active" : ""}`}
        onClick={() => onModeChange("PREVIEW")}
      >
        <i className="fa-regular fa-eye"></i> PREVIEW
      </div>
      <div
        className={`mode-btn ${currentMode === "OUTPUT" ? "active" : ""}`}
        onClick={() => onModeChange("OUTPUT")}
      >
        <i className="fa-solid fa-globe"></i> FINAL OUTPUT
      </div>
    </div>
  );
};
