import path from "path";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, ".", "");

  return {
    server: {
      port: 9999,
      strictPort: true,   // 중요: 또 튀는거 방지 (사용중이면 에러)
      host: "0.0.0.0",
      open: true,
      proxy: {
        "/api": {
          target: "http://localhost:8888",
          changeOrigin: true,
        },
        "/api/vertex": {
          target: "https://us-central1-aiplatform.googleapis.com",
          changeOrigin: true,
          rewrite: (p) => p.replace(/^\/api\/vertex/, "/v1"),
        },
      },
    },

    plugins: [
      react(),
      {
        name: "terminal-log-endpoint",
        configureServer(server) {
          server.middlewares.use("/__log", (req, res, next) => {
            if (req.method !== "POST") return next();
            let body = "";
            req.on("data", (c) => (body += c));
            req.on("end", () => {
              try {
                const payload = JSON.parse(body || "{}");
                const level = payload.level || "log";
                const msg = payload.message || "";
                const meta = payload.meta ? JSON.stringify(payload.meta) : "";
                const line = `[UI:${level}] ${msg}${meta ? " " + meta : ""}`;

                if (level === "error") console.error(line);
                else if (level === "warn") console.warn(line);
                else console.log(line);
              } catch {
                console.error("[UI:error] bad /__log payload", body);
              }
              res.statusCode = 204;
              res.end();
            });
          });
        },
      },
    ],

    define: {
      "process.env.API_KEY": JSON.stringify(env.GEMINI_API_KEY),
      "process.env.GEMINI_API_KEY": JSON.stringify(env.GEMINI_API_KEY),
    },

    resolve: {
      alias: {
        "@": path.resolve(__dirname, "src"),
      },
    },
    test: {
      globals: true,
      environment: "jsdom",
      setupFiles: "./src/setupTests.ts",
      include: ["src/**/*.{test,spec}.{ts,tsx,js,jsx}"],
      exclude: [
        "node_modules/**",
        "**/node_modules/**",
        "archive/**",
        "**/archive/**",
        "**/dist/**",
        "**/.{idea,git,cache,output,temp}/**",
      ],
    },
  };
});
