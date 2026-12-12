import { readFileSync, realpathSync, unlinkSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { HOST_NAME } from "./extension/shared.mjs";
import { regDefault, browserRegistry, browserTarget, browserNames, extensionPlan, runtimePlan, skillPlan, skillTargets, uninstallFiles, updateRegistry, verifyRegistration } from "./install-checks.mjs";

try {
  if (process.platform !== "win32") throw new Error("This uninstaller is Windows-only");
  const home = realpathSync(homedir());
  const root = join(home, ".chrome-agent-bridge");
  const app = join(root, "app");
  const manifestName = `${HOST_NAME}.json`;
  const browser = browserTarget();
  const registered = regDefault(browser);
  verifyRegistration(registered, join(app, manifestName));
  const shared = browserNames.some((other) => other !== browser && regDefault(other)?.toLowerCase() === join(app, manifestName).toLowerCase());
  if (shared) {
    if (registered) updateRegistry("delete", browserRegistry(browser), "/ve", "/f");
    console.log("Shared runtime retained for another browser");
    process.exit(0);
  }
  const credentials = join(root, "bridge.json");
  let pid;
  try { pid = JSON.parse(readFileSync(credentials, "utf8")).pid; } catch {}
  if (Number.isSafeInteger(pid) && pid > 0) {
    try { process.kill(pid, 0); } catch (error) { if (error.code !== "ESRCH") throw error; pid = null; }
    if (pid) throw new Error("Disable or remove the extension in Chrome before uninstalling its Native Host");
    try { unlinkSync(credentials); } catch {}
  }
  if (registered) updateRegistry("delete", browserRegistry(browser), "/ve", "/f");
  const retained = uninstallFiles(app, [...runtimePlan, manifestName]);
  retained.push(...uninstallFiles(join(root, "extension"), extensionPlan));
  for (const target of skillTargets(home)) retained.push(...uninstallFiles(target, skillPlan));
  for (const file of retained) console.log(`Preserved modified file: ${file}`);
  console.log("Uninstalled Chrome Agent Bridge registration and unchanged owned files. Chrome profiles and other files were not touched.");
} catch (error) { console.error(`[uninstall] ${error.message}`); process.exitCode = 1; }
