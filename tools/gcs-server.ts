import dotenv from "dotenv";
dotenv.config({ path: ".env.local", override: true });

console.log("[env] GOOGLE_APPLICATION_CREDENTIALS", process.env.GOOGLE_APPLICATION_CREDENTIALS);

import express, { Request, Response } from "express";
import cors from "cors";
import { Storage } from "@google-cloud/storage";
import crypto from "crypto";
import * as fal from "@fal-ai/serverless-client";
import { GoogleGenerativeAI } from "@google/generative-ai";

const PORT = Number(process.env.PORT || 8888);
const BUCKET = process.env.GCS_BUCKET || "v68v2";

const FAL_KEY = process.env.FAL_KEY || process.env.VITE_FAL_KEY || "";
const GOOGLE_KEY = process.env.GOOGLE_API_KEY || process.env.VITE_GOOGLE_API_KEY || "";

if (FAL_KEY) fal.config({ credentials: FAL_KEY });
const genAI = GOOGLE_KEY ? new GoogleGenerativeAI(GOOGLE_KEY) : null;

// 윈도우에서도 편하게 쓰려고 둘 다 허용
const keyFilename =
    process.env.GOOGLE_APPLICATION_CREDENTIALS ||
    process.env.GCS_KEYFILE ||
    undefined;

const storage = new Storage(keyFilename ? { keyFilename } : undefined);
const bucket = storage.bucket(BUCKET);

const app = express();
app.use(cors({ origin: "http://localhost:9999", credentials: true }));
app.use(express.json({ limit: "30mb" }));

function dataUriToBuffer(dataUri: string) {
    const m = /^data:(.+?);base64,(.+)$/.exec(dataUri);
    if (!m) throw new Error("Invalid dataUri");
    const mime = m[1];
    const b64 = m[2];
    return { mime, buf: Buffer.from(b64, "base64") };
}

function sha1(buf: Buffer) {
    return crypto.createHash("sha1").update(buf).digest("hex");
}

app.post("/api/gcs/uploadBase64", async (req: Request, res: Response) => {
    try {
        const { dataUri, objectPath } = req.body as {
            dataUri: string;
            objectPath?: string;
        };

        if (!dataUri) return res.status(400).json({ error: "missing dataUri" });

        const { mime, buf } = dataUriToBuffer(dataUri);

        // ✅ 1) 강제 검증
        if (!buf || buf.length < 32) {
            return res.status(400).json({
                error: "EMPTY_OR_TOO_SMALL_IMAGE",
                bytes: buf?.length ?? 0,
                mime,
            });
        }

        // ✅ 2) 해시는 buf 기반
        const key = sha1(buf); // <- 절대 "" 넣지마
        const ext = mime.includes("png") ? "png" : "jpg";
        const path = objectPath || `uploads/${key}.${ext}`;

        const file = bucket.file(path);

        // 업로드
        await file.save(buf, {
            resumable: false,
            contentType: mime,
            metadata: { cacheControl: "public, max-age=31536000" },
        });

        // 버킷이 private라도 UI에서 볼 수 있게 signed URL 발급
        const [signedUrl] = await file.getSignedUrl({
            version: "v4",
            action: "read",
            expires: Date.now() + 1000 * 60 * 60 * 24 * 7, // 7일
        });

        return res.json({
            bucket: BUCKET,
            path,
            gsUri: `gs://${BUCKET}/${path}`,
            signedUrl,
        });
    } catch (e: any) {
        console.error("[gcs-server] uploadBase64 failed:", e?.message || e);
        return res.status(500).json({ error: String(e?.message || e) });
    }
});


app.post("/api/gcs/mirrorUrl", async (req: Request, res: Response) => {
  try {
    const { url, objectPath } = req.body as { url: string; objectPath?: string };
    if (!url || typeof url !== "string") return res.status(400).json({ error: "missing url" });

    const r = await fetch(url);
    if (!r.ok) return res.status(400).json({ error: `fetch failed: ${r.status}` });

    const buf = Buffer.from(await r.arrayBuffer());
    const ct = r.headers.get("content-type") || "image/png";

    if (!buf || buf.length < 32) {
      return res.status(400).json({ error: "EMPTY_OR_TOO_SMALL_IMAGE", bytes: buf?.length ?? 0, ct });
    }

    const key = sha1(buf);
    const ext = ct.includes("png") ? "png" : "jpg";
    const path = objectPath || `mirrors/${key}.${ext}`;

    const file = bucket.file(path);
    await file.save(buf, {
      resumable: false,
      contentType: ct,
      metadata: { cacheControl: "public, max-age=31536000" },
    });

    const [signedUrl] = await file.getSignedUrl({
      version: "v4",
      action: "read",
      expires: Date.now() + 1000 * 60 * 60 * 24 * 7,
    });

    return res.json({ signedUrl, path, contentType: ct });
  } catch (e: any) {
    console.error("[gcs-server] mirrorUrl failed:", e?.message || e);
    return res.status(500).json({ error: String(e?.message || e) });
  }
});

app.post("/api/fal/submit", async (req, res) => {
    try {
        if (!FAL_KEY) return res.status(500).json({ error: "Missing FAL_KEY" });
        const { modelId, input, logs } = req.body || {};
        if (!modelId) return res.status(400).json({ error: "missing modelId" });

        const queued: any = await fal.queue.submit(modelId, { input });

        // logs 옵션 반영
        if (logs && queued?.status_url && !queued.status_url.includes("logs=1")) {
            queued.status_url += (queued.status_url.includes("?") ? "&" : "?") + "logs=1";
        }
        res.json(queued);
    } catch (e: any) {
        res.status(500).json({ error: String(e?.message || e) });
    }
});

app.get("/api/fal/health", (req, res) => {
    res.json({ ok: !!FAL_KEY });
});

app.get("/api/fal/status", async (req, res) => {
    try {
        if (!FAL_KEY) return res.status(500).json({ error: "Missing FAL_KEY" });
        const url = String(req.query.url || "");
        if (!url.includes("queue.fal.run")) return res.status(400).json({ error: "bad url" });

        const r = await fetch(url, { headers: { Authorization: `Key ${FAL_KEY}` } });
        const text = await r.text();
        res.status(r.status).send(text);
    } catch (e: any) {
        res.status(500).json({ error: String(e?.message || e) });
    }
});

app.get("/api/fal/result", async (req, res) => {
    try {
        const url = String(req.query.url || "");
        if (!url.includes("queue.fal.run")) return res.status(400).json({ error: "bad url" });

        const r = await fetch(url);
        const text = await r.text();
        res.status(r.status).send(text);
    } catch (e: any) {
        res.status(500).json({ error: String(e?.message || e) });
    }
});

app.post("/api/gemini/generateContent", async (req, res) => {
    try {
        if (!genAI) return res.status(500).json({ error: "Missing GOOGLE_API_KEY" });

        const { model, generationConfig, contents } = req.body || {};
        if (!model) return res.status(400).json({ error: "missing model" });
        if (typeof model === "string" && /gemini-1\.5/i.test(model)) {
            return res.status(400).json({ error: "DEPRECATED_MODEL_BLOCKED", model });
        }

        const m = (genAI as any).getGenerativeModel({ model, generationConfig });
        const result = await m.generateContent(contents);

        res.json({
            text: result?.response?.text?.() ?? "",
        });
    } catch (e: any) {
        res.status(500).json({ error: String(e?.message || e) });
    }
});

app.listen(PORT, () => {
    console.log(`[gcs-server] listening on http://localhost:${PORT} (bucket=${BUCKET})`);
});
