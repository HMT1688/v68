import { Section, TextBlock } from "../types";
import { SECTION_TONE_MAP } from "../constants";

// Helper to load image
export const loadImage = (src: string): Promise<HTMLImageElement> => {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => resolve(img);
        img.onerror = (e) => reject(e);
        img.src = src;
    });
};

// ... (renderSectionToCanvas 생략) ...

// Stitch multiple canvases ...


// NEW: Create a collage image from multiple sources
export const addPaddingToImage = async (dataUri: string, paddingRatio = 0.2): Promise<string> => {
    return new Promise(async (resolve) => {
        const img = await loadImage(dataUri).catch(() => null);
        if (!img) { resolve(dataUri); return; }

        const canvas = document.createElement("canvas");
        const newWidth = img.width * (1 + paddingRatio * 2);
        const newHeight = img.height * (1 + paddingRatio * 2);

        canvas.width = newWidth;
        canvas.height = newHeight;

        const ctx = canvas.getContext("2d");
        if (!ctx) { resolve(dataUri); return; }

        // Fill white
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, newWidth, newHeight);

        // Draw original image in center
        const offsetX = (newWidth - img.width) / 2;
        const offsetY = (newHeight - img.height) / 2;

        ctx.drawImage(img, offsetX, offsetY);

        resolve(canvas.toDataURL("image/png"));
    });
};

export const createCollageImage = async (imageUrls: string[], layout: string, width = 800, height = 800): Promise<string> => {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return "";

    // Fill white
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);

    const images = await Promise.all(imageUrls.map(url => loadImage(url).catch(() => null)));
    const validImages = images.filter((img): img is HTMLImageElement => img !== null);

    if (validImages.length === 0) return "";

    // Layout Logic
    if (layout === "grid_2" && validImages.length >= 2) {
        // Left / Right
        ctx.drawImage(validImages[0], 0, 0, width / 2, height);
        ctx.drawImage(validImages[1], width / 2, 0, width / 2, height);
    } else if (layout === "grid_3" && validImages.length >= 3) {
        // Top Left, Top Right, Bottom Full
        ctx.drawImage(validImages[0], 0, 0, width / 2, height / 2);
        ctx.drawImage(validImages[1], width / 2, 0, width / 2, height / 2);
        ctx.drawImage(validImages[2], 0, height / 2, width, height / 2);
    } else if (layout === "collage_overlap" && validImages.length >= 2) {
        // Big Background + Small Inset
        ctx.drawImage(validImages[0], 0, 0, width, height);
        // Inset with shadow
        ctx.save();
        ctx.shadowColor = "rgba(0,0,0,0.3)";
        ctx.shadowBlur = 20;
        ctx.drawImage(validImages[1], width * 0.6, height * 0.6, width * 0.35, height * 0.35);
        ctx.restore();
    } else {
        // Default: just show first image (Contain)
        const first = validImages[0];
        const ratio = first.width / first.height;
        const canvasRatio = width / height;
        let dw = width, dh = height, dx = 0, dy = 0;
        if (ratio > canvasRatio) { dh = width / ratio; dy = (height - dh) / 2; }
        else { dw = height * ratio; dx = (width - dw) / 2; }
        ctx.drawImage(first, dx, dy, dw, dh);
    }

    return canvas.toDataURL("image/png");
};

