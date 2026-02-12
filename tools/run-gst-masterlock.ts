import fs from "fs";
import path from "path";
import dotenv from "dotenv";

import { analyzeSensing } from "../src/services/pipeline/step2_sensing";
import { planRefinement } from "../src/services/pipeline/step3_brain1";
import { executeRefinement } from "../src/services/pipeline/step4_factory";
import { createAssetPool } from "../src/services/pipeline/step5_assets";
import { finalizeMasterGeneration } from "../src/services/pipeline/step2_5_master_gen";

dotenv.config({ path: path.join(process.cwd(), ".env.local") });
if (process.env.VITE_FAL_KEY) process.env.FAL_KEY = process.env.VITE_FAL_KEY;
if (process.env.VITE_GOOGLE_API_KEY) process.env.GOOGLE_API_KEY = process.env.VITE_GOOGLE_API_KEY;

type NormalizedLike = {
  file: { name: string };
  dataUri: string;
  meta: any;
};

function readFileAsDataUri(fp: string) {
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

function listImages(dir: string) {
  const files = fs
    .readdirSync(dir)
    .filter((f) => {
      const l = f.toLowerCase();
      return l.endsWith(".jpg") || l.endsWith(".jpeg") || l.endsWith(".png") || l.includes(".jpg") || l.includes(".jpeg");
    })
    .sort();
  return files;
}

function pickMasterCandidateIndex(assets: any[], fallbackIndex = 0): number {
  if (!Array.isArray(assets) || assets.length === 0) return fallbackIndex;
  const isTextHeavy = (a: any) => {
    const o = a.overlayTextFacts;
    return !!o?.hasLargeOverlay || !!o?.hasChinese || !!a.issues?.hasChineseText || ((o?.detectedText || "").length >= 24);
  };
  const scoreOne = (a: any) => {
    const quality = Number(a.qualityScore || 0);
    const hasHand = a?.hasHand === true;
    const hasPerson = a?.hasPerson === true;
    const nonDominant = a?.isProductDominant === false;
    const o = a.overlayTextFacts;
    const textPenalty =
      (o?.hasLargeOverlay ? 70 : 0) +
      (o?.hasChinese ? 45 : 0) +
      (o?.hasNonKoreanText ? 20 : 0) +
      ((o?.detectedText || "").length >= 24 ? 20 : 0) +
      (a.issues?.hasChineseText ? 40 : 0) +
      (a.issues?.hasWatermark ? 18 : 0);
    const structuralPenalty = (hasHand ? 45 : 0) + (hasPerson ? 18 : 0) + (nonDominant ? 28 : 0);
    return quality - textPenalty - structuralPenalty;
  };
  const sorted = [...assets].sort((x, y) => scoreOne(y) - scoreOne(x));
  const cleanPreferred = sorted.filter((a) => !isTextHeavy(a));
  const pool = cleanPreferred.length > 0 ? cleanPreferred : sorted;
  const best = pool[0];
  if (!best) return fallbackIndex;
  const bestIndex = Number.isFinite(best.sourceFileIndex as any) ? Number(best.sourceFileIndex) : Number(best.fileIndex);
  return Number.isFinite(bestIndex) ? bestIndex : fallbackIndex;
}

async function download(url: string, outPath: string) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`download failed: ${res.status} ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(outPath, buf);
}

async function run() {
  const gstDir = process.argv[2];
  if (!gstDir) {
    console.error('Usage: npx tsx tools/run-gst-masterlock.ts "C:\\\\...\\\\GST2"');
    process.exit(1);
  }

  const files = listImages(gstDir);
  console.log(`[GST-MASTER] found ${files.length} files`);

  const assets: NormalizedLike[] = files.map((name, idx) => {
    const fp = path.join(gstDir, name);
    return {
      file: { name },
      dataUri: readFileAsDataUri(fp),
      meta: {
        format: name.toLowerCase().endsWith(".png") ? "image/png" : "image/jpeg",
        fileIndex: idx,
        issues: [],
      },
    };
  });

  const productName = "GST2_MASTERLOCK_TEST";

  const sensing = await analyzeSensing(assets as any, productName);
  const sensingMeta = sensing.assets;
  const unifiedProfile = sensing.unifiedProfile || {};

  const masterCandidateIndex = pickMasterCandidateIndex(sensingMeta, unifiedProfile?.bestShapeAssetIndex ?? 0);
  console.log(`[GST-MASTER] masterCandidateIndex=${masterCandidateIndex}`);

  const instructions = await planRefinement(sensingMeta, {
    allowProductRegeneration: false,
    masterCandidateIndex,
  });

  const { refinedAssets, master } = await executeRefinement(assets as any, instructions, sensingMeta, unifiedProfile);
  const pool = await createAssetPool(
    assets as any,
    sensingMeta,
    refinedAssets,
    master,
    unifiedProfile?.masterCuts,
    unifiedProfile?.detailCuts
  );

  const finalPool = await finalizeMasterGeneration(
    pool,
    sensingMeta,
    assets as any,
    productName,
    (msg) => console.log(`[GST-MASTER] ${msg}`)
  );

  const outDir = path.join(process.cwd(), "runs", "gst2_masterlock");
  fs.mkdirSync(outDir, { recursive: true });

  const report = {
    generatedAt: new Date().toISOString(),
    inputCount: files.length,
    masterSourceIndex: finalPool?.master?.sourceIndex,
    masterGate: finalPool?.masterGate,
    masterKpi: finalPool?.masterKpi,
    masterViews: (finalPool?.masterViews || []).map((v) => ({
      viewType: v.viewType,
      source: v.source,
      score: v.score,
      url: v.url,
      previewUrl: v.previewUrl,
    })),
    detailSeedCount: finalPool?.detailSeeds?.length || 0,
  };

  fs.writeFileSync(path.join(outDir, "masterlock_report.json"), JSON.stringify(report, null, 2), "utf-8");

  for (const v of report.masterViews) {
    if (!v.previewUrl) continue;
    const ext = v.previewUrl.includes(".png") ? "png" : "jpg";
    const fp = path.join(outDir, `${v.viewType}.${ext}`);
    try {
      await download(v.previewUrl, fp);
      console.log(`[GST-MASTER] saved ${v.viewType}: ${fp}`);
    } catch (e: any) {
      console.warn(`[GST-MASTER] download fail ${v.viewType}: ${e?.message || e}`);
    }
  }

  console.log(`[GST-MASTER] report: ${path.join(outDir, "masterlock_report.json")}`);
}

run().catch((e) => {
  console.error("[GST-MASTER] failed", e);
  process.exit(1);
});
