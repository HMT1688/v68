// src/types.ts
export enum PipelineStage {
  IDLE = "IDLE",
  SENSING = "SENSING",
  PLANNING = "PLANNING",
  CREATING = "CREATING",
  COMPLETED = "COMPLETED",
  ERROR = "ERROR",
}

export type GenPreset = "FULL_PAGE" | "HERO_CUT" | "PRODUCT_CUT" | "MODEL_CUT";

export type TextBlockType = "TITLE" | "COPY" | "SUB_HEADLINE" | "PAIN_POINT" | "CTA" | "BULLETS" | "CAPTION"; // Extended types

export interface TextLayout {
  x: number; // 0-100 (%)
  y: number; // 0-100 (%)
  width: number; // 0-100 (%)
  height?: number; // 0-100 (%)
  align: "left" | "center" | "right";
  fontFamily?: string;
  fontSize?: number; // px
  lineHeight?: number; // 0.8~2.5
  letterSpacing?: number; // px
  color?: string; // hex
  weight?: number; // 100~900
}

export interface TextBlock {
  id: string;
  type: TextBlockType;
  text: string;
  layout: TextLayout;
}

// Normalized rectangle (0..100 for layout, 0..1 for bbox/smart crops depending on usage)
export interface NormalizedRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ImageLayer {
  id: string;
  url: string;
  layout: NormalizedRect; // 0-100 (%)
  opacity?: number; // 0..1
  role?: "bg" | "product" | "other"; //
  /** Optional source crop in normalized 0..1 coords (relative to the source image) */
  crop?: { x: number; y: number; width: number; height: number };
}

export interface BoundingBox {
  // Legacy (Gemini)
  ymin?: number; xmin?: number; ymax?: number; xmax?: number;
  // New (Common)
  x?: number; y?: number; w?: number; h?: number;
}

export type VisionTagSource = "SENSING" | "OCR" | "USER" | "RULE" | "INFERRED";

export interface VisionTag {
  tag: string;
  score?: number; // 0..1
  source?: VisionTagSource;
  bbox?: BoundingBox;
  note?: string;
}

export type SmartCropPurpose = "detail" | "texture" | "feature" | "hero" | "spec" | "custom";
export type SmartCropSource = "AUTO" | "USER" | "MODEL" | "SYSTEM";

export interface SmartCrop extends NormalizedRect {
  id?: string;
  purpose?: SmartCropPurpose;
  score?: number; // 0..1
  source?: SmartCropSource;
  note?: string;
}

export interface OverlayTextFacts {
  source?: "SENSING" | "STEP2B_OCR" | "USER" | "RULE";
  confidence?: number; // 0..1
  rawText?: string;
  translatedTextKo?: string;
  detectedText?: string;
  languageHint?: string;
  normalizedFactsKo?: string[];
  numbers?: Array<{ key: string; value: string }>;
  schema?: {
    productNameKo?: string;
    sizeSpecs?: string[];
    materialSpecs?: string[];
    careNotes?: string[];
    notices?: string[];
  };
  hasNonKoreanText?: boolean;
  hasChinese?: boolean;
  hasLargeOverlay?: boolean;
  textBoxes?: Array<{
    text: string;
    bbox: { x: number; y: number; w: number; h: number }; // normalized 0..1
    language?: string;
    confidence?: number; // 0..1
  }>;
}

export interface AssetMetadata {
  id?: string; // New: Unique ID for assets
  fileIndex: number;
  sourceFileIndex?: number; // original input index before collage/slice expansion
  viewType: string;
  viewTypeConfidence?: number; // 0..1
  qualityScore: number;
  cleanCutScore?: number;
  textAreaRatio?: number; // 0..1
  isCutoff?: boolean;
  usabilityScore?: number; // 0..1
  sensing_flash?: Partial<AssetMetadata>;
  sensing_pro?: Partial<AssetMetadata>;
  lighting?: string;
  description?: string;
  recommendedUse?: string[];
  boundingBox?: { x: number; y: number; w: number; h: number } | BoundingBox; // Flexible type for backwards compat
  productCategory?: string;
  productTone?: string;
  dominantColorTone?: string;
  avoidList?: string[];
  overlayTextFacts?: OverlayTextFacts;
  visionTags?: VisionTag[]; // extracted tags with optional confidence
  smartCrops?: SmartCrop[]; // smart crop candidates (normalized)

