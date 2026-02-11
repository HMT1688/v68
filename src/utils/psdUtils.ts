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

    // 2. Iterate Sections and Create Layer Groups
    // PSD Layer Order: Top is top. Visualstack: Top covers Bottom.
    // If we want Section 1 at top, it should be top of list?
    // In Canvas: (0,0) is top-left.
    // ag-psd children: 0 is bottom, last is top? Or 0 is top?
    // Usually standard array order matches visual top-to-bottom if we handle offsets correctly?
    // Actually ag-psd order: array[0] is at the bottom of the layer stack (background).
    // array[length-1] is at the top.
    // BUT we are positioning them by Y coordinates.
    // Let's create groups.

    // Background Layer (Deepest)
    children.push({
        name: "Background",
        canvas: createColorCanvas(width, totalHeight, "#ffffff")
    });

    for (const layout of sectionLayouts) {
        const { section, yOffset, height } = layout;
        const groupChildren: Layer[] = [];

        // Section background to match EDIT tone
        const sectionBg = SECTION_TONE_MAP[section.type]?.bg || "#ffffff";
        groupChildren.push({
            name: "Section Background",
            left: 0,
            top: yOffset,
            canvas: createColorCanvas(width, height, sectionBg)
        });

        const layers = section.imageLayers && section.imageLayers.length > 0
            ? section.imageLayers
            : (section.imageUrl ? [{ id: "base-layer", url: section.imageUrl, layout: { x: 0, y: 0, width: 100, height: 100 } }] : []);

        if (layers.length > 0) {
            for (const layer of layers) {
                try {
                    const img = await loadImageElement(layer.url);
                    const cvs = document.createElement("canvas");
                    cvs.width = width;
                    cvs.height = height;
                    const ctx = cvs.getContext("2d");
                    if (ctx) {
                        const lx = (layer.layout.x / 100) * width;
                        const ly = (layer.layout.y / 100) * height;
                        const lw = (layer.layout.width / 100) * width;
                        const lh = (layer.layout.height / 100) * height;
                        ctx.drawImage(img, lx, ly, lw, lh);
                        groupChildren.push({
                            name: "Image Layer",
                            left: 0,
                            top: yOffset,
                            canvas: cvs
                        });
                    }
                } catch (e) {
                    console.warn("Failed to load layer for PSD", e);
                }
            }
        } else {
            groupChildren.push({
                name: "Background Color",
                left: 0,
                top: yOffset,
                canvas: createColorCanvas(width, height, "#f3f4f6")
            });
        }

        // 2.2 Text Layers
        if (section.textBlocks) {
            for (const block of section.textBlocks) {
                groupChildren.push(createTextLayer(block, section.id, width, height, yOffset));
            }
        }

        // Add Group
        children.push({
            name: `${section.type} - ${section.id}`,
            opened: true,
            children: groupChildren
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
