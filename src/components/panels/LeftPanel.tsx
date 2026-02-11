import React, { useRef } from "react";
import { PipelineStage, GenPreset, ViewMode } from "../../types";
import { useLearningContext } from "../../context/LearningContext";
import { LeftPanelHeader } from "./left/LeftPanelHeader";
import { LeftPanelTabs } from "./left/LeftPanelTabs";
import { LeftPanelSetupTab } from "./left/LeftPanelSetupTab";
import { LeftPanelLearningTab } from "./left/LeftPanelLearningTab";
import { LeftPanelFooter } from "./left/LeftPanelFooter";

interface LeftPanelProps {
  preset: GenPreset;
  setPreset: (preset: GenPreset) => void;
  onAnalyze: (files: File[], productName: string, desc: string) => void;
  onAutoTest?: (files: File[], productName: string) => void;
  isProcessing: boolean;
  stage: PipelineStage;
  walletBalance: number;
  processingStatus: string;
  isConnected: boolean;
  connectionStatus?: { google: "unknown" | "checking" | "ok" | "fail"; fal: "unknown" | "checking" | "ok" | "fail" };
  canvasViewMode: ViewMode;
  setCanvasViewMode: (mode: ViewMode) => void;
  onDownloadPageImageOnly: () => void;
  onDownloadAllImagesOnly: () => void;
  onDownloadPageComposite: () => void;
  onDownloadAllComposite: () => void;
  onDownloadPsd: () => void;
  onOpenLogin?: () => void;
  onStartGenerate?: () => void;
  onTestConnection?: () => void;
  // Persistence
  saveWork: () => void;
  loadWork: (name: string) => void;
  savedProjects: string[];
  activeTab?: "SETUP" | "LEARNING";
  onTabChange?: (tab: "SETUP" | "LEARNING") => void;
  showTabs?: boolean;
}

const LeftPanel: React.FC<LeftPanelProps> = ({
  preset,
  setPreset,
  onAnalyze,
  onAutoTest,
  isProcessing,
  stage,
  walletBalance,
  processingStatus,
  isConnected,
  connectionStatus,
  canvasViewMode,
  setCanvasViewMode,
  onDownloadPageImageOnly,
  onDownloadAllImagesOnly,
  onDownloadPageComposite,
  onDownloadAllComposite,
  onDownloadPsd,
  onOpenLogin,
  onStartGenerate,
  onTestConnection,
  saveWork,
  loadWork,
  savedProjects,
  activeTab: controlledTab,
  onTabChange,
  showTabs = true,
}) => {

  const [productName, setProductName] = React.useState('');
  const [desc, setDesc] = React.useState('');
  const [files, setFiles] = React.useState<File[]>([]);
  const autoInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // TAB STATE
  const [internalTab, setInternalTab] = React.useState<"SETUP" | "LEARNING">("SETUP");
  const activeTab = controlledTab ?? internalTab;
  const setActiveTab = onTabChange ?? setInternalTab;
  const { setActiveStyle } = useLearningContext();

  const handleFilesChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    if (event.target.files) {
      setFiles(Array.from(event.target.files));
    }
  };

  const handleAnalyzeClick = () => {
    if (!productName.trim()) {
      alert('상품명을 입력해주세요.');
      return;
    }
    if (files.length === 0) {
      alert('최소 1개의 이미지를 업로드해주세요.');
      return;
    }
    onAnalyze(files, productName, desc);
    onStartGenerate?.();
  };

  const handleAutoTestFiles = (evt: React.ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(evt.target.files || []);
    if (!selected.length) return;
    setFiles(selected);
    const folderName = (selected[0] as any).webkitRelativePath?.split('/')?.[0] || 'AutoTest';
    const name = productName.trim() || folderName;
    setProductName(name);
    onAutoTest?.(selected, name);
    evt.target.value = '';
  };

  return (
    <div className="flex flex-col h-full text-white">
      <LeftPanelHeader isConnected={isConnected} onTestConnection={onTestConnection} />
      {showTabs && <LeftPanelTabs activeTab={activeTab} onChange={setActiveTab} />}
      <LeftPanelSetupTab
        active={activeTab === "SETUP"}
        canvasViewMode={canvasViewMode}
        setCanvasViewMode={setCanvasViewMode}
        preset={preset}
        setPreset={setPreset}
        productName={productName}
        setProductName={setProductName}
        desc={desc}
        setDesc={setDesc}
        files={files}
        fileInputRef={fileInputRef}
        onFilesChange={handleFilesChange}
        onAnalyzeClick={handleAnalyzeClick}
        isProcessing={isProcessing}
        onDownloadPageImageOnly={onDownloadPageImageOnly}
        onDownloadAllImagesOnly={onDownloadAllImagesOnly}
        onDownloadPageComposite={onDownloadPageComposite}
        onDownloadAllComposite={onDownloadAllComposite}
        onDownloadPsd={onDownloadPsd}
        saveWork={saveWork}
      />
      <LeftPanelLearningTab active={activeTab === "LEARNING"} onStyleLearned={setActiveStyle} />
      <div style={{ borderTop: '1px solid rgba(255,255,255,0.05)', background: 'rgba(255,255,255,0.02)' }}>
        <LeftPanelFooter walletBalance={walletBalance} />
      </div>
    </div>
  );
};

export default LeftPanel;