  // V68 Pipeline Extensions
  issues?: {
    hasChineseText?: boolean;
    hasWatermark?: boolean;
    isBlurred?: boolean;
    isCropped?: boolean;
    processingError?: boolean;
  };
  scaleHint?: string;

  // Hand/Person Detection Tags (for master candidate filtering)
  hasHand?: boolean;
  hasPerson?: boolean;
  isProductDominant?: boolean;
}

export interface SectionContent {
  title?: string;
  subHeading?: string;
  description?: string;
  image?: string;
  features?: string[];
  specs?: string[];
  direction?: "left" | "right" | "center";
}

export interface TemplateSlots {
  required: string[];
  optional?: string[];
}

export interface GenerationParams {
  prompt: string;
  engine: string;
  fallbackModelId?: string;
  negativePrompt?: string;
}

// Unified Layer Role & Kind
export type LayerRole = "bg" | "product_cut" | "effect" | "text" | "shadow" | "support" | "outline" | "badge" | "icon" | "pattern" | "frame" | "mask" | "other";

export type LayerKind = "IMAGE" | "TEXT" | "SHAPE" | "GROUP" | "EFFECT";

export interface LayerSpec {
  id: string;
  role: LayerRole;
  kind: LayerKind;
  visible: boolean;
  locked: boolean;

  // Editor Transforms (New Standard)
  transform?: {
    x: number;
    y: number;
    w?: number;
    h?: number;
    rotation?: number;
    scale?: number;
  };

  // Appearance
  opacity: number;
  blendMode: "normal" | "multiply" | "screen" | "overlay" | "softLight" | "hardLight" | "colorBurn" | "colorDodge" | "darken" | "lighten";
  zIndex: number;

  // Content
  url?: string;
  text?: string;
  maskUrl?: string; // For cutout masking

  // Legacy / Layout Compatibility
  layout?: NormalizedRect;
  sourceAssetIndex?: number;

  // Metadata for Logic/Renderer
  meta: Record<string, any>;
}

export type LayerStack = LayerSpec[];

export interface ProductAnalysisReport {
  productName: string;
  category: string;
  features: string[];
  designStrategy: string;
  targetAudience: string;
  recommendedPageCount: number;
  productDescription?: string;
  masterCuts?: MasterCut[]; // [NEW] Dual-Master Storage
  masterGate?: MasterGateReport;
}

/**
 * SENSING 단계에서 생성되는 통합 프로필
 * 멀티 에셋 교차 분석(Cross-Referencing) 결과
 */
export interface UnifiedProfile {
  // 최적 에셋 인덱스
  bestShapeAssetIndex: number;    // 형태(Shape)가 가장 명확한 에셋
  bestTextureAssetIndex: number;  // 질감(Texture)이 가장 상세한 에셋
  bestSpecsAssetIndex: number;    // 스펙(Specs)이 가장 풍부한 에셋

  // 통합된 정보
  consolidatedDescription: string;  // 모든 에셋에서 종합한 제품 설명
  consolidatedSpecs: string[];      // 통합된 스펙 목록
  textureHint: string;              // 질감 힌트 (Painter용)
  lightingHint: string;             // 조명 힌트 (Painter용)
  primeAssetIndices?: number[];     // [NEW] Top 2 Master Assets (Front/Back)
  masterCuts?: MasterCut[];         // [NEW] Dual-Master Storage (BiRefNet/SAM2 Results)

  // Gap 분석
  qualityGaps: string[];            // 부족한 정보 목록
  hasMissingDetailShot: boolean;    // 디테일 샷 누락 여부
  hasMissingLifestyleShot: boolean; // 라이프스타일 샷 누락 여부
}

export interface MasterCut {
  id: string;
  url: string;        // The transparent cutout URL (PNG)
  previewUrl: string; // The white-bg preview URL (JPG) - for Sensing/Modal
  originalIndex: number;
  viewType: string;   // 'front' | 'back' | 'detail' | ...
  score: number;
}

export type MasterViewType = "front" | "side" | "back" | "detail" | "three_quarter";

