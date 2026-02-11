/**
 * Compresses an image file in the browser before upload.
 * Max dimension: 1024px
 * Quality: 0.8 jpeg
 */
// Deprecated: Use processImageForAnalysis
export const compressImage = (file: File): Promise<File> => {
    return processImageForAnalysis(file).then(files => files[0]);
}

/**
 * Smartly processes images for AI analysis.
 * - Standard images: Resized to max 1536px.
 * - Long Detail Pages (H > 2W): Sliced into multiple 1024px chunks to preserve resolution.
 * Returns an array of Files (1 or more).
 */
export const processImageForAnalysis = (file: File): Promise<File[]> => {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.readAsDataURL(file);
        reader.onload = (event) => {
            const img = new Image();
            img.src = event.target?.result as string;
            img.onload = async () => {
                const chunks: File[] = [];
                const MAX_STANDARD_DIM = 1536;
                const SLICE_WIDTH = 1024;

                let width = img.width;
                let height = img.height;

                // 1. Check for Long Detail Page (Height > 2x Width)
                if (height > width * 2) {
                    // Logic: Resize to fixed width (1024) -> Slice vertically
                    const scale = SLICE_WIDTH / width;
                    const scaledHeight = height * scale;
                    const scaledWidth = SLICE_WIDTH;

                    // If image is ridiculously long, we might limit chunks, but let's try to capture most.
                    // We'll slice into squares of SLICE_WIDTH height.
                    const sliceHeight = SLICE_WIDTH;
                    const totalSlices = Math.ceil(scaledHeight / sliceHeight);

                    // Limit to max 6 slices to avoid payload explosion (approx 6 * 1024 * 1024 pixels)
                    // This covers ~6000px height which is usually enough for key vibes (Intro, Features, Body).
                    const slicesToProcess = Math.min(totalSlices, 6);

                    // We need to draw on canvas. 
                    // To slice, we draw the relevant source rect onto the destination canvas.
                    // Source Slice Height = sliceHeight / scale
                    const sourceSliceHeight = sliceHeight / scale;

                    for (let i = 0; i < slicesToProcess; i++) {
                        const canvas = document.createElement("canvas");
                        canvas.width = scaledWidth;
                        // Last slice might be shorter? Let's keep it square for consistency or crop?
                        // Actually, better to just take 1024x1024 chunks.

                        let currentDestHeight = sliceHeight;
                        let currentSourceHeight = sourceSliceHeight;

                        // Check boundary for last slice
                        if (i === slicesToProcess - 1) {
                            // If it's the last allowed slice, we validly just take a full square.
                            // But if real image ends, we should adjust.
                            // However, we want "style", so consistent chunks are good.
                            // Let's just crop 1024x1024 segments.
                        }

                        canvas.height = currentDestHeight;
                        const ctx = canvas.getContext("2d");
                        if (!ctx) continue;

                        // drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh)
                        const sy = i * sourceSliceHeight;

                        // Prevent source overflow
                        if (sy >= height) break;

                        ctx.drawImage(img,
                            0, sy, width, sourceSliceHeight, // Source: Full width, segment height
                            0, 0, scaledWidth, currentDestHeight // Dest: Fixed width, segment height
                        );

                        const chunkBlob = await new Promise<Blob | null>(r => canvas.toBlob(r, "image/jpeg", 0.85));
                        if (chunkBlob) {
                            chunks.push(new File([chunkBlob], `${file.name}_part${i}.jpg`, { type: "image/jpeg" }));
                        }
                    }
                    resolve(chunks);

                } else {
                    // 2. Standard Image Processing
                    const canvas = document.createElement("canvas");
                    if (width > height) {
                        if (width > MAX_STANDARD_DIM) {
                            height *= MAX_STANDARD_DIM / width;
                            width = MAX_STANDARD_DIM;
                        }
                    } else {
                        if (height > MAX_STANDARD_DIM) {
                            width *= MAX_STANDARD_DIM / height;
                            height = MAX_STANDARD_DIM;
                        }
                    }
                    canvas.width = width;
                    canvas.height = height;
                    const ctx = canvas.getContext("2d");
                    if (ctx) {
                        ctx.drawImage(img, 0, 0, width, height);
                        canvas.toBlob((blob) => {
                            if (blob) resolve([new File([blob], file.name, { type: "image/jpeg" })]);
                            else reject(new Error("Blob failed"));
                        }, "image/jpeg", 0.85);
                    } else {
                        reject(new Error("Canvas failed"));
                    }
                }
            };
            img.onerror = reject;
        };
        reader.onerror = reject;
    });
};

export const aspectToSize = (aspect: string) => {
    if (aspect === "16:9") return { w: 1280, h: 720 };
    if (aspect === "16:9 portrait") return { w: 720, h: 1280 };
    if (aspect === "4:3") return { w: 1152, h: 864 };
    if (aspect === "4:3 portrait") return { w: 864, h: 1152 };
    return { w: 1024, h: 1024 };
};
