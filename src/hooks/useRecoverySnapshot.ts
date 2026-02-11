import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import type { ProjectState } from "../types";

interface RecoveryPipeline {
  project: ProjectState;
  setProject: Dispatch<SetStateAction<ProjectState>>;
}

export const useRecoverySnapshot = (pipeline: RecoveryPipeline) => {
  const [showRecovery, setShowRecovery] = useState(false);
  const [recoverySnapshot, setRecoverySnapshot] = useState<ProjectState | null>(null);

  useEffect(() => {
    // Offer recovery when there's no plan OR when current plan is not completed yet.
    if (pipeline.project.plan && pipeline.project.currentStage === "COMPLETED") return;
    const raw = localStorage.getItem("last_project_snapshot");
    if (!raw) return;
    try {
      const snapshot = JSON.parse(raw);
      if (snapshot?.plan?.sections?.length) {
        setRecoverySnapshot(snapshot);
        setShowRecovery(true);
      }
    } catch {
      // ignore invalid snapshot
    }
  }, [pipeline.project.plan]);

  const handleRecoverProject = () => {
    if (!recoverySnapshot) return;
    pipeline.setProject(recoverySnapshot);
    localStorage.removeItem("last_project_snapshot");
    setShowRecovery(false);
  };

  const handleDiscardRecovery = () => {
    localStorage.removeItem("last_project_snapshot");
    setShowRecovery(false);
  };

  return {
    showRecovery,
    setShowRecovery,
    recoverySnapshot,
    handleRecoverProject,
    handleDiscardRecovery,
  };
};