export interface MasterView {
  id: string;
  viewType: MasterViewType;
  url: string; // transparent cutout url
  previewUrl: string; // white preview url
  source: "factory" | "step2_5_gen" | "fallback";
  score?: number;
}

export interface MasterGateReport {
  requiredViews: number;
  hasFourViews: boolean;
  kpiPass95: boolean;
  kpiPassUsable?: boolean;
  gateMode?: "strict95" | "usable";
  checks?: {
    identityPass: boolean;
    diversityPass: boolean;
    qualityPass: boolean;
    identityReasons: string[];
    diversityReasons: string[];
    qualityReasons: string[];
    diversityRelaxed?: boolean;
    hardBlockReasons?: string[];
  };
  planarProfile?: {
    isPlanar: boolean;
    depthVariance: number;
    structuralSimilarity: number;
    bboxAspectVariance: number;
    depthVariancePass: boolean;
    structuralSimilarityPass: boolean;
    bboxAspectPass: boolean;
    sampleCount: number;
  };
  softWarnings?: string[];
  pass: boolean;
  reasons: string[];
}

export interface VisualDNA {
  tone: string;
  colorPalette: string[];
  keywords: string[];
  artDirection: string;
}

export interface RawManifestEntry {
  name: string;
  type: string;
  size: number;
  lastModified: number;
  hash?: string;
  width?: number;
  height?: number;
}

export interface RawManifest {
  runId: string;
  createdAt: string;
  files: RawManifestEntry[];
}

export interface CleanedAssetMeta {
  url: string;
  bbox?: BoundingBox;
  anchor?: string;
  safeMargin?: number;
  canonicalScale?: number;
  detailCrops?: SmartCrop[];
  smartCrops?: SmartCrop[];
  maskUrl?: string | null;
  sourceHash?: string;
}

export interface MasterBundle {
  sourceIndex: number;
  packshotWhite: string;
  alpha: string;
  embed: MasterEmbedding | string; // string is legacy fallback
  similarityToPrimary: number;
  embeddingSimilarityToPrimary?: number;
  qualityScore: number;
  validated: boolean;
}

export interface MasterEmbedding {
  version: string;
  method: "local_cv";
  dims: number;
  vector: number[];
}

export interface MasterQualityReport {
  version: string;
  computedAt: string;
  similarity: number;      // 0~100
  ocrClean: number;        // 0~100
  alphaCoverage: number;   // 0~100
  edgeQuality: number;     // 0~100
  masterScore: number;     // 0~100
  pass95: boolean;
  passUsable?: boolean;
  usableFailReasons?: string[];
  hardFailReasons: string[];
  diagnostics?: Record<string, any>;
}

export interface PipelineStepTelemetry {
  step: string;
  startedAt: string;
  endedAt: string;
  durationMs: number;
  status: "success" | "error" | "skipped";
  retries: number;
  error?: string;
}

export interface PipelineTelemetryReport {
  startedAt: string;
  endedAt: string;
  totalMs: number;
  failureReasons: Record<string, number>;
  steps: PipelineStepTelemetry[];
}

export interface SectionProgressState {
  sectionId: string;
  label: string;
  status: "pending" | "running" | "success" | "fallback" | "error";
  percent: number;
  previewUrl?: string;
}

export interface Section {
  id: string;
  type: string;
  title: string;
  copy: string;
  textBlocks: TextBlock[];
  textSafeArea?: { top: number; left: number; right: number; bottom: number }; // % inset from stage edges
  contentPadding?: number; // % inner padding inside safe area
  maxTitleLines?: number;
  autoFontScale?: boolean;
  overflowGuard?: boolean;
  minFontSize?: number; // px
  leftPanelWidth?: number; // % (split layouts)
  rightPanelWidth?: number; // % (split layouts)
  styleLevel?: 0 | 1 | 2 | 3;
  renderMode?: "text_dominant" | "clean_layout" | "contextual_compose" | "studio_reconstruct" | "IMAGE" | "TEXT_ONLY";
  identityLock?: "absolute" | "strong" | "strict";
  allowBackgroundGen?: boolean;
  allowLightingAdjust?: boolean;
  allowContextInsert?: boolean;
  allowSurfaceEnhance?: boolean;
  identityConstraints?: {
    silhouetteSimilarityMin?: number;
    alphaCoverageDeltaMax?: number;
    bboxRatioDeltaMax?: number;
    patternConsistencyMin?: number;
    colorDeviationMax?: number;
  };
  imageLayers?: ImageLayer[];
  imageStyle?: { boxShadow?: string; border?: string };
  layerStack?: LayerStack;

