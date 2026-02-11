/**
 * backgroundUtils.ts
 * 
 * Handles smart background extension using Canvas API.
 * - Extends images to fill target aspect ratio
 * - Creates gradient blends for text areas (vertical margins)
 * - Extracts dominant colors from image edges
 */

export interface BackgroundOptions {
    targetWidth: number;
    targetHeight: number;
    style?: "WHITE" | "GRADIENT" | "BLUR";
    direction?: "vertical" | "horizontal";
    forceTextSpace?: boolean; // If true, ensures space for text even if image fits
}

export const loadImage = (src: string): Promise<HTMLImageElement> =>
    new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error("Failed to load image"));
        img.src = src;
    });

/**
 * Extracts average color from a specific edge of the image
 */
const getEdgeColor = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): string => {
    try {
        const data = ctx.getImageData(x, y, w, h).data;
        let r = 0, g = 0, b = 0, count = 0;
        for (let i = 0; i < data.length; i += 4) {
            r += data[i];
            g += data[i + 1];
            b += data[i + 2];
            count++;
        }
        if (count === 0) return "#ffffff";
        r = Math.round(r / count);
        g = Math.round(g / count);
        b = Math.round(b / count);
        return `rgb(${r},${g},${b})`;
    } catch (e) {
        return "#ffffff";
    }
};

/**
 * Extends an image to fill the target size with smart gradient/blur
 */
export const extendImageWithGradient = async (
    imageUrl: string,
    width: number,
    height: number,
    baseColor: string = "#ffffff"
): Promise<string> => {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return "";

    const img = await loadImage(imageUrl);

    // Calculate aspect ratios
    const targetRatio = width / height;
    const imgRatio = img.width / img.height;

    // Draw background base
    ctx.fillStyle = baseColor;
    ctx.fillRect(0, 0, width, height);

    if (Math.abs(targetRatio - imgRatio) < 0.01) {
        // Almost match, just draw full
        ctx.drawImage(img, 0, 0, width, height);
        return canvas.toDataURL("image/png");
    }

    // Logic: "Fit" the image and fill gaps with gradient
    // User Context: "Vertical margins -> Gradient blending for text box"

    let drawX = 0, drawY = 0, drawW = width, drawH = height;

    if (imgRatio > targetRatio) {
        // Image is wider (Letterbox / Vertical Gap)
        // Fit width, center height? Or align top/bottom?
        // Usually text is at top or bottom. Let's center for now, but provide gradient to edges.
        drawW = width;
        drawH = width / imgRatio;
        drawX = 0;
        drawY = (height - drawH) / 2;
    } else {
        // Image is taller (Pillarbox / Horizontal Gap)
        drawH = height;
        drawW = height * imgRatio;
        drawY = 0;
        drawX = (width - drawW) / 2;
    }

    // Draw Image
    ctx.drawImage(img, drawX, drawY, drawW, drawH);

    // Blending Logic
    // If vertical gaps (Letterbox)
    if (imgRatio > targetRatio) {
        const topGap = drawY;
        const bottomGap = height - (drawY + drawH);

        // Top Blend
        if (topGap > 0) {
            const topEdgeColor = getEdgeColor(ctx, 0, drawY, width, 5); // Sample top 5px of image
            const grad = ctx.createLinearGradient(0, 0, 0, drawY + 20); // Extend slightly into image
            grad.addColorStop(0, baseColor); // Top of canvas
            grad.addColorStop(0.8, topEdgeColor); // Meet image
            grad.addColorStop(1, "rgba(255,255,255,0)"); // Fade out
            ctx.fillStyle = grad;
            ctx.fillRect(0, 0, width, drawY + 20);
        }

        // Bottom Blend
        if (bottomGap > 0) {
            const bottomEdgeColor = getEdgeColor(ctx, 0, drawY + drawH - 5, width, 5); // Sample bottom 5px of image
            const grad = ctx.createLinearGradient(0, drawY + drawH - 20, 0, height);
            grad.addColorStop(0, "rgba(255,255,255,0)");
            grad.addColorStop(0.2, bottomEdgeColor);
            grad.addColorStop(1, baseColor);
            ctx.fillStyle = grad;
            ctx.fillRect(0, drawY + drawH - 20, width, height - (drawY + drawH) + 20);
        }
    }
    // If horizontal gaps (Pillarbox) - less common for product details but useful
    else {
        const leftGap = drawX;
        const rightGap = width - (drawX + drawW);

        if (leftGap > 0) {
            const leftEdgeColor = getEdgeColor(ctx, drawX, 0, 5, height);
            const grad = ctx.createLinearGradient(0, 0, drawX + 20, 0);
            grad.addColorStop(0, baseColor);
            grad.addColorStop(0.8, leftEdgeColor);
            grad.addColorStop(1, "rgba(0,0,0,0)");
            ctx.fillStyle = grad;
            ctx.fillRect(0, 0, drawX + 20, height);
        }

        if (rightGap > 0) {
            const rightEdgeColor = getEdgeColor(ctx, drawX + drawW - 5, 0, 5, height);
            const grad = ctx.createLinearGradient(drawX + drawW - 20, 0, width, 0);
            grad.addColorStop(0, "rgba(0,0,0,0)");
            grad.addColorStop(0.2, rightEdgeColor);
            grad.addColorStop(1, baseColor);
            ctx.fillStyle = grad;
            ctx.fillRect(drawX + drawW - 20, 0, width - (drawX + drawW) + 20, height);
        }
    }

    return canvas.toDataURL("image/png");
};
