import * as fal from "@fal-ai/serverless-client";

const uploadViaFalStorage = async (dataUri: string): Promise<string> => {
    const key = process.env.FAL_KEY || process.env.VITE_FAL_KEY;
    if (!key) throw new Error("FAL key missing for fallback upload");
    fal.config({ credentials: key });
    const resp = await fetch(dataUri);
    const blob = await resp.blob();
    return await fal.storage.upload(blob);
};

/**
 * GCS Client (Local Proxy)
 * 브라우저에서 직접 GCS에 올리는 대신, 로컬 프록시 서버(Port 8888)를 통해 업로드하고
 * Private 버킷이라도 접근 가능한 Signed URL을 받아옵니다.
 */
export async function uploadDataUriToGcs(dataUri: string): Promise<string> {
    try {
        const base =
            typeof window === "undefined"
                ? (process.env.GCS_PROXY_BASE || "http://localhost:8888")
                : "";
        const url = `${base}/api/gcs/uploadBase64`;
        const res = await fetch(url, {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({ dataUri }),
        });

        if (!res.ok) {
            throw new Error(`GCS uploadBase64 failed: ${res.status} ${res.statusText}`);
        }

        const json = await res.json();
        if (!json?.signedUrl) {
            console.error("[GCS] Invalid response:", json);
            throw new Error("GCS uploadBase64 missing signedUrl");
        }

        return json.signedUrl as string;
    } catch (e: any) {
        console.error("[GCS] uploadDataUriToGcs error:", e.message);
        if (typeof window === "undefined") {
            try {
                const falUrl = await uploadViaFalStorage(dataUri);
                console.log("[GCS] Node fallback -> FAL storage upload success");
                return falUrl;
            } catch (fe: any) {
                console.error("[GCS] Node fallback upload failed:", fe?.message || fe);
            }
        }
        throw e;
    }
}
