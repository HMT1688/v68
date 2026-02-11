import registry from "../../../templates/registry.json";

export type TemplateClassId = string; // "C01"..."C12"

export interface TemplateDescriptor {
  id: string;
  class: TemplateClassId;
  targetWidth: number;
  path: string;
}

export interface RuntimeTemplateSlot {
  key: string;
  type: string;
  required: boolean;
}

export interface RuntimeTemplateDefinition {
  id: string;
  class: TemplateClassId;
  targetWidth: number;
  slots: RuntimeTemplateSlot[];
}

/**
 * [Step 6-1] 학습된 모든 템플릿 클래스 목록 반환 (C01~C12)
 */
export function listTemplateClasses(): TemplateClassId[] {
  const classes = (registry as any).classes;
  return classes ? Object.keys(classes) : [];
}

/**
 * [Step 6-1] 특정 클래스의 대표(첫 번째) 템플릿 정보 반환
 */
export function getTemplateClassMeta(classId: TemplateClassId) {
  const classes = (registry as any).classes;
  const list = classes?.[classId] || [];
  if (list.length === 0) return null;

  // 실제 descriptor를 templates 배열에서 찾아 반환
  const templates = (registry as any).templates || [];
  return templates.find((t: any) => t.id === list[0]) || null;
}

/**
 * [V68] 모든 런타임 템플릿 목록 반환
 */
export function listRuntimeTemplates(filter?: { targetWidth?: number }): TemplateDescriptor[] {
  const templates = (registry as any).templates || [];
  if (filter?.targetWidth) {
    return templates.filter((t: any) => t.targetWidth === filter.targetWidth);
  }
  return templates;
}

/**
 * [V68] ID로 런타임 템플릿 정의 로드 (기존 Step8/usePipeline 호환성 유지)
 */
export async function getRuntimeTemplateDefinitionById(id: string): Promise<RuntimeTemplateDefinition | null> {
  const templates = (registry as any).templates || [];
  const descriptor = templates.find((t: any) => t.id === id);
  if (!descriptor) return null;

  try {
    // browser/node both: we use relative path from the app root
    const url = `/${descriptor.path.replace(/\\/g, "/")}`;
    const res = await fetch(url);
    if (!res.ok) return null;
    return await res.json();
  } catch (e) {
    console.error(`[TemplateRegistry] Failed to load definition ${id}:`, e);
    return null;
  }
}
