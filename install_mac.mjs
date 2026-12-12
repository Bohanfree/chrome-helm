import { randomUUID } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { EXTENSION_ID, HOST_NAME, VERSION } from "./extension/shared.mjs";
import { browserTarget, checkInstall, chromeManifest, extensionPlan, findChromeMac, installFiles, macNativeManifestDir,
  runtimePlanMac, safePath, skillPlan, skillTargets, wrapPosixNode } from "./install-checks.mjs";

function writeManifestAtomic(dir, filename, data) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const target = safePath(dir, filename);
  const temporary = `${target}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temporary, data, { flag: "wx", mode: 0o600 });
    chmodSync(temporary, 0o600);
    renameSync(temporary, target);
  } finally { try { unlinkSync(temporary); } catch {} }
  return target;
}

try {
  if (process.platform !== "darwin" || Number(process.versions.node.split(".")[0]) < 18) {
    throw new Error("macOS with Node.js 18+ is required");
  }
  const source = dirname(fileURLToPath(import.meta.url));
  const home = realpathSync(homedir());
  const root = join(home, ".chrome-agent-bridge");
  const app = join(root, "app");
  const extLocal = join(root, "extension");
  const manifestDir = macNativeManifestDir(home, browserTarget());
  const manifestName = `${HOST_NAME}.json`;
  const manifestPath = safePath(manifestDir, manifestName);
  const launcherPath = join(app, "host", "host.sh");
  const expected = chromeManifest(JSON.parse(readFileSync(join(source, "extension", "manifest.json"), "utf8")), launcherPath);
  const manifestBytes = Buffer.from(`${JSON.stringify(expected, null, 2)}\n`, "utf8");

  if (existsSync(manifestPath)) {
    const existingBytes = readFileSync(manifestPath);
    let matches = existingBytes.equals(manifestBytes);
    if (!matches) {
      try {
        const existing = JSON.parse(existingBytes.toString("utf8"));
        matches = JSON.stringify(existing) === JSON.stringify(expected);
      } catch {}
    }
    if (!matches) {
      throw new Error(`Existing Chrome Native Messaging manifest is modified or belongs to another installation: ${manifestPath}`);
    }
  }

  const host = runtimePlanMac.map((file) => [file, file.endsWith(".sh")
    ? wrapPosixNode(readFileSync(join(source, file), "utf8"), realpathSync(process.execPath))
    : readFileSync(join(source, file))]);
  const extensionFiles = extensionPlan.map((file) => [file, readFileSync(join(source, "extension", file))]);
  const skills = skillPlan.map((file) => [file, readFileSync(join(source, "skill", file))]);

  checkInstall(app, host);
  checkInstall(extLocal, extensionFiles);
  const targets = skillTargets(home);
  for (const target of targets) checkInstall(target, skills);

  installFiles(app, host);
  installFiles(extLocal, extensionFiles);
  for (const target of targets) installFiles(target, skills);

  const written = writeManifestAtomic(manifestDir, manifestName, manifestBytes);
  const readback = JSON.parse(readFileSync(written, "utf8"));
  if (readback.name !== expected.name || readback.path !== expected.path) {
    throw new Error("Chrome Native Messaging manifest readback mismatch");
  }

  console.log(`Chrome Agent Bridge ${VERSION}: macOS Native Messaging registered, Chrome extension ${EXTENSION_ID}`);
  console.log(`Native Host Manifest: ${written}`);
  console.log(`Launcher: ${launcherPath}`);
  console.log(`Local Extension Copy: ${extLocal}`);
  for (const target of targets) console.log(`Skill: ${target}`);
  console.log(`Chrome: ${findChromeMac(home) || "not found at standard paths"}`);
  console.log(`Manual Chrome step: chrome://extensions → Developer mode → Load unpacked → ${extLocal}`);
  console.log("Optional Chrome startup flag for the debugger banner (not applied): --silent-debugger-extension-api");
} catch (error) { console.error(`[install] ${error.message}`); process.exitCode = 1; }
