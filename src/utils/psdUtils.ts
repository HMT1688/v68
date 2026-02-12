import { Psd, Layer, writePsd } from "ag-psd";
import { Project, Section, TextBlock } from "../types";
import { aspectToSize } from "./imageUtils";
import { SECTION_TONE_MAP } from "../constants";

/**
 * Loads an image from URL and returns HTMLImageElement
 */
const loadImageElement = (src: string): Promise<HTMLImageElement> => {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error(`Failed to load image: ${src}`));
        img.src = src;
    });
};

/**
 * Converts a Project plan into a PSD file structure
 */
export const generatePsdFromProject = async (project: Project): Promise<Blob> => {
    if (!project.plan || !project.plan.sections.length) {
        throw new Error("No sections to export");
    }

    const sections = project.plan.sections;
    const width = 1024; // Base width
    let totalHeight = 0;

    // 1. Calculate Total Height and Per-Section Offsets
    const sectionLayouts = sections.map(s => {
        // Default to Square if unknown
        const { h } = aspectToSize(s.aspectRatio || "1:1");
        const yOffset = totalHeight;
        totalHeight += h;
        return { section: s, yOffset, height: h };
    });

    const children: Layer[] = [];

    // Background Layer (Deepest)
    children.push({
        name: "Background",
        canvas: createColorCanvas(width, totalHeight, "#ffffff")
    });

    for (let i = 0; i < sectionLayouts.length; i++) {
        const layout = sectionLayouts[i];
        const { section, yOffset, height } = layout;

        const roleFolders: Record<string, Layer[]> = {
            Background: [],
            Product: [],
            Shadow: [],
            Effects: [],
            Text: [],
        };

        const sectionBg = SECTION_TONE_MAP[section.type]?.bg || "#ffffff";
        roleFolders.Background.push({
            name: "Section Background",
            left: 0,
            top: yOffset,
            canvas: createColorCanvas(width, height, sectionBg),
        });

        const layers = section.imageLayers && section.imageLayers.length > 0
            ? section.imageLayers
            : (section.imageUrl ? [{ id: "base-layer", url: section.imageUrl, layout: { x: 0, y: 0, width: 100, height: 100 }, role: "bg" as any }] : []);

        for (const layer of layers) {
            try {
                const img = await loadImageElement(layer.url);
                const cvs = document.createElement("canvas");
                cvs.width = width;
                cvs.height = height;
                const ctx = cvs.getContext("2d");
                if (!ctx) continue;

                const lx = (layer.layout.x / 100) * width;
                const ly = (layer.layout.y / 100) * height;
                const lw = (layer.layout.width / 100) * width;
                const lh = (layer.layout.height / 100) * height;
                ctx.drawImage(img, lx, ly, lw, lh);

                const role = String(layer.role || "other").toLowerCase();
                const folderName =
                    role === "bg" ? "Background"
                        : role === "product" ? "Product"
                            : role === "shadow" ? "Shadow"
                                : "Effects";

                roleFolders[folderName].push({
                    name: `${folderName} · ${layer.id}`,
                    left: 0,
                    top: yOffset,
                    canvas: cvs,
                    opacity: typeof (layer as any).opacity === "number" ? Math.round((layer as any).opacity * 255) : undefined,
                } as any);
            } catch (e) {
                console.warn("Failed to load layer for PSD", e);
            }
        }

        if (section.textBlocks) {
            for (const block of section.textBlocks) {
                roleFolders.Text.push(createTextLayer(block, section.id, width, height, yOffset));
            }
        }

        const orderedFolders = ["Background", "Product", "Shadow", "Effects", "Text"]
            .map((name) => ({
                name,
                opened: true,
                children: roleFolders[name] || [],
            }))
            .filter((folder) => folder.children.length > 0);

        children.push({
            name: `Section ${String(i + 1).padStart(2, "0")} · ${section.type} · ${section.id}`,
            opened: true,
            children: orderedFolders,
        });
    }

    // 3. Construct PSD Object
    const psd: Psd = {
        width,
        height: totalHeight,
        children
    };

    // 4. Write to Blob
    const buffer = writePsd(psd);
    return new Blob([buffer], { type: "application/octet-stream" });
};

/**
 * Helper: Create simple colored canvas
 */
function createColorCanvas(w: number, h: number, color: string): HTMLCanvasElement {
    const cvs = document.createElement("canvas");
    cvs.width = w;
    cvs.height = h;
    const ctx = cvs.getContext("2d");
    if (ctx) {
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, w, h);
    }
    return cvs;
}

/**
 * Helper: Convert TextBlock to PSD Text Layer
 */
function createTextLayer(block: TextBlock, sectionId: string, sectionW: number, sectionH: number, yOffset: number): Layer {
    // block.layout coordinates are percentages (x, y, width, fontSize?)
    // Need to convert to pixels
    const x = (block.layout?.x || 0) / 100 * sectionW;
    const yRel = (block.layout?.y || 0) / 100 * sectionH;
    const y = yOffset + yRel;

    // Font conversion (simplified)
    const fontSize = block.layout?.fontSize || 24;
    const color = block.layout?.color || "#000000";

    // RGB conversion for ag-psd (r, g, b, 0-255)
    // Assuming hex string input
    const [r, g, b] = hexToRgb(color);

    return {
        name: block.type,
        text: {
            text: block.text,
            transform: [1, 0, 0, 1, x, y], // Matrix [xx, xy, yx, yy, tx, ty]
            style: {
                fontSize: fontSize,
                fillColor: { r, g, b },
                font: { name: 'ArialMT' } // Standard font safety
            },
            paragraphStyle: {
                justification: block.layout?.align === 'center' ? 'center' : block.layout?.align === 'right' ? 'right' : 'left'
            }
        },
        left: x,
        top: y
    };
}

function hexToRgb(hex: string): [number, number, number] {
    const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
    return result ? [
        parseInt(result[1], 16),
        parseInt(result[2], 16),
        parseInt(result[3], 16)
    ] : [0, 0, 0];
}
