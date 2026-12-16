import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { randomUUID } from "node:crypto";
import { request } from "node:http";

const file = join(homedir(), ".chrome-agent-bridge", "bridge.json");
const clientId = randomUUID();
const state = { connection: null, workspace: null, mode: null, tab: null, keep: false, used: false, released: false, closing: false,
  timer: null, pending: new Set(), snapshots: new Map() };

function credentials() {
  let data;
  try { data = JSON.parse(readFileSync(file, "utf8")); }
  catch { throw new Error("Chrome Agent Bridge not ready. Open Chrome and enable the unpacked extension in your regular profile."); }
  if (!Number.isInteger(data?.port) || data.port < 1 || data.port > 65535 || !/^[a-f\d]{64}$/.test(data?.token || "") ||
      (data.host && data.host !== "127.0.0.1")) throw new Error("Invalid local Chrome Agent Bridge credentials file");
  return data;
}

export function readBridgeInfo() {
  const { port, pid, bridgeVersion } = credentials();
  return { host: "127.0.0.1", port, pid, bridgeVersion };
}

function localRequest(connection, path, body, timeoutMs) {
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port: connection.port, path, method: body ? "POST" : "GET", agent: false,
      headers: { Authorization: `Bearer ${connection.token}`, ...(body ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) } : {}) } }, (res) => {
      let size = 0;
      const chunks = [];
      res.on("data", (part) => {
        size += part.length;
        if (size > 64 * 1024 * 1024) req.destroy(new Error("Chrome bridge response too large"));
        else chunks.push(part);
      });
      res.on("error", reject);
      res.on("end", () => {
        let data;
        try { data = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch {}
        resolve({ status: res.statusCode, data });
      });
    });
    const timer = setTimeout(() => req.destroy(new Error("Chrome bridge request timed out")), timeoutMs);
    req.on("close", () => clearTimeout(timer));
    req.on("error", reject);
    req.end(body);
  });
}

export async function health() {
  const result = await localRequest(credentials(), "/health", null, 3000);
  if (result.status !== 200 || !result.data?.ok) throw new Error(`Chrome bridge health failed (HTTP ${result.status})`);
  return result.data;
}

async function rpc(method, params = {}, timeoutMs = 52_000, retry = true) {
  const conn = state.connection ??= credentials();
  const body = JSON.stringify({ method, params: { ...params, clientId, leaseWorkspaceId: state.workspace } });
  let result;
  try { result = await localRequest(conn, "/rpc", body, timeoutMs); }
  catch (error) {
    if (error.code !== "ECONNREFUSED") throw error;
    state.connection = null;
    if (retry) return rpc(method, params, timeoutMs, false);
    throw new Error("Cannot connect to Chrome Agent Bridge; verify the extension is enabled in Chrome");
  }
  if (result.status === 401 && retry) { state.connection = null; return rpc(method, params, timeoutMs, false); }
  if (result.status !== 200 || !result.data?.ok) {
    const text = result.data?.error || `RPC ${method} failed (HTTP ${result.status})`;
    throw Object.assign(new Error(String(text).replaceAll(conn.token, "[redacted]")), { pausedByUser: result.data?.pausedByUser === true });
  }
  return result.data.result;
}

function enroll(call) {
  if (state.closing) throw new Error("Runner cleanup has already started");
  state.used = true;
  state.released = false;
  const pending = call();
  state.pending.add(pending);
  const remove = () => state.pending.delete(pending);
  void pending.then(remove, remove);
  state.timer ??= setInterval(() => void rpc("runner.heartbeat", {}, 3000).catch(() => {}), 30_000).unref();
  return pending;
}

const page = (action, args = {}) => rpc(`page.${action}`, { tabId: state.tab, ...args });
const list = (value, fallback = state.tab) => Array.isArray(value) ? value : [value ?? fallback];
const keyFor = (value) => String(value || "").startsWith("agent-") ? { uuid: value } : { name: value };

