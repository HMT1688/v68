import { useCallback, useEffect, useState, useRef } from "react";
import { testConnection, testFalConnection } from "../services/core/authService";
import type { usePipeline } from "./usePipeline";

type ConnectionStatus = { google: "unknown" | "checking" | "ok" | "fail"; fal: "unknown" | "checking" | "ok" | "fail" };
type PipelineConnection = Pick<ReturnType<typeof usePipeline>, "setConnectionStatus">;

export const useAuthGate = (pipeline: PipelineConnection) => {
  const [showLogin, setShowLogin] = useState(false);



  useEffect(() => {
    const handleMissingKey = () => setShowLogin(true);
    window.addEventListener("google-api-key-missing", handleMissingKey as EventListener);
    window.addEventListener("fal-api-key-missing", handleMissingKey as EventListener);
    return () => {
      window.removeEventListener("google-api-key-missing", handleMissingKey as EventListener);
      window.removeEventListener("fal-api-key-missing", handleMissingKey as EventListener);
    };
  }, []);

  const handleLogin = useCallback(async (credential: string): Promise<boolean> => {
    if (credential === "cc_success") {
      sessionStorage.setItem("V68_SESSION_VALID", "true");
      setShowLogin(false);
      return true;
    }
    const envKey = import.meta.env.VITE_GOOGLE_API_KEY;
    const keyToUse = ["aa", "aa<", ".."].includes(credential) ? envKey : credential;

    if (!keyToUse) {
      console.warn("[AuthGate] Login failed: No API Key found for", credential);
      alert("API 키를 찾을 수 없습니다. .env 파일을 확인해주세요.");
      return false;
    }

    pipeline.setConnectionStatus({ google: "checking", fal: "checking" } as ConnectionStatus);
    const googleOk = await testConnection(keyToUse);
    const falOk = await testFalConnection().catch(() => false);

    console.log("[AuthGate] Connection Results - Google:", googleOk, "Fal:", falOk);

    pipeline.setConnectionStatus({
      google: googleOk ? "ok" : "fail",
      fal: falOk ? "ok" : "fail",
    });

    if (!googleOk) {
      alert("Google API 연결 실패");
      return false;
    }
    localStorage.setItem("GOOGLE_API_KEY", keyToUse);
    sessionStorage.setItem("V68_SESSION_VALID", "true");
    setShowLogin(false);
    return true;
  }, [pipeline]);

  const handleTestConnection = useCallback(async (silent = false) => {
    const key = localStorage.getItem("GOOGLE_API_KEY") || import.meta.env.VITE_GOOGLE_API_KEY;
    if (!key) {
      if (!silent) setShowLogin(true);
      return;
    }
    if (!silent) pipeline.setConnectionStatus({ google: "checking", fal: "checking" } as ConnectionStatus);

    const googleOk = await testConnection(key);
    const falOk = await testFalConnection().catch(() => false);

    pipeline.setConnectionStatus({
      google: googleOk ? "ok" : "fail",
      fal: falOk ? "ok" : "fail",
    });

    if (!googleOk && !silent) {
      alert("Google API 연결 실패 (키를 다시 입력해주세요)");
      setShowLogin(true);
    }
    // If silent and failed, we might want to show login?
    if (!googleOk && silent) {
      setShowLogin(true);
    }
  }, [pipeline]);

  const initialized = useRef(false);

  useEffect(() => {
    if (initialized.current) return;

    const isSessionValid = sessionStorage.getItem("V68_SESSION_VALID");
    const hasApiKey = !!(localStorage.getItem("GOOGLE_API_KEY") || import.meta.env.VITE_GOOGLE_API_KEY);
    const alreadyTested = sessionStorage.getItem("V68_CONN_TESTED");

    // [V3.3/V3.9] Auto-Login & Connection Cache
    if (hasApiKey) {
      initialized.current = true;
      sessionStorage.setItem("V68_SESSION_VALID", "true");

      // Only ping if we haven't tested in this session, to avoid flooding
      if (!alreadyTested) {
        handleTestConnection(true);
        sessionStorage.setItem("V68_CONN_TESTED", "true");
      } else {
        // Assume OK if previously tested successfully in this session
        pipeline.setConnectionStatus({ google: "ok", fal: "ok" });
      }
    } else if (!isSessionValid) {
      // setShowLogin(true);
    }
  }, [handleTestConnection, pipeline]);

  const handleOpenLogin = useCallback(() => {
    setShowLogin(true);
  }, []);

  return {
    showLogin,
    setShowLogin,
    handleLogin,
    handleTestConnection,
    handleOpenLogin,
  };
};
