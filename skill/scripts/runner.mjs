import { readFileSync } from "node:fs";
import * as helpers from "./lib/helpers.mjs";

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
let stopping = false;
async function onSignal(exitCode) {
  if (stopping) return;
  stopping = true;
  const timer = setTimeout(() => process.exit(exitCode), 3000);
  try { await helpers.__autoCleanup(2900); }
  finally { clearTimeout(timer); process.exit(exitCode); }
}

process.on("SIGINT", () => void onSignal(130));
process.on("SIGTERM", () => void onSignal(143));

try {
  const chunks = [];
  if (!process.argv[2] || process.argv[2] === "-") for await (const chunk of process.stdin) chunks.push(chunk);
  const code = (chunks.length || !process.argv[2] || process.argv[2] === "-" ? Buffer.concat(chunks).toString("utf8") : readFileSync(process.argv[2], "utf8")).replace(/^\uFEFF/, "");
  if (!code.trim()) throw new Error("Pass a UTF-8 script via stdin or as a file path");
  const names = Object.keys(helpers).filter((key) => !key.startsWith("__"));
  const output = await new AsyncFunction(...names, code)(...names.map((key) => helpers[key]));
  if (output !== undefined) console.log(typeof output === "string" ? output : JSON.stringify(output, null, 2));
} catch (error) {
  if (!stopping) { console.error(`[chrome-browser] ${error?.message || error}`); process.exitCode = 1; }
} finally {
  if (!stopping) await helpers.__autoCleanup();
}