// Render a single section to a canvas (Image + Text)
// Render a single section to a canvas (Image + Text)
export const renderSectionToCanvas = async (
    section: Section,
    width = 800,
    excludeText = false,
    layersOnly = false,
    enforceSafeArea = false,
    safeAreaPct = 5
): Promise<HTMLCanvasElement> => {
    // NOTE: Export rendering can optionally enforce a safe-area without mutating editor state.
    const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
    const safe = enforceSafeArea ? safeAreaPct : 0;

    const safeTextBlocks = enforceSafeArea
        ? section.textBlocks.map((b) => {
            const w = clamp(b.layout.width, 0, 100 - safe * 2);
            const x = clamp(b.layout.x, safe, 100 - safe - w);
            const y = clamp(b.layout.y, safe, 100 - safe);
            return {
                ...b,
                layout: { ...b.layout, x, y, width: w },
            };
        })
        : section.textBlocks;

    const safeLayers = enforceSafeArea && section.imageLayers?.length
        ? section.imageLayers.map((l) => {
            const w = clamp(l.layout.width, 0, 100 - safe * 2);
            const h = clamp(l.layout.height, 0, 100 - safe * 2);
            const x = clamp(l.layout.x, safe, 100 - safe - w);
            const y = clamp(l.layout.y, safe, 100 - safe - h);
            return { ...l, layout: { ...l.layout, x, y, width: w, height: h } };
        })
        : section.imageLayers;

    const sectionSafe: Section = {
        ...section,
        textBlocks: safeTextBlocks,
        imageLayers: safeLayers,
    };
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("No 2d context");

    const transparentPixel = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
    const bgUrl = (!layersOnly && sectionSafe.imageUrl) ? sectionSafe.imageUrl : transparentPixel;
    const img = await loadImage(bgUrl);

    // Set aspect ratio based on section setting or image
    let height = width; // default 1:1
    if (sectionSafe.aspectRatio === "16:9") height = width * (9 / 16);
    else if (sectionSafe.aspectRatio === "4:3") height = width * (3 / 4);
    else if (sectionSafe.aspectRatio === "4:3 portrait") height = width * (4 / 3);
    else if (sectionSafe.aspectRatio === "16:9 portrait") height = width * (16 / 9);
    else if (sectionSafe.aspectRatio === "3:1") height = width * (1 / 3); // Banner
    else if (sectionSafe.aspectRatio === "4:1") height = width * (1 / 4); // Thin Banner
    else if (img.width && img.height) height = width * (img.height / img.width);

    canvas.width = width;
    canvas.height = height;

    // Draw Background (match EDIT tone)
    const bgColor = SECTION_TONE_MAP[sectionSafe.type]?.bg || "#ffffff";
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, width, height);

    if (!layersOnly) {
        // 3. Draw Image (Aspect Fit / Contain)
        const imgRatio = img.width / img.height;
        const canvasRatio = width / height;

        let drawW = width;
        let drawH = height;
        let offX = 0;
        let offY = 0;

        if (imgRatio > canvasRatio) {
            drawH = width / imgRatio;
            offY = (height - drawH) / 2;
        } else {
            drawW = height * imgRatio;
            offX = (width - drawW) / 2;
        }

        ctx.save();
        ctx.shadowColor = "rgba(0, 0, 0, 0.15)";
        ctx.shadowBlur = 40;
        ctx.shadowOffsetY = 15;
        ctx.drawImage(img, 0, 0, img.width, img.height, offX, offY, drawW, drawH);
        ctx.restore();
    }

    const layers = (sectionSafe.imageLayers && sectionSafe.imageLayers.length > 0)
        ? sectionSafe.imageLayers
        : (layersOnly && sectionSafe.imageUrl ? [{ id: "base-layer", url: sectionSafe.imageUrl, layout: { x: 0, y: 0, width: 100, height: 100 } }] : []);

    if (layers.length > 0) {
        for (const layer of layers) {
            try {
                const layerImg = await loadImage(layer.url);
                const lx = (layer.layout.x / 100) * width;
                const ly = (layer.layout.y / 100) * height;
                const lw = (layer.layout.width / 100) * width;
                const lh = (layer.layout.height / 100) * height;
                ctx.save();
                ctx.globalAlpha = typeof layer.opacity === "number" ? layer.opacity : 1;
                ctx.drawImage(layerImg, lx, ly, lw, lh);
                ctx.restore();
            } catch {
                // ignore broken layer
            }
        }
    }

    // 2. Draw Text Overlays (only if not excluded)
    if (!excludeText) {
        sectionSafe.textBlocks.forEach((block) => {
            const { layout, text, type } = block;
            const x = (layout.x / 100) * width;
            const y = (layout.y / 100) * height;
            const w = (layout.width / 100) * width;

            ctx.save();

            // Style settings
            ctx.fillStyle = layout.color || (type === "TITLE" ? "rgba(17, 24, 39, 0.95)" : "rgba(31, 41, 55, 0.9)");
            ctx.textAlign = layout.align;
            ctx.textBaseline = "top";

            // Font settings
            const fontSize = layout.fontSize ? (layout.fontSize / 800) * width : (type === "TITLE" ? 64 : 32);
            const weight = layout.weight || (type === "TITLE" ? 800 : 500);
            const family = layout.fontFamily || "Pretendard, sans-serif";
            ctx.font = `${weight} ${fontSize}px ${family}`;

            // Line wrapping with Newline handling
            // 1. Split by newlines (support CRLF)
            const paragraphs = text.split(/\r?\n/);
            const lineHeight = fontSize * (layout.lineHeight || 1.6);

            let lineY = y;

            // Horizontal Align Offset
            const drawX = layout.align === "center" ? x + w / 2 : (layout.align === "right" ? x + w : x);

            paragraphs.forEach(paragraph => {
                const words = paragraph.split(" ");
                let line = "";

                for (let n = 0; n < words.length; n++) {
                    const testLine = line + words[n] + " ";
                    const metrics = ctx.measureText(testLine);
                    const testWidth = metrics.width;
                    if (testWidth > w && n > 0) {
                        ctx.fillText(line.trim(), drawX, lineY);
                        line = words[n] + " ";
                        lineY += lineHeight;
                    } else {
                        line = testLine;
                    }
                }
                // Draw last line of paragraph
                ctx.fillText(line.trim(), drawX, lineY);
                // Move down for next paragraph (plus a bit extra or just standard line height)
                lineY += lineHeight;
            });

            ctx.restore();
        });
    } // !excludeText end

    return canvas;
};