  // Pipeline Extended Fields
  content?: SectionContent;
  layout?: string;
  generationParams?: GenerationParams;
  engine?: string;
  templateId?: string;
  templateSlots?: TemplateSlots;
  anchor?: string;
  scale?: number;
  crop?: NormalizedRect;
  proofType?: "PROOF" | "TRUST";
  variants?: any[];
  evidenceTags?: string[]; // [V68] Claim evidence tags
  assetOrder?: string[];   // [V68] Strict asset source type per slot (e.g. ["anchor_crop", "generated"])

  // Legacy Fields (kept for compatibility)
  visualPrompt?: string;
  aspectRatio: "1:1" | "4:3" | "16:9" | "4:3 portrait" | "16:9 portrait" | "3:1" | "4:1" | "auto" | "3:2" | "2:3" | "3:4" | "9:16";
  bgStyle?: "WHITE" | "GRADIENT";
  qaScore?: number;
  qaNotes?: string;
  sourceFileIndex?: number;
  imageUrl?: string;
  cutoutUrl?: string;
  isGenerating: boolean;
  contextGroup?: string;
  transitionToNext?: string;
  imageLayout?: string;
  textPosition?: string;
  sourceAssetIndices?: number[];
  frameEffect?: string;
  accentElement?: string;

  // [V68 Step 34] Template & Plan Extensions
  templateClass?: string; // "C01"..."C12"
  slotPlan?: "SINGLE" | "SPLIT_2" | "SPLIT_3" | "COMPARE_2" | "DETAIL_GRID";
  cropSpecs?: Array<{
    name: string;
    from: "master";
    mode: "bbox" | "center" | "detail";
    zoom?: number;
  }>;
}

export interface Plan {
  id?: string;
  productName?: string; // Added for pipeline compatibility
  visualDna?: VisualDNA;
  sections: Section[];
  metadata?: any;
}

// Unified Project Type
export interface Project {
  productName: string;
  productDescription?: string;
  currentStage: PipelineStage;
  plan?: Plan;
  assetInventory: AssetMetadata[];
  primaryCutoutUrl?: string;
  primaryCutoutIndex?: number;
  cleanedAssets?: Record<number, string>;
  cleanedAssetMeta?: Record<number, CleanedAssetMeta>;
  pipelineFlags?: PipelineFlags;
  runId?: string;
  rawManifest?: RawManifest;
  masterBundle?: MasterBundle;
  // Transient/Pipeline Fields
  uploadedFiles?: File[]; // Transient: Lost on reload
  unifiedProfile?: UnifiedProfile;
  sensedInfo?: any;
  generatedImages?: string[];
  focusedSectionId?: string | null;
  modelRefImage?: string | null;
}

export interface PipelineFlags {
  cleanCutFallback?: boolean;
  autoGateFallback?: boolean;
  assetShortage?: boolean;
  textContaminationIndices?: number[];
  forceUserGate?: boolean;
  rerankedAfterCleanCut?: boolean;
  approvalFlag?: boolean;
  productSimPoolIndices?: number[];
  primaryAnchorIndex?: number;
  masterCuts?: MasterCut[];
  masterViews?: MasterView[];
  masterGate?: MasterGateReport;
  masterQualityReport?: MasterQualityReport;
  telemetry?: PipelineTelemetryReport;
}

export type ProjectState = Project; // Alias for backward compatibility


export interface LogEntry {
  id: string;
  ts: string;
  stage: string;
  source: "VISION" | "GEMINI" | "IMAGEN" | "SYSTEM" | "FAL" | "PAINTER" | "PIPE" | "CANVAS" | "BRAIN" | "FACTORY";
  status: "SUCCESS" | "ERROR" | "INFO" | "WARNING";
  message: string;
}

export type ViewMode = "SCROLL" | "PAGE" | "DESKTOP" | "MOBILE";

// App-level workflow view
export type AppViewMode = "EDIT" | "PREVIEW" | "OUTPUT";

export type DrawerTab = "setup" | "library" | "samples" | "timeline" | "log";