export function status() { return rpc("status", { tabId: state.tab }); }
export function debugConsole(limit = 40) { return rpc("debug.console", { tabId: state.tab, limit }); }
export function listWorkspaces() { return rpc("workspace.list"); }
export function enterWorkspace(nameOrOpts = "Agent", opts = {}) {
  const args = typeof nameOrOpts === "string" ? { name: nameOrOpts, ...opts } : nameOrOpts;
  return enroll(async () => {
    if (args?.autoClose === false || args?.ephemeral === false) state.keep = true;
    const result = await rpc("workspace.enter", { ...args, ephemeral: !(args?.autoClose === false || args?.ephemeral === false) });
    state.workspace = result?.workspaceId ?? state.workspace;
    state.mode = result?.mode ?? args?.mode ?? "group";
    return result;
  });
}
export function keepWorkspace() {
  if (state.closing) throw new Error("Runner cleanup has already started");
  state.keep = true;
  const pending = rpc("workspace.keep", { workspaceId: state.workspace }, 3000);
  state.pending.add(pending);
  const remove = () => state.pending.delete(pending);
  void pending.then(remove, remove);
  return pending;
}
export async function complete({ workspaceId, keepWorkspace: keep = false } = {}) {
  const done = await rpc(workspaceId ? "workspace.complete" : "runner.release", { workspaceId, keepWorkspace: keep || state.keep });
  if (!workspaceId) { state.released = true; clearInterval(state.timer); state.timer = null; }
  if (!workspaceId || state.workspace === workspaceId) { state.workspace = null; state.mode = null; state.snapshots.clear(); }
  return done;
}
export async function __autoCleanup(timeoutMs = 4500) {
  if (state.closing) return;
  state.closing = true;
  clearInterval(state.timer);
  if (!state.used || (state.released && !state.pending.size)) return;
  const deadline = Date.now() + timeoutMs;
  let timer;
  try {
    await Promise.race([Promise.allSettled(state.pending), new Promise((resolve) => { timer = setTimeout(resolve, Math.max(0, timeoutMs - 1000)); })]);
  } finally { clearTimeout(timer); }
  await rpc("runner.release", { keepWorkspace: state.keep }, Math.max(100, deadline - Date.now())).catch(() => {});
}
export async function switchWorkspace(nameOrUuid) {
  const result = await rpc("workspace.switch", keyFor(nameOrUuid));
  state.workspace = result.workspaceId;
  state.mode = result.mode;
  return result;
}
export async function removeWorkspace(nameOrUuid) {
  const result = await rpc("workspace.remove", keyFor(nameOrUuid));
  if (state.workspace === result.removedUuid) { state.workspace = null; state.mode = null; }
  if (result.removed) state.snapshots.clear();
  return result;
}
export function listTabs(opts = {}) { return rpc("tab.list", opts); }
export function openTab(url = "about:blank", opts = {}) {
  return enroll(async () => {
    const workspaceId = opts.mode && opts.mode !== state.mode ? null : state.workspace;
    const result = await rpc("tab.open", { workspaceId, url, ...opts });
    if (result?.tabId != null) state.tab = result.tabId;
    if (result?.workspaceId) state.workspace = result.workspaceId;
    if (result?.mode) state.mode = result.mode;
    return result;
  });
}
export async function selectTab(tabId = state.tab, opts = {}) {
  const result = await rpc("tab.select", { ...opts, tabId });
  if (result?.tabId != null) state.tab = result.tabId;
  return result;
}
export async function closeTab(tabId = state.tab, opts = {}) {
  if (tabId == null) throw new Error("closeTab requires a tabId or selected tab");
  const result = await rpc("tab.close", { ...opts, tabId });
  if (result.closedTabId === state.tab) state.tab = null;
  for (const key of state.snapshots.keys()) if (key.startsWith(`${result.closedTabId}:`)) state.snapshots.delete(key);
  return result;
}
export function moveTabsToWorkspace(tabIds, workspace, opts = {}) { return rpc("tab.moveToWorkspace", { ...opts, tabIds: list(tabIds), workspace }); }
export function pinTab(tabIds, opts = {}) { return rpc("tab.pin", { ...opts, tabIds: list(tabIds), pinned: true }); }
export function unpinTab(tabIds, opts = {}) { return rpc("tab.pin", { ...opts, tabIds: list(tabIds), pinned: false }); }
export function unloadTabs(tabIds) { return rpc("tab.unload", { tabIds: list(tabIds) }); }
export function listFolders(opts = {}) { return rpc("folder.list", opts); }
export function createFolder(label, tabIds = [], opts = {}) { return rpc("folder.create", { ...opts, label, tabIds: list(tabIds) }); }
export function updateFolder(folderId, opts = {}) { return rpc("folder.update", { ...opts, folderId }); }
export function addTabsToFolder(folderId, tabIds, opts = {}) { return rpc("folder.addTabs", { ...opts, folderId, tabIds: list(tabIds) }); }
export function removeTabsFromFolder(tabIds, opts = {}) { return rpc("folder.removeTabs", { ...opts, tabIds: list(tabIds) }); }
export function moveFolderToWorkspace(folderId, workspace, opts = {}) { return rpc("folder.moveToWorkspace", { ...opts, folderId, workspace }); }
export function ungroupFolder(folderId, opts = {}) { return rpc("folder.ungroup", { ...opts, folderId }); }
export function deleteFolder(folderId) { return rpc("folder.delete", { folderId }); }
export function unloadFolder(folderId, opts = {}) { return rpc("folder.unload", { ...opts, folderId }); }
export async function listTabGroups(opts = {}) { return (await listFolders({ ...opts, workspace: opts.workspace ?? opts.space })).folders; }
export function createTabGroup(tabIds, opts = {}) { return createFolder(opts.label ?? opts.title ?? "New Group", tabIds, { ...opts, workspace: opts.workspace ?? opts.space }); }
export const updateTabGroup = updateFolder;
export const addTabsToGroup = addTabsToFolder;
export const removeTabsFromGroup = removeTabsFromFolder;
export const ungroupTabGroup = ungroupFolder;
export const closeTabGroup = deleteFolder;
export const unloadGroup = unloadFolder;

