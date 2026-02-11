import { useEffect, useState } from "react";
import type { Section } from "../../../types";

type RightPanelTab = "INSPECTOR" | "COMMANDER";
type RegenRole = "PRODUCT" | "SCENE";

export const useRightPanelState = (section: Section | null) => {
  const [activeTab, setActiveTab] = useState<RightPanelTab>("INSPECTOR");
  const [regenPrompt, setRegenPrompt] = useState("");
  const [regenRole, setRegenRole] = useState<RegenRole>("SCENE");
  const [layerFileIndex, setLayerFileIndex] = useState<number | "">("");

  useEffect(() => {
    if (section) {
      setRegenPrompt(section.visualPrompt || "");
    }
  }, [section?.id]);

  return {
    activeTab,
    setActiveTab,
    regenPrompt,
    setRegenPrompt,
    regenRole,
    setRegenRole,
    layerFileIndex,
    setLayerFileIndex,
  };
};
