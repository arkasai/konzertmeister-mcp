// Runs MCP Inspector against the built server, backed by the mock API.
// Arguments are passed on to the Inspector, e.g. --cli --method tools/list
import { spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { createMockApi, MOCK_API_KEY } from "../mock/api.mjs";

const path = (relative) => fileURLToPath(new URL(relative, import.meta.url));

const api = createMockApi({ log: console.error }).listen(0, "127.0.0.1");
await once(api, "listening");

// These take precedence over .env, so a real API key is never used here.
const env = {
  KM_BASE_URL: `http://127.0.0.1:${api.address().port}`,
  KM_API_KEY: MOCK_API_KEY,
  KM_ENABLE_WRITE: "true",
};

// Mode flags are only recognized before all other Inspector options.
const args = process.argv.slice(2);
const mode = ["--cli", "--tui"].includes(args[0]) ? args.splice(0, 1) : [];

const inspector = spawn(
  process.execPath,
  [
    path("../node_modules/@modelcontextprotocol/inspector/clients/launcher/build/index.js"),
    ...mode,
    ...Object.entries(env).flatMap(([key, value]) => ["-e", `${key}=${value}`]),
    ...args,
    process.execPath,
    path("../dist/index.js"),
  ],
  { stdio: "inherit" },
);

for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => inspector.kill(signal));
const [code] = await once(inspector, "exit");
api.close();
api.closeAllConnections();
process.exitCode = code ?? 0;
