// tools/debug-collage-birefnet.cjs
// Usage:
//   node --env-file=.env.local tools/debug-collage-birefnet.cjs "C:\Users\PC\Downloads\v68 v.20\src\assets\정서매트\4.jpg"
//
// What it does:
//  1) Split into 4 quadrants (same logic as debug-collage-split)
//  2) Upload each crop to FAL storage
//  3) Run BiRefNet v2 on each crop
//  4) Print 4 cutout URLs

const fs = require("node:fs");
const path = require("node:path");

let sharp;
try { sharp = require("sharp"); }
catch { console.error("❌ need sharp. npm i sharp"); process.exit(1); }

let falPkg;
try { falPkg = require("@fal-ai/serverless-client"); }
catch { console.error("❌ need @fal-ai/serverless-client"); process.exit(1); }

const fal = falPkg; // commonjs import style
const FAL_KEY = process.env.FAL_API_KEY || process.env.FAL_KEY || process.env.VITE_FAL_KEY;
if (!FAL_KEY) {
    console.error("❌ FAL key not found. Set FAL_KEY/FAL_API_KEY/VITE_FAL_KEY in .env.local");
    process.exit(1);
}
fal.config({ credentials: FAL_KEY });

const pickImageUrl = (res) =>
    res?.image?.url ||
    res?.images?.[0]?.url ||
    res?.data?.image?.url ||
    res?.data?.images?.[0]?.url;

function clamp(n, min, max) { return Math.max(min, Math.min(max, n)); }

async function split4(absPath, { marginRatio = 0.02, textPadRatio = 0.14 } = {}) {
    const img = sharp(absPath);
    const meta = await img.metadata();
    const w = meta.width || 0, h = meta.height || 0;
    if (!w || !h) throw new Error("Failed to read image size");

    const margin = Math.round(Math.min(w, h) * marginRatio);
    const midX = Math.floor(w / 2);
    const midY = Math.floor(h / 2);

    const boxes = [
        { name: "q1", x1: 0, y1: 0, x2: midX - margin, y2: midY - margin },
        { name: "q2", x1: midX + margin, y1: 0, x2: w, y2: midY - margin },
        { name: "q3", x1: 0, y1: midY + margin, x2: midX - margin, y2: h },
        { name: "q4", x1: midX + margin, y1: midY + margin, x2: w, y2: h },
    ];

    const outDir = path.resolve("tools", "_collage_out");
    fs.mkdirSync(outDir, { recursive: true });
    const base = path.basename(absPath, path.extname(absPath));

    const crops = [];
    for (const b of boxes) {
        const bw = Math.max(1, b.x2 - b.x1);
        const bh = Math.max(1, b.y2 - b.y1);

        const pad = Math.round(bh * textPadRatio);
        let y2p = b.y2 + pad;

        if (b.name === "q1" || b.name === "q2") y2p = clamp(y2p, 1, midY - margin);
        else y2p = clamp(y2p, 1, h);

        const bh2 = Math.max(1, y2p - b.y1);
        const outPath = path.join(outDir, `${base}__${b.name}.jpg`);

        await sharp(absPath)
            .extract({ left: b.x1, top: b.y1, width: bw, height: bh2 })
            .jpeg({ quality: 92 })
            .toFile(outPath);

        crops.push({ name: b.name, path: outPath });
    }
    return crops;
}

function guessMime(p) {
    const ext = path.extname(p).toLowerCase();
    if (ext === ".png") return "image/png";
    if (ext === ".webp") return "image/webp";
    return "image/jpeg";
}

async function fileToBlob(p) {
    const data = fs.readFileSync(p);
    const mime = guessMime(p);
    // Node 18+ has Blob
    return new Blob([data], { type: mime });
}

async function main() {
    const imgPath = process.argv[2];
    if (!imgPath) {
        console.error('Usage: node --env-file=.env.local tools/debug-collage-birefnet.cjs "<path_to_image>"');
        process.exit(1);
    }
    const abs = path.resolve(imgPath);
    if (!fs.existsSync(abs)) throw new Error("Not found: " + abs);

    console.log("[1] Split 4...");
    const crops = await split4(abs);
    crops.forEach(c => console.log(" -", c.name, c.path));

    console.log("\n[2] Upload + BiRefNet v2 per crop...");
    const results = [];
    for (const c of crops) {
        console.log(`\n== ${c.name} ==`);
        const blob = await fileToBlob(c.path);

        const upUrl = await fal.storage.upload(blob);
        console.log("Upload:", upUrl);

        const res = await fal.subscribe("fal-ai/birefnet/v2", { input: { image_url: upUrl } });
        const cutout = pickImageUrl(res);
        if (!cutout) {
            console.log("Response:", JSON.stringify(res, null, 2));
            throw new Error(`No cutout URL for ${c.name}`);
        }
        console.log("Cutout:", cutout);
        results.push({ panel: c.name, upload: upUrl, cutout });
    }

    console.log("\n[DONE] 4 cutout URLs:");
    results.forEach(r => console.log(`${r.panel}: ${r.cutout}`));
}

main().catch(async (e) => {
    console.error("❌ Failed:", e?.message || e);

    // FAL SDK가 response body를 들고 있는 경우가 많음
    if (e?.body) console.error("Body:", JSON.stringify(e.body, null, 2));
    if (e?.data) console.error("Data:", JSON.stringify(e.data, null, 2));

    process.exit(1);
});

