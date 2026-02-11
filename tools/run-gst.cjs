// tools/run-gst.cjs
const fs = require("fs");
const path = require("path");

// ✅ .env.local 로드 (Node에서만)
require("dotenv").config({ path: path.join(process.cwd(), ".env.local") });

// ✅ ENV mapping (VITE_ -> standard)
if (process.env.VITE_FAL_KEY) process.env.FAL_KEY = process.env.VITE_FAL_KEY;
if (process.env.VITE_GOOGLE_API_KEY) process.env.GOOGLE_API_KEY = process.env.VITE_GOOGLE_API_KEY;

// ✅ Node.js 환경에서 실행 (Polyfill 불필요)
// Client 코드(geminiClient, falClient)가 process.env를 우선 확인하도록 수정됨.
const { analyzeSensing } = require("../src/services/pipeline/step2_sensing");

function readFileAsDataUri(fp) {
    const buf = fs.readFileSync(fp);
    const lower = fp.toLowerCase();
    const mime =
        lower.endsWith(".png")
            ? "image/png"
            : lower.endsWith(".jpg") || lower.endsWith(".jpeg") || lower.includes(".jpg") || lower.includes(".jpeg")
                ? "image/jpeg"
                : "application/octet-stream";
    return `data:${mime};base64,${buf.toString("base64")}`;
}

function listImages(dir) {
    const files = fs.readdirSync(dir).filter((f) => {
        const l = f.toLowerCase();
        return l.endsWith(".jpg") || l.endsWith(".jpeg") || l.endsWith(".png") || l.includes(".jpg") || l.includes(".jpeg");
    });
    files.sort();
    return files;
}

(async () => {
    const gstDir = process.argv[2];
    if (!gstDir) {
        console.error('Usage: npx tsx tools/run-gst.cjs "C:\\\\...\\\\GST"');
        process.exit(1);
    }

    const outDir = path.join(process.cwd(), "runs", "gst");
    fs.mkdirSync(outDir, { recursive: true });

    const files = listImages(gstDir);
    console.log(`[GST] found ${files.length} files`);

    const assets = files.map((fname, idx) => {
        const fp = path.join(gstDir, fname);
        const dataUri = readFileAsDataUri(fp);
        return {
            file: { name: fname },
            dataUri,
            meta: {
                format: fname.toLowerCase().endsWith(".png") ? "image/png" : "image/jpeg",
                issues: [],
                fileIndex: idx,
            },
        };
    });

    const startedAt = Date.now();

    const { assets: sensedAssets, unifiedProfile } = await analyzeSensing(assets, "GST_PRODUCT", (done, total) => {
        if (done % 10 === 0) console.log(`[GST] progress ${done}/${total}`);
    });

    const report = {
        startedAt,
        finishedAt: Date.now(),
        inputCount: files.length,

        masterCutsCount: unifiedProfile?.masterCuts?.length ?? 0,
        detailCutsCount: unifiedProfile?.detailCuts?.length ?? 0,
        primeAssetIndices: unifiedProfile?.primeAssetIndices ?? [],

        urls: {
            masterCuts: (unifiedProfile?.masterCuts ?? []).map((m) => ({
                originalIndex: m.originalIndex,
                sourceIndex: m.originalIndex, // ✅ 디버그용 추가
                url: m.url,
                previewUrl: m.previewUrl,
                sourcePreviewUrl: m.sourcePreviewUrl,
            })),
            detailCuts: (unifiedProfile?.detailCuts ?? []).map((d) => ({
                sourceIndex: d.sourceIndex,
                cutoutUrl: d.cutoutUrl,
                previewUrl: d.previewUrl,
            })),
        },

        quickTags: (sensedAssets ?? []).map((m, i) => ({
            file: files[i],
            hasHand: !!m.hasHand,
            hasPerson: !!m.hasPerson,
            isProductDominant: m.isProductDominant !== false,
            productBBox: m.productBBox ?? null,
            handBBox: m.handBBox ?? null,
            confidence: m.quickTagConfidence ?? null,
        })),
    };

    const outPath = path.join(outDir, "gst_step2_report.json");

    const qt = report.quickTags || [];
    const failB = qt.filter(x => x.hasHand && (!x.productBBox || x.isProductDominant === false));
    const bboxHit = qt.filter(x => !!x.productBBox);
    console.log(`[GST] quickTag: hasHand=${qt.filter(x => x.hasHand).length}/${qt.length}, productBBox=${bboxHit.length}/${qt.length}`);
    console.log(`[GST] FAIL-B(hand & no productBBox or not dominant) = ${failB.length}/${qt.length}`);
    if (failB.length) console.log("[GST] FAIL-B files:", failB.slice(0, 20).map(x => x.file).join(", "));

    fs.writeFileSync(outPath, JSON.stringify(report, null, 2), "utf-8");

    const target = "C_012.jpg.jpg";
    const idx = report.quickTags.findIndex(x => x.file === target);
    if (idx >= 0) {
        console.log("\n[GST] C_012 debug:");
        console.log("  quickTag =", report.quickTags[idx]);
        // asset meta도 같이 보고 싶으면 sensedAssets를 report에 meta로 더 넣어도 됨
    } else {
        console.log("\n[GST] C_012 not found in quickTags (maybe split renamed?)");
    }

    const failA = report.masterCutsCount < 1;
    const hasDataUrl = JSON.stringify(report.urls).includes('"data:');

    console.log(`\n[GST] report: ${outPath}`);
    console.log(`[GST] masterCuts=${report.masterCutsCount} detailCuts=${report.detailCutsCount}`);
    console.log(`[GST] FAIL-A(empty masterCuts): ${failA}`);
    console.log(`[GST] data: url remains (422 risk): ${hasDataUrl}\n`);
})();