async function navigateAction(method, opts) {
  for (const key of state.snapshots.keys()) if (key.startsWith(`${opts.tabId ?? state.tab}:`)) state.snapshots.delete(key);
  return page(method, opts);
}
export function navigate(url, opts = {}) { return navigateAction("navigate", { ...opts, url }); }
export function back(opts = {}) { return navigateAction("back", opts); }
export function forward(opts = {}) { return navigateAction("forward", opts); }
export function reload(opts = {}) { return navigateAction("reload", opts); }
export function waitForLoad(timeoutOrOpts = 20_000, opts = {}) {
  const { timeoutMs = 20_000, waitUntil } = typeof timeoutOrOpts === "object" && timeoutOrOpts !== null
    ? timeoutOrOpts : { timeoutMs: timeoutOrOpts, ...opts };
  return page("waitForLoad", { timeoutMs, waitUntil });
}
export function pageInfo() { return page("info"); }
export function observe({ compact = true, viewportOnly = true, bufferPx = 120, ...opts } = {}) {
  return page("scan", { ...opts, viewportOnly, bufferPx, compactLoc: compact });
}
export async function viewportSnapshot({ maxChars = 16_000, bufferPx = 120, fullPage = false, diff = false, ...opts } = {}) {
  const data = await observe({ ...opts, bufferPx, viewportOnly: !fullPage });
  const lines = String(data.text || "").split("\n").map((line) => line.trim()).filter((line, index, all) => line && line !== all[index - 1]);
  const key = `${opts.tabId ?? state.tab}:${opts.within ?? ""}:${fullPage}`;
  const previous = state.snapshots.get(key);
  state.snapshots.set(key, { url: data.url, lines });
  const oldLines = previous?.url === data.url ? new Set(previous.lines) : null;
  const body = diff && oldLines ? lines.filter((line) => !oldLines.has(line)).join("\n") || "(no visible viewport changes)" : lines.join("\n");
  const { info } = data;
  const challengeNotice = data.info?.challenge === true
    ? "[当前文档检测到验证码或浏览器挑战：停止对此文档的操作；若任务受阻，按移交规则处理。]"
    : data.challenge
      ? "[检测到验证码或浏览器挑战信号（可能来自嵌入组件）：严禁操作验证框；若目标内容已正常显示且无需验证可继续只读，若目标受阻则停止并按移交规则处理。]"
      : null;
  const header = [`# ${data.title || "(untitled)"}`, `URL: ${data.url || ""}`,
    info && `Viewport: ${info.w}x${info.h} scrollY=${info.sy}/${info.ph} webdriver=${info.webdriver}`,
    challengeNotice].filter(Boolean).join("\n");
  const text = `${header}\n---\n${body}`;
  const cap = Math.max(1, Math.min(240_000, Number(maxChars) || 16_000));
  if (text.length <= cap) return text;
  const suffix = `\n…[truncated at ${cap} chars]`;
  return cap > suffix.length ? text.slice(0, cap - suffix.length) + suffix : text.slice(0, cap);
}
export const compactSnapshot = viewportSnapshot;
export function readerArticle() { return page("readerArticle"); }
export function click(target, opts = {}) { return page("click", { ...opts, target }); }
export function hover(target, opts = {}) { return page("hover", { ...opts, target }); }
export function fill(target, value, opts = {}) { return page("fill", { ...opts, target, value }); }
export const fillInput = fill;
export function selectOption(target, value, opts = {}) { return page("selectOption", { ...opts, target, value }); }
export async function uploadFiles(target, files, opts = {}) {
  if (!Array.isArray(files) || !files.length || files.some((file) => typeof file !== "string" || !isAbsolute(file) || file.includes("\0"))) {
    throw new Error("files must be a nonempty array of absolute paths");
  }
  return page("uploadFiles", { ...opts, target, files });
}
export function press(key, opts = {}) { return page("press", { ...opts, key }); }
export function type(text, opts = {}) { return page("type", { ...opts, text }); }
export function scroll(opts = {}) { return page("scroll", typeof opts === "number" ? { by: opts } : opts); }
export async function evalInPage(expr, opts = {}) { return (await page("eval", { ...opts, expr }))?.value; }
export function waitFor(selectorOrOpts, timeoutMs = 15_000) {
  return page("waitFor", typeof selectorOrOpts === "string" ? { selector: selectorOrOpts, timeoutMs } : { timeoutMs, ...selectorOrOpts });
}
export async function screenshot(filePath = null, opts = {}) {
  const result = await page("screenshot", opts);
  const buffer = Buffer.from(result.base64, "base64");
  const png = buffer.length >= 24 && buffer.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"));
  const width = png ? buffer.readUInt32BE(16) : result.width;
  const height = png ? buffer.readUInt32BE(20) : result.height;
  const format = result.format ?? "png";
  const jpeg = buffer.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex"));
  if (format !== (opts.format ?? "png") || !(format === "png" ? png : format === "jpeg" && jpeg)) throw new Error("Invalid screenshot format or image header");
  const metadata = { width, height, bytes: buffer.length, format };
  if (filePath) { mkdirSync(dirname(filePath), { recursive: true }); writeFileSync(filePath, buffer); return { path: filePath, ...metadata }; }
  return { buffer, ...metadata };
}
export function detach(opts = {}) { return page("detach", opts); }
export function setOwnership(owner) { return rpc("ownership.set", { owner, tabId: state.tab }); }
export function hidePill() { return rpc("ui.hidePill"); }
export function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }
