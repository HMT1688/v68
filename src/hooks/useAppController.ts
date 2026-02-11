import { useEffect, useMemo, useState, type Dispatch, type SetStateAction } from "react";
import { usePipeline } from "./usePipeline";
import { useAuthGate } from "./useAuthGate";
import { useRecoverySnapshot } from "./useRecoverySnapshot";
import { useHashRoute } from "./useHashRoute";
import { useDownloadActions } from "./useDownloadActions";
import type { ProjectState, Section, ViewMode, AppViewMode, DrawerTab } from "../types";

export type UiMode = "PREVIEW" | "EDIT" | "OUTPUT";
export type AppStep = "INPUT" | "GENERATE" | "EDIT" | "EXPORT";

export interface AppController {
  pipeline: ReturnType<typeof usePipeline>;
  selectedSectionId: string | null;
  setSelectedSectionId: Dispatch<SetStateAction<string | null>>;
  viewMode: AppViewMode;
  setViewMode: Dispatch<SetStateAction<AppViewMode>>;
  canvasViewMode: ViewMode;
  setCanvasViewMode: Dispatch<SetStateAction<ViewMode>>;
  currentPageIndex: number;
  setCurrentPageIndex: Dispatch<SetStateAction<number>>;
  uiMode: UiMode;
  setUiMode: Dispatch<SetStateAction<UiMode>>;
  route: string;
  isWideEditor: boolean;
  widePanelsOpen: boolean;
  setWidePanelsOpen: Dispatch<SetStateAction<boolean>>;
  isDrawerOpen: boolean;
  setIsDrawerOpen: Dispatch<SetStateAction<boolean>>;
  activeDrawerTab: DrawerTab;
  setActiveDrawerTab: Dispatch<SetStateAction<DrawerTab>>;
  showLogin: boolean;
  setShowLogin: Dispatch<SetStateAction<boolean>>;
  isRightPanelOpen: boolean;
  setIsRightPanelOpen: Dispatch<SetStateAction<boolean>>;
  showRecovery: boolean;
  recoverySnapshot: ProjectState | null;
  currentStep: AppStep;
  setStep: Dispatch<SetStateAction<AppStep>>;
  selectedSection: Section | null;
  handleLogin: (credential: string) => Promise<boolean>;
  handleTestConnection: () => Promise<void>;
  handleOpenLogin: () => void;
  handleOpenWideEditor: () => void;
  handleExitWideEditor: () => void;
  handleRecoverProject: () => void;
  handleDiscardRecovery: () => void;
  handleDownloadPageImageOnly: () => Promise<void>;
  handleDownloadAllImagesOnly: () => Promise<void>;
  handleDownloadPageComposite: () => Promise<void>;
  handleDownloadAllComposite: () => Promise<void>;
  handleDownloadPsd: () => Promise<void>;
}

export const useAppController = (): AppController => {
  const pipeline = usePipeline();

  // UI Specific State
  const [selectedSectionId, setSelectedSectionId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<AppViewMode>("EDIT");
  const [canvasViewMode, setCanvasViewMode] = useState<ViewMode>("SCROLL");
  const [currentPageIndex, setCurrentPageIndex] = useState<number>(0);
  const [uiMode, setUiMode] = useState<UiMode>("EDIT");
  const { route, isWideEditor } = useHashRoute(!!pipeline.project.plan);
  const [widePanelsOpen, setWidePanelsOpen] = useState(true);
  const [currentStep, setStep] = useState<AppStep>("INPUT");
  const [isDrawerOpen, setIsDrawerOpen] = useState(true);
  const [activeDrawerTab, setActiveDrawerTab] = useState<DrawerTab>("setup");
  const [isRightPanelOpen, setIsRightPanelOpen] = useState(true);

  const {
    showLogin,
    setShowLogin,
    handleLogin,
    handleTestConnection,
    handleOpenLogin,
  } = useAuthGate(pipeline);

  const {
    showRecovery,
    recoverySnapshot,
    handleRecoverProject,
    handleDiscardRecovery,
  } = useRecoverySnapshot({ project: pipeline.project, setProject: pipeline.setProject });

  // Sync selected section when plan changes
  useEffect(() => {
    // Plan can exist before the pipeline is truly finished (intermediate snapshots).
    // Only auto-switch into EDIT once the pipeline is COMPLETED.
    if (pipeline.project.plan && !selectedSectionId) {
      setSelectedSectionId(pipeline.project.plan.sections[0]?.id || null);
    }
    if (pipeline.project.currentStage === "COMPLETED" && pipeline.project.plan) {
      setStep("EDIT");
      setUiMode("EDIT");
      setActiveDrawerTab("library");
      window.location.hash = "/editor";
    }
  }, [pipeline.project.plan, pipeline.project.currentStage, selectedSectionId, setActiveDrawerTab]);

  const handleOpenWideEditor = () => {
    if (!pipeline.project.plan) return;
    setUiMode("EDIT");
    setStep("EDIT");
    setWidePanelsOpen(true);
    window.location.hash = "/editor";
  };

  const handleExitWideEditor = () => {
    window.location.hash = "/";
  };

  const {
    handleDownloadPageImageOnly,
    handleDownloadAllImagesOnly,
    handleDownloadPageComposite,
    handleDownloadAllComposite,
    handleDownloadPsd,
  } = useDownloadActions({ project: pipeline.project, selectedSectionId });

  const selectedSection = useMemo(
    () => pipeline.project.plan?.sections.find(s => s.id === selectedSectionId) || null,
    [pipeline.project.plan, selectedSectionId]
  );

  return {
    pipeline,
    selectedSectionId,
    setSelectedSectionId,
    viewMode,
    setViewMode,
    canvasViewMode,
    setCanvasViewMode,
    uiMode,
    setUiMode,
    route,
    isWideEditor,
    widePanelsOpen,
    setWidePanelsOpen,
    isDrawerOpen,
    setIsDrawerOpen,
    activeDrawerTab,
    setActiveDrawerTab,
    showLogin,
    setShowLogin,
    isRightPanelOpen,
    setIsRightPanelOpen,
    showRecovery,
    recoverySnapshot,
    currentStep,
    setStep,
    currentPageIndex,
    setCurrentPageIndex,
    selectedSection,
    handleLogin,
    handleTestConnection,
    handleOpenLogin,
    handleOpenWideEditor,
    handleExitWideEditor,
    handleRecoverProject,
    handleDiscardRecovery,
    handleDownloadPageImageOnly,
    handleDownloadAllImagesOnly,
    handleDownloadPageComposite,
    handleDownloadAllComposite,
    handleDownloadPsd,
  };
};
