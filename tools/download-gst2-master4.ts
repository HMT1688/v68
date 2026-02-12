import fs from "fs";
import path from "path";

const p = path.join(process.cwd(), "runs", "gst2_master4", "master4_urls.json");
const data = JSON.parse(fs.readFileSync(p, "utf-8"));
const outDir = path.join(process.cwd(), "runs", "gst2_master4");

for (const [k, url] of Object.entries<any>(data.views || {})) {
  if (!url || typeof url !== "string") continue;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`download failed ${k}: ${res.status}`);
  const arr = Buffer.from(await res.arrayBuffer());
  const ext = url.includes(".png") ? "png" : "jpg";
  const fp = path.join(outDir, `${k}.${ext}`);
  fs.writeFileSync(fp, arr);
  console.log(`[GST2-4VIEW] downloaded ${k} -> ${fp}`);
}