// Simple pixel diff ratio between two canvases (0..1)
export const diffCanvasRatio = (a: HTMLCanvasElement, b: HTMLCanvasElement) => {
    const w = Math.min(a.width, b.width);
    const h = Math.min(a.height, b.height);
    if (w === 0 || h === 0) return 1;
    const ctxA = a.getContext("2d");
    const ctxB = b.getContext("2d");
    if (!ctxA || !ctxB) return 1;
    const imgA = ctxA.getImageData(0, 0, w, h).data;
    const imgB = ctxB.getImageData(0, 0, w, h).data;
    let diff = 0;
    const step = 4 * 4; // sample every 4px
    for (let i = 0; i < imgA.length; i += step) {
        const dr = Math.abs(imgA[i] - imgB[i]);
        const dg = Math.abs(imgA[i + 1] - imgB[i + 1]);
        const db = Math.abs(imgA[i + 2] - imgB[i + 2]);
        if (dr + dg + db > 15) diff += 1;
    }
    return diff / Math.max(1, Math.floor(imgA.length / step));
};

// Stitch multiple canvases into one long vertical image with smart transition-based blending
export const stitchCanvases = (canvases: HTMLCanvasElement[], sections?: Section[]): string => {
    if (canvases.length === 0) return "";
    const width = canvases[0].width;
    const totalHeight = canvases.reduce((acc, c) => acc + c.height, 0);

    const stitched = document.createElement("canvas");
    stitched.width = width;
    stitched.height = totalHeight;
    const ctx = stitched.getContext("2d");
    if (!ctx) return "";

    let currentY = 0;
    canvases.forEach((c, index) => {
        ctx.drawImage(c, 0, currentY);

        // 전환 스타일 기반 블렌딩
        if (index < canvases.length - 1) {
            const transitionType = sections?.[index]?.transitionToNext || "gradient";
            const nextY = currentY + c.height;

            switch (transitionType) {
                case "gradient": {
                    // 부드러운 그라데이션 블렌딩
                    const blendHeight = Math.min(60, c.height * 0.08);
                    const gradient = ctx.createLinearGradient(0, nextY - blendHeight, 0, nextY + blendHeight);
                    gradient.addColorStop(0, "rgba(255, 255, 255, 0)");
                    gradient.addColorStop(0.5, "rgba(248, 250, 252, 0.4)");
                    gradient.addColorStop(1, "rgba(255, 255, 255, 0)");
                    ctx.fillStyle = gradient;
                    ctx.fillRect(0, nextY - blendHeight, width, blendHeight * 2);
                    break;
                }
                case "banner_accent": {
                    // 컬러 배너로 전환점 강조
                    const bannerHeight = 80;
                    const bannerGradient = ctx.createLinearGradient(0, nextY - 20, 0, nextY + bannerHeight);
                    bannerGradient.addColorStop(0, "rgba(59, 130, 246, 0.1)"); // 은은한 블루
                    bannerGradient.addColorStop(0.5, "rgba(59, 130, 246, 0.15)");
                    bannerGradient.addColorStop(1, "rgba(59, 130, 246, 0.05)");
                    ctx.fillStyle = bannerGradient;
                    ctx.fillRect(0, nextY - 20, width, bannerHeight);
                    break;
                }
                case "white_break": {
                    // 여백/호흡 - 흰색 공백
                    ctx.fillStyle = "#ffffff";
                    ctx.fillRect(0, nextY - 10, width, 40);
                    break;
                }
                case "color_block": {
                    // 배경색 변경 구분선
                    const blockGradient = ctx.createLinearGradient(0, nextY - 5, 0, nextY + 5);
                    blockGradient.addColorStop(0, "rgba(240, 249, 255, 0)");
                    blockGradient.addColorStop(0.5, "rgba(240, 249, 255, 0.8)");
                    blockGradient.addColorStop(1, "rgba(240, 249, 255, 0)");
                    ctx.fillStyle = blockGradient;
                    ctx.fillRect(0, nextY - 5, width, 10);
                    break;
                }
                default:
                    // none - 블렌딩 없음
                    break;
            }
        }

        currentY += c.height;
    });

    return stitched.toDataURL("image/png");
};

export const downloadDataUri = (dataUri: string, filename: string) => {
    const link = document.createElement("a");
    link.href = dataUri;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
};
