import { Controller } from "./controller.mjs";
import { HOST_NAME, MAX_BODY } from "./shared.mjs";

const controller = new Controller(chrome);
const requests = new Map();
let port;
let heartbeat;
let retry;
let retryDelay = 500;

function connect() {
  if (port) return;
  clearTimeout(retry);
  try {
    const link = chrome.runtime.connectNative(HOST_NAME);
    port = link;
    link.onDisconnect.addListener(() => {
      void chrome.runtime.lastError;
      if (port !== link) return;
      port = undefined;
      requests.clear();
      clearInterval(heartbeat);
      retry = setTimeout(connect, retryDelay);
      retryDelay = Math.min(30_000, retryDelay * 2);
    });
    link.onMessage.addListener((message) => {
      if (message?.kind === "pong") { retryDelay = 500; return; }
      if (message?.kind !== "request" || !Number.isSafeInteger(message.id) || typeof message.part !== "string") return;
      const entry = requests.get(message.id) || { size: 0, parts: [] };
      entry.size += message.part.length;
      if (entry.size > MAX_BODY * 2 || (!requests.has(message.id) && requests.size >= 32)) {
        requests.delete(message.id);
        link.postMessage({ kind: "result", id: message.id, ok: false, error: "RPC exceeds Native Messaging limits" });
        return;
      }
      entry.parts.push(message.part);
      if (!message.end) { requests.set(message.id, entry); return; }
      requests.delete(message.id);
      void (async () => {
        const response = { kind: "result", id: message.id };
        try {
          const { method, params } = JSON.parse(entry.parts.join(""));
          response.result = await controller.dispatch(method, params);
          response.ok = true;
        } catch (error) {
          response.ok = false;
          response.error = String(error?.message || error).slice(0, 4000);
          response.pausedByUser = error?.pausedByUser === true;
        }
        if (port !== link) return;
        try { link.postMessage(response); } catch {
          try { link.postMessage({ kind: "result", id: message.id, ok: false, error: "Chrome result exceeds the Native Messaging limit" }); } catch {}
        }
      })();
    });
    const ping = () => { try { link.postMessage({ kind: "ping" }); } catch {} };
    ping();
    heartbeat = setInterval(ping, 15_000);
  } catch { retry = setTimeout(connect, 5000); }
}

chrome.runtime.onStartup.addListener(connect);
chrome.runtime.onInstalled.addListener(connect);
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== "chrome-agent-leases") return;
  connect();
  void controller.tick().catch(() => {});
});
chrome.tabs.onCreated.addListener((tab) => void controller.onTabCreated(tab).catch(() => {}));
chrome.tabs.onRemoved.addListener((id) => void controller.onTabRemoved(id).catch(() => {}));
chrome.tabs.onReplaced.addListener((added, removed) => void controller.onTabReplaced(added, removed).catch(() => {}));
chrome.webNavigation.onCommitted.addListener(({ tabId }) => controller.pages.clearTab(tabId));
chrome.debugger.onDetach.addListener(({ tabId }) => controller.pages.onDetach(tabId));
chrome.action.onClicked.addListener((tab) => {
  if (tab.incognito || !/^https?:\/\//i.test(tab.url || "")) return;
  void controller.ready.then(async () => {
    await chrome.scripting.executeScript({ target: { tabId: tab.id, frameIds: [0] }, files: ["content-core.js", "content.js"] });
    await controller.showPill(tab.id);
  }).catch(() => {});
});
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.channel !== "chrome-agent-content") return false;
  connect();
  controller.fromContent(message, sender).then(respond, () => respond(null));
  return true;
});
void chrome.alarms.create("chrome-agent-leases", { periodInMinutes: 0.5 });
connect();
