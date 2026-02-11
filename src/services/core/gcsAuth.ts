// services/core/gcsAuth.ts
import * as jose from "jose";

// GCS Scope
const SCOPES = ["https://www.googleapis.com/auth/devstorage.read_write"];

/**
 * Generates an OAuth2 Access Token using Service Account Key (Client-Side)
 * @param serviceAccountJson The parsed JSON content of the service account key
 */
export const getGcsAccessToken = async (serviceAccountJson: any): Promise<string> => {
    try {
        const privateKey = await jose.importPKCS8(serviceAccountJson.private_key, "RS256");

        const jwt = await new jose.SignJWT({
            scope: SCOPES.join(" ")
        })
            .setProtectedHeader({ alg: "RS256" })
            .setIssuer(serviceAccountJson.client_email)
            .setAudience(serviceAccountJson.token_uri)
            .setExpirationTime("1h")
            .setIssuedAt()
            .sign(privateKey);

        // Exchange JWT for Access Token
        const response = await fetch(serviceAccountJson.token_uri, {
            method: "POST",
            headers: {
                "Content-Type": "application/x-www-form-urlencoded"
            },
            body: new URLSearchParams({
                grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
                assertion: jwt
            })
        });

        if (!response.ok) {
            throw new Error(`Token exchange failed: ${response.statusText}`);
        }

        const data = await response.json();
        return data.access_token;

    } catch (e) {
        console.error("GCS Auth Failed:", e);
        throw e;
    }
};
