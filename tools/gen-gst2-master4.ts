import fs from "fs";
import path from "path";
import dotenv from "dotenv";
import { generateNanoBananaView } from "../src/services/apiService";

dotenv.config({ path: path.join(process.cwd(), ".env.local") });
if (process.env.VITE_FAL_KEY) process.env.FAL_KEY = process.env.VITE_FAL_KEY;
if (process.env.VITE_GOOGLE_API_KEY) process.env.GOOGLE_API_KEY = process.env.VITE_GOOGLE_API_KEY;

const reportPath = path.join(process.cwd(), "runs", "gst", "gst_step2_report.json");
const report = JSON.parse(fs.readFileSync(reportPath, "utf-8"));
const base = report?.urls?.masterCuts?.[0]?.url || report?.urls?.masterCuts?.[0]?.previewUrl;
if (!base) throw new Error("No base master cut url found in gst report");

const outDir = path.join(process.cwd(), "runs", "gst2_master4");
fs.mkdirSync(outDir, { recursive: true });

const productName = "GST2_TEST_PRODUCT";
const views: Array<"front"|"side"|"back"|"detail"> = ["front","side","back","detail"];
const result: any = { base, productName, generatedAt: new Date().toISOString(), views: {} };

for (const v of views) {
  if (v === "front") {
    result.views[v] = base;
    continue;
  }
  const url = await generateNanoBananaView(base, v, productName);
  result.views[v] = url;
  console.log(`[GST2-4VIEW] ${v}: ${url}`);
}

const outJson = path.join(outDir, "master4_urls.json");
fs.writeFileSync(outJson, JSON.stringify(result, null, 2), "utf-8");
console.log(`[GST2-4VIEW] saved: ${outJson}`);
