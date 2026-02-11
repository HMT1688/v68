import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, "..");

// Workaround for Windows AV/Policy blocking `node_modules/esbuild/*.exe` spawn (EPERM).
// If a bundled binary exists under `tools/`, force esbuild-js to use it.
const esbuildBin =
  process.platform === "win32"
    ? path.join(repoRoot, "tools", "esbuild.exe")
    : path.join(repoRoot, "tools", "esbuild");

if (fs.existsSync(esbuildBin)) {
  process.env.ESBUILD_BINARY_PATH = esbuildBin;
}

const argv = process.argv.slice(2);
if (argv.length === 0) {
  // eslint-disable-next-line no-console
  console.error(
    "Usage: node tools/run-with-esbuild.mjs <cmd> [...args]\n" +
      "Example: node tools/run-with-esbuild.mjs vite build"
  );
  process.exit(1);
}

const [cmd, ...args] = argv;

const child = spawn(cmd, args, {
  cwd: repoRoot,
  env: process.env,
  stdio: "inherit",
  shell: true,
});

child.on("exit", (code) => process.exit(code ?? 1));
child.on("error", () => process.exit(1));

