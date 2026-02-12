import React from "react";
import { useAppController } from "./hooks/useAppController";
import { AppWorkspace } from "./components/app/AppWorkspace";
import { enforceRunIsolation } from "./bootstrap/runGuard";
import { forceDeleteLegacyIndexedDb, purgeAllV68 } from "./storage/runStorage";

export default function App() {
  const controller = useAppController();

  React.useEffect(() => {
    enforceRunIsolation(controller.pipeline.project.runId);
  }, [controller.pipeline.project.runId]);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const isProd =
      (typeof process !== "undefined" ? process.env?.NODE_ENV : "development") === "production";
    if (isProd) return;

    (window as any).__V68_RESET__ = () => {
      purgeAllV68();
      forceDeleteLegacyIndexedDb();
      try {
        if (typeof indexedDB !== "undefined") {
          indexedDB.deleteDatabase("V68_CACHE_DB");
        }
      } catch {
        // ignore
      }
      console.warn("V68 FULL RESET");
    };

    return () => {
      delete (window as any).__V68_RESET__;
    };
  }, []);

  return <AppWorkspace controller={controller} />;
}
