import { existsSync, readFileSync, realpathSync, unlinkSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { HOST_NAME } from "./extension/shared.mjs";
import {
  chromeManifest,
  browserNames, browserTarget,
  extensionPlan,
  linuxNativeManifestDir,
  runtimePlanPosix,
  safePath,
  skillPlan,
  skillTargets,
  uninstallFiles,
} from "./install-checks.mjs";

try {
  if (process.platform !== "linux") throw new Error("This uninstaller is Linux-only");
  const browser = browserTarget();
  const source = dirname(fileURLToPath(import.meta.url));
  const home = realpathSync(homedir());
  const root = safePath(home, ".chrome-agent-bridge");
  const app = safePath(root, "app");
  const extLocal = safePath(root, "extension");
  const manifestDir = linuxNativeManifestDir(home, process.env, browser);
  const manifestName = `${HOST_NAME}.json`;
  const manifestPath = safePath(manifestDir, manifestName);
  const launcherPath = join(app, "host", "host.sh");
  const expected = chromeManifest(JSON.parse(readFileSync(join(source, "extension", "manifest.json"), "utf8")), launcherPath);

  if (existsSync(manifestPath)) {
    const existing = JSON.parse(readFileSync(manifestPath, "utf8"));
    if (JSON.stringify(existing) !== JSON.stringify(expected)) {
      throw new Error(`Existing Chrome Native Messaging manifest is modified or belongs to another installation: ${manifestPath}`);
    }
  }

  if (browserNames.some((other) => other !== browser && existsSync(join(linuxNativeManifestDir(home, process.env, other), manifestName)))) {
    if (existsSync(manifestPath)) unlinkSync(manifestPath);
    console.log("Shared runtime retained for another browser");
    process.exit(0);
  }
  const credentials = safePath(root, "bridge.json");
  let pid;
  try { pid = JSON.parse(readFileSync(credentials, "utf8")).pid; } catch {}
  if (Number.isSafeInteger(pid) && pid > 0) {
    try { process.kill(pid, 0); } catch (error) { if (error.code !== "ESRCH") throw error; pid = null; }
    if (pid) throw new Error("Disable or remove the extension in Chrome before uninstalling its Native Host");
    try { unlinkSync(credentials); } catch {}
  }

  if (existsSync(manifestPath)) unlinkSync(safePath(manifestDir, manifestName));
  const retained = uninstallFiles(app, runtimePlanPosix);
  if (existsSync(extLocal)) retained.push(...uninstallFiles(extLocal, extensionPlan));
  for (const target of skillTargets(home)) retained.push(...uninstallFiles(target, skillPlan));
  for (const file of retained) console.log(`Preserved modified file: ${file}`);
  console.log(`Uninstalled ChromeHelm Linux (${browser}) registration and unchanged owned files. Chrome profiles and other files were not touched.`);
} catch (error) {
  console.error(`[uninstall] ${error.message}`);
  process.exitCode = 1;
}
