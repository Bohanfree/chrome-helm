import assert from "node:assert/strict";
import { test } from "node:test";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { HOST_NAME } from "../extension/shared.mjs";
import { estimateTokens, parseBenchRefs, runLocalBenchmark, startBenchServer } from "../tools/bench-local.mjs";
import { isolatedTemp } from "../tools/probe-native.mjs";

const installLinux = fileURLToPath(new URL("../install_linux.mjs", import.meta.url));
const uninstallLinux = fileURLToPath(new URL("../uninstall_linux.mjs", import.meta.url));
const verifyInstalled = fileURLToPath(new URL("../tools/verify-installed.mjs", import.meta.url));

async function runNode(script, args, env) {
  const child = spawn(process.execPath, [script, ...args], { env, windowsHide: true });
  let stdout = "", stderr = "";
  child.stdout.setEncoding("utf8").on("data", (d) => { stdout += d; });
  child.stderr.setEncoding("utf8").on("data", (d) => { stderr += d; });
  const [exit] = await once(child, "close");
  return { exit, stdout, stderr };
}

test("Linux install, verify-installed, and clean uninstall round-trip in isolated HOME", { skip: process.platform !== "linux" ? "Linux-only test" : false, timeout: 15_000 }, async (t) => {
  for (const [args, browser] of [[[], "google-chrome"], [["--chromium"], "chromium"]]) {
    const temp = isolatedTemp(`chrome-helm-linux-${browser}-`);
    t.after(temp.cleanup);
    const env = { ...process.env, HOME: temp.directory, XDG_CONFIG_HOME: "" };

    const inst = await runNode(installLinux, args, env);
    assert.equal(inst.exit, 0, inst.stderr);
    assert.match(inst.stdout, new RegExp(`Linux \\(${browser}\\) Native Messaging registered`));

    const manifestPath = join(temp.directory, ".config", browser, "NativeMessagingHosts", `${HOST_NAME}.json`);
    assert.equal(existsSync(manifestPath), true);
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    assert.equal(manifest.path, join(temp.directory, ".chrome-agent-bridge", "app", "host", "host.sh"));

    const verify = await runNode(verifyInstalled, args, env);
    assert.equal(verify.exit, 0, verify.stderr);
    assert.match(verify.stdout, new RegExp(`PASS: Linux \\(${browser}\\) NativeMessagingHosts`));

    const uninst = await runNode(uninstallLinux, args, env);
    assert.equal(uninst.exit, 0, uninst.stderr);
    assert.equal(existsSync(manifestPath), false);
    assert.equal(existsSync(join(temp.directory, ".chrome-agent-bridge", "app", "host", "host.sh")), false);
  }
});

test("offline benchmark server, ref parser, and end-to-end runner produce verified token and silent metrics", async () => {
  const srv = await startBenchServer();
  try {
    const res = await fetch(`${srv.baseUrl}/form?nonce=unit1`);
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /Service Ticket Submission/);
  } finally {
    await srv.close();
  }

  const sampleSnapshot = [
    "# ChromeHelm Local Benchmark Form",
    "URL: http://127.0.0.1:12345/form?nonce=abc",
    "---",
    "H1 Service Ticket Submission / 工单提交",
    "@1 input Customer Name",
    "@2 input Work Email",
    "@3 textarea Issue Summary",
    "@4 input Confirm submission",
    "@5 button Submit Ticket / 提交工单",
  ].join("\n");
  assert.deepEqual(parseBenchRefs(sampleSnapshot), {
    name: "@1",
    email: "@2",
    notes: "@3",
    agree: "@4",
    submit: "@5",
  });
  assert.equal(estimateTokens("abcd"), 1);
  assert.equal(estimateTokens("abcde"), 2);

  // Run full runLocalBenchmark against a simulated bridge hitting the real local HTTP server
  let activeTabs = [{ tabId: 100, active: true, url: "https://example.com/" }];
  let currentUrl = "";
  let formState = {};
  let receiptHtml = "";
  let nextTabId = 200;

  const mockBridge = {
    async health() { return { ok: true, bridgeVersion: "1.1.1", port: 19333 }; },
    async status() { return { bridgeVersion: "1.1.1", ownership: "agent" }; },
    async listTabs() { return { selectedTabId: 100, tabs: [...activeTabs] }; },
    async enterWorkspace(name, opts) { return { workspaceId: `agent-${name}`, mode: opts.mode }; },
    async openTab(url) {
      currentUrl = url;
      formState = { nonce: new URL(url).searchParams.get("nonce") || "", agree: "" };
      const res = await fetch(url);
      assert.equal(res.status, 200);
      const tabId = ++nextTabId;
      activeTabs.push({ tabId, active: false, url });
      return { tabId, loaded: true };
    },
    async viewportSnapshot() {
      if (receiptHtml) {
        const plain = receiptHtml.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
        return `# Submission Confirmed\nURL: ${currentUrl}\n---\n${plain}`;
      }
      return sampleSnapshot;
    },
    async fill(ref, value) {
      if (ref === "@1") formState.name = value;
      if (ref === "@2") formState.email = value;
      if (ref === "@3") formState.notes = value;
      return { filled: true };
    },
    async scroll() { return { sy: 160 }; },
    async click(ref) {
      if (ref === "@4") formState.agree = "yes";
      if (ref === "@5") {
        const submitUrl = new URL("/submit", currentUrl).href;
        const body = new URLSearchParams(formState).toString();
        const res = await fetch(submitUrl, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body,
        });
        receiptHtml = await res.text();
        currentUrl = submitUrl;
      }
      return { dispatched: true };
    },
    async waitForLoad() { return { loaded: true }; },
    async waitFor() { return { found: Boolean(receiptHtml) }; },
    async complete() {
      activeTabs = activeTabs.filter((t) => t.tabId === 100);
      receiptHtml = "";
      return { ok: true, removed: true };
    },
    async __autoCleanup() {},
    async sleep() {},
  };

  const report = await runLocalBenchmark(mockBridge, { rounds: 2, mode: "window" });
  assert.equal(report.passedRounds, 2);
  assert.equal(report.summary.focusChanges, 0);
  assert.equal(report.summary.leftoverTabs, 0);
  assert.equal(report.summary.snapshotsPerTask, 2);
  assert.ok(report.summary.totalTaskTokensMedian > 0);
});
