import { readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { EXTENSION_ID, HOST_NAME, VERSION } from "./extension/shared.mjs";
import { checkInstall, chromeManifest, findChrome, installFiles, regDefault, registryKey, runtimePlan, skillPlan, skillTargets,
  updateRegistry, verifyRegistration, wrapNode } from "./install-checks.mjs";

try {
  if (process.platform !== "win32" || Number(process.versions.node.split(".")[0]) < 18) throw new Error("Windows with Node.js 18+ is required");
  const source = dirname(fileURLToPath(import.meta.url));
  const home = realpathSync(homedir());
  const app = join(home, ".chrome-agent-bridge", "app");
  const manifestName = `${HOST_NAME}.json`;
  const manifestPath = join(app, manifestName);
  const expected = chromeManifest(JSON.parse(readFileSync(join(source, "extension", "manifest.json"), "utf8")), join(app, "host", "host.cmd"));
  const host = runtimePlan.map((file) => [file, file.endsWith(".cmd")
    ? wrapNode(readFileSync(join(source, file), "utf8"), realpathSync(process.execPath)) : readFileSync(join(source, file))]);
  host.push([manifestName, Buffer.from(`${JSON.stringify(expected, null, 2)}\n`, "utf8")]);
  const skills = skillPlan.map((file) => [file, readFileSync(join(source, "skill", file))]);
  verifyRegistration(regDefault(), manifestPath);
  checkInstall(app, host);
  const targets = skillTargets(home);
  for (const target of targets) checkInstall(target, skills);
  installFiles(app, host);
  for (const target of targets) installFiles(target, skills);
  updateRegistry("add", registryKey, "/ve", "/t", "REG_SZ", "/d", manifestPath, "/f");
  const registered = regDefault();
  if (!registered) throw new Error("Chrome Native Messaging registry readback did not find the new entry");
  verifyRegistration(registered, manifestPath);
  console.log(`Chrome Agent Bridge ${VERSION}: HKCU registered, Chrome extension ${EXTENSION_ID}`);
  console.log(`Native Host: ${manifestPath}`);
  for (const target of targets) console.log(`Skill: ${target}`);
  console.log(`Chrome: ${findChrome() || "not found at standard paths"}`);
  console.log(`Manual Chrome step: chrome://extensions → Developer mode → Load unpacked → ${join(source, "extension")}`);
  console.log("Optional Chrome startup flag for the debugger banner (not applied): --silent-debugger-extension-api");
} catch (error) { console.error(`[install] ${error.message}`); process.exitCode = 1; }
