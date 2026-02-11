/**
 * GCS Client (Local Proxy)
 * 브라우저에서 직접 GCS에 올리는 대신, 로컬 프록시 서버(Port 8888)를 통해 업로드하고
 * Private 버킷이라도 접근 가능한 Signed URL을 받아옵니다.
 */
export async function uploadDataUriToGcs(dataUri: string): Promise<string> {
    try {
        const res = await fetch("/api/gcs/uploadBase64", {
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
        throw e;
    }
}
