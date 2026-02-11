export const API_BASE_URL = "/api";
// Backend endpoint placeholder

export const DEFAULT_MODELS = {
  SENSING: "gemini-3-flash-preview",
  PLANNING: "gemini-3-pro-preview",
  GENERATION: "gemini-3-pro-image-preview",
  EDITING: "gemini-3-pro-image-preview",
} as const;



export const CANVAS_WIDTH = 800; // Fixed width as per V68 Spec

export const UI_CONFIG = {
  MINIMAL_MODE: false,
  MAX_SECTIONS: 10, // Increased to support 8-block logic
  ENABLE_IMAGE_GENERATION: true,
};

export const FAL_MODELS = {
  REMOVE_BG_BRIA: "fal-ai/bria/background/remove",
  REMOVE_BG_REMBG: "fal-ai/imageutils/rembg",
  SAM3: "fal-ai/sam-3/image",
  INPAINT: "fal-ai/inpaint",
  UPSCALE: "fal-ai/clarity-upscaler"
} as const;

export const TASK_TYPES = {
  CUTOUT: "CUTOUT",
  INPAINT: "INPAINT",
  HERO_GEN: "HERO_GEN",
  EDIT_VARIANT: "EDIT_VARIANT",
  UPSCALE: "UPSCALE"
} as const;

export const MODEL_ROUTING_POLICY = {
  base: {
    CUTOUT: FAL_MODELS.REMOVE_BG_REMBG,
    INPAINT: FAL_MODELS.INPAINT,
    HERO_GEN: "fal-ai/flux-pro/v1.1-ultra",
    EDIT_VARIANT: "fal-ai/flux-general",
    UPSCALE: FAL_MODELS.UPSCALE
  },
  premium: {
    CUTOUT: FAL_MODELS.REMOVE_BG_REMBG,
    INPAINT: FAL_MODELS.INPAINT,
    HERO_GEN: "fal-ai/flux-pro/v1.1-ultra",
    EDIT_VARIANT: "fal-ai/flux-pro/v1.1-ultra",
    UPSCALE: FAL_MODELS.UPSCALE
  },
  premiumLimits: {
    HERO_GEN: 3,
    EDIT_VARIANT: 4,
    UPSCALE: 6
  },
  timeoutMs: 20000,
  retryLimit: 2
} as const;

// Mock Data for initial testing since backend might not be running
export const MOCK_PLAN_RESPONSE = {
  visualDna: {
    tone: "Professional, Minimalist, Trustworthy",
    colorPalette: ["#FFFFFF", "#F5F5F7", "#1D1D1F", "#0071E3"],
    keywords: ["Efficiency", "Sleek", "Innovation"],
    artDirection: "Studio lighting, high contrast, centered composition"
  },
  sections: [
    {
      id: "sec-1",
      type: "HERO",
      title: "The Future of Productivity",
      copy: "Experience the next generation of workflow efficiency with our latest model.",
      visualPrompt: "Product hero shot, studio lighting, white background, 4k",
      role: "hero",
      isGenerating: false,
      titleLayout: { x: 5, y: 5, width: 90, align: 'left' },
      copyLayout: { x: 5, y: 80, width: 90, align: 'left' }
    },
    {
      id: "sec-2",
      type: "PROBLEM",
      title: "Stop Wasting Time",
      copy: "Traditional methods are slow and prone to error. Break free from the cycle.",
      visualPrompt: "Dramatic shadow shot of chaotic desk vs organized workspace",
      role: "problem",
      isGenerating: false,
      titleLayout: { x: 5, y: 10, width: 90, align: 'left' },
      copyLayout: { x: 5, y: 75, width: 90, align: 'left' }
    },
    {
      id: "sec-3",
      type: "POINTS",
      title: "Engineered for Speed",
      copy: "1. High Performance\n2. Durable Alloy\n3. Ergonomic Design",
      visualPrompt: "Macro shot of product texture and build quality",
      role: "feature",
      isGenerating: false,
      titleLayout: { x: 5, y: 5, width: 90, align: 'left' },
      copyLayout: { x: 5, y: 60, width: 40, align: 'left' }
    },
    {
      id: "sec-4",
      type: "INFO_NOTICE",
      title: "Product Information",
      copy: "Model: V68-PRO | Material: Aluminum | Origin: Korea",
      visualPrompt: "Clean paper texture background for text overlay",
      role: "specs",
      isGenerating: false,
      titleLayout: { x: 5, y: 5, width: 90, align: 'center' },
      copyLayout: { x: 10, y: 40, width: 80, align: 'center' }
    }
  ]
};

/** 섹션 타입별 톤 맵 - 레퍼런스 기반 흰색↔라이트블루 교차 */
export const SECTION_TONE_MAP: Record<string, { bg: string; nextBg: string }> = {
  HERO: { bg: "#ffffff", nextBg: "#f0f9ff" },   // 흰색 → 라이트블루
  FEATURE: { bg: "#f0f9ff", nextBg: "#ffffff" },
  PROBLEM: { bg: "#ffffff", nextBg: "#f0f9ff" },
  SOLUTION: { bg: "#f0f9ff", nextBg: "#ffffff" },
  DETAIL: { bg: "#ffffff", nextBg: "#f0f9ff" },
  CTA: { bg: "#f0f9ff", nextBg: "#ffffff" },
  INFO: { bg: "#ffffff", nextBg: "#ffffff" }, // 마지막은 흰색
};
