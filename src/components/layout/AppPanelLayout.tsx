import React from "react";
import { FashionTheme } from "../../styles/FashionTheme";
import { StatusIsland } from "./StatusIsland";

interface AppPanelLayoutProps {
  left: React.ReactNode;
  center: React.ReactNode;
  right: React.ReactNode;
  status: string;
  isProcessing: boolean;
}

export const AppPanelLayout: React.FC<AppPanelLayoutProps> = ({
  left,
  center,
  right,
  status,
  isProcessing,
}) => {
  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "320px 1fr 320px",
        height: "100vh",
        width: "100vw",
        overflow: "hidden",
      }}
    >
      <FashionTheme />
      <StatusIsland status={status} isProcessing={isProcessing} />

      {/* 1. Left Panel Container */}
      <div className="panel-container">{left}</div>

      {/* 2. Center Stage */}
      <div
        style={{
          position: "relative",
          background: "#000",
          overflow: "hidden",
          display: "flex",
          flexDirection: "column",
        }}
      >
        {center}
      </div>

      {/* 3. Right Panel Container */}
      <div className="panel-right-container">{right}</div>
    </div>
  );
};
