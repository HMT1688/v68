import React from "react";
import { LearningPanel } from "../LearningPanel";
import type { LearnedStyle } from "../../../context/LearningContext";

interface LeftPanelLearningTabProps {
  active: boolean;
  onStyleLearned: (style: LearnedStyle | null) => void;
}

export const LeftPanelLearningTab: React.FC<LeftPanelLearningTabProps> = ({ active, onStyleLearned }) => {
  return (
    <div style={{ flex: 1, overflowY: "auto", display: active ? "block" : "none" }}>
      <LearningPanel onStyleLearned={onStyleLearned} />
    </div>
  );
};
