// tools/debug-fal.js (Node ESM)
// Run: node --env-file=.env.local tools/debug-fal.js "C:\path\to\image.jpg"

import falPkg from "@fal-ai/serverless-client";
import fs from "node:fs";
import path from "node:path";

// CJS/ESM interop safe
const fal = falPkg?.default ?? falPkg;

const FAL_KEY =
    process.env.FAL_API_KEY ||
    process.env.FAL_KEY ||
    process.env.VITE_FAL_KEY;

if (!FAL_KEY) {
    console.error("❌ FAL key not found. Set FAL_API_KEY (or FAL_KEY / VITE_FAL_KEY).");
    process.exit(1);
}

if (!fal?.config || !fal?.subscribe || !fal?.storage?.upload) {
    console.error("❌ FAL client shape unexpected. Dump:", Object.keys(fal || {}));
    process.exit(1);
}

fal.config({ credentials: FAL_KEY });

const pickImageUrl = (res) =>
    res?.image?.url ||
    res?.images?.[0]?.url ||
    res?.data?.image?.url ||
    res?.data?.images?.[0]?.url ||
    null;

async function runTest() {
    const imgPath = process.argv[2];
    if (!imgPath) {
        console.error('Usage: node --env-file=.env.local tools/debug-fal.js "<path_to_image>"');
        process.exit(1);
    }

    const absolutePath = path.resolve(imgPath);
    console.log(`[Test] Reading image: ${absolutePath}`);

    const data = fs.readFileSync(absolutePath);

    const ext = path.extname(absolutePath).toLowerCase();
    const mime =
        ext === ".png" ? "image/png" :
            ext === ".webp" ? "image/webp" :
                ext === ".gif" ? "image/gif" :
                    ext === ".avif" ? "image/avif" :
                        "image/jpeg";

    const blob = new Blob([data], { type: mime });

    // 1) Upload
    console.log("[Test] 1) Uploading to FAL Storage...");
    const url = await fal.storage.upload(blob);
    console.log(`✅ Upload Success: ${url}`);

    // 2) BiRefNet v2  (IMPORTANT: wrap with { input: {...} })
    console.log("[Test] 2) Running BiRefNet v2...");
    const result = await fal.subscribe("fal-ai/birefnet/v2", {
        input: { image_url: url },
        logs: true,
    });

    const cutout = pickImageUrl(result);
    if (!cutout) {
        console.error("❌ Extraction failed: No image url found in response.");
        console.log(JSON.stringify(result, null, 2));
        process.exit(2);
    }

    console.log(`✅ Extraction Success: ${cutout}`);
    console.log("\n[SUCCESS] Upload -> Extraction works.");
}

runTest().catch(async (e) => {
    console.error("❌ Test Failed:", e?.message || e);

    // Print as much error detail as possible (422 원인 파악용)
    const detail =
        e?.body ||
        e?.data ||
        e?.response ||
        e;

    try {
        console.error("[Error Detail]", JSON.stringify(detail, null, 2));
    } catch {
        console.error("[Error Detail]", detail);
    }

    if (e?.status === 401) console.error("   Reason: Invalid/Unauthorized FAL key.");
    if (e?.status === 422) console.error("   Reason: Validation error (most commonly missing input wrapper).");
    process.exit(1);
});
