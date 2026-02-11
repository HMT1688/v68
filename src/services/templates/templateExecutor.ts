import type {
  AssetMetadata,
  LayerKind,
  LayerRole,
  LayerSpec,
  LayerStack,
  Section,
} from "../../types";
import type { RuntimeTemplateDefinition, RuntimeTemplateSlot, TemplateDescriptor } from "./templateRegistry";

export interface TemplateExecutionInput {
  section: Section;
  assets: AssetMetadata[];
  template?: TemplateDescriptor | null;
  templateDefinition?: RuntimeTemplateDefinition | null;
}

export interface TemplateExecutionResult {
  layerStack: LayerStack;
  warnings: string[];
}

const SLOT_ROLE_ALIASES: Record<string, LayerRole> = {
  bg: "bg",
  background: "bg",
  product: "product_cut",
  product_cut: "product_cut",
  productcut: "product_cut",
  support: "support",
  text: "text",
  shadow: "shadow",
  outline: "outline",
  badge: "badge",
  icon: "icon",
  pattern: "pattern",
  frame: "frame",
  mask: "mask",
};

const resolveLayerRole = (slotType: string): LayerRole => {
  const normalized = slotType.toLowerCase().replace(/\s+/g, "_");
  return SLOT_ROLE_ALIASES[normalized] ?? "other";
};

const resolveLayerKind = (role: LayerRole): LayerKind => (role === "text" ? "TEXT" : "IMAGE");

const resolveSourceAssetIndex = (section: Section) =>
  section.sourceAssetIndices?.[0] ?? section.sourceFileIndex;

const buildLayerSpec = (
  section: Section,
  slotKey: string,
  role: LayerRole,
  index: number,
  sourceAssetIndex?: number
): LayerSpec => ({
  id: `${section.id}-${slotKey}`,
  role,
  kind: resolveLayerKind(role),
  zIndex: index,
  sourceAssetIndex,
  meta: { slotKey },
  visible: true,
  locked: false,
  opacity: 1,
  blendMode: "normal",
});

const normalizeRuntimeSlots = (slots: RuntimeTemplateSlot[]): RuntimeTemplateSlot[] => {
  if (!slots.length) return [];
  const requiredSlots = slots.filter((slot) => slot.required);
  return requiredSlots.length ? requiredSlots : slots;
};

export const buildLayerStackFromRuntimeDefinition = (
  section: Section,
  definition?: RuntimeTemplateDefinition | null
): LayerStack => {
  if (!definition?.slots?.length) return [];
  const slots = normalizeRuntimeSlots(definition.slots);
  const sourceAssetIndex = resolveSourceAssetIndex(section);
  return slots.map((slot, index) =>
    buildLayerSpec(section, slot.key || slot.type, resolveLayerRole(slot.type || slot.key), index, sourceAssetIndex)
  );
};

export const buildLayerStackFromTemplateSlots = (section: Section): LayerStack => {
  const requiredSlots = section.templateSlots?.required ?? [];
  const sourceAssetIndex = resolveSourceAssetIndex(section);
  return requiredSlots.map((slotKey, index) =>
    buildLayerSpec(section, slotKey, resolveLayerRole(slotKey), index, sourceAssetIndex)
  );
};

export const executeTemplate = (input: TemplateExecutionInput): TemplateExecutionResult => {
  const warnings: string[] = [];
  const { section, assets, templateDefinition } = input;

  const layerStack = templateDefinition?.slots?.length
    ? buildLayerStackFromRuntimeDefinition(section, templateDefinition)
    : buildLayerStackFromTemplateSlots(section);

  if (!layerStack.length) {
    warnings.push("template_executor:no_slots");
  }

  const sourceIndex = resolveSourceAssetIndex(section);
  if (sourceIndex !== undefined && sourceIndex !== null) {
    if (sourceIndex < 0 || sourceIndex >= assets.length) {
      warnings.push(`template_executor:invalid_source_asset:${sourceIndex}`);
    }
  }

  return { layerStack, warnings };
};

export const applyLayerStackToSection = (section: Section, layerStack: LayerStack): Section => ({
  ...section,
  layerStack,
});
