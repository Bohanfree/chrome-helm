export const VERSION = "1.1.1";
export const HOST_NAME = "com.bohan.chrome_agent_bridge";
export const EXTENSION_ID = "hicneekdbkllhbefhbpokpghigemegfm";
export const DEFAULT_PORT = 19333;
export const LEASE_MS = 120_000;
export const MAX_BODY = 16 * 1024 * 1024;

export function safeUrl(value) {
  if (value === "about:blank") return value;
  if (typeof value !== "string") throw new Error("URL must be HTTP(S) or about:blank");
  let parsed;
  try { parsed = new URL(value); } catch { throw new Error("URL must be HTTP(S) or about:blank"); }
  if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password) {
    throw new Error("URL must be HTTP(S) or about:blank, without embedded credentials");
  }
  return parsed.href;
}

export function pausedError() {
  return Object.assign(new Error("用户已接管；只能由用户点击胶囊「交还 Agent」解锁。"), { pausedByUser: true });
}

const READ_ONLY = new Set(["status", "debug.console", "workspace.list", "tab.list", "folder.list",
  "page.info", "page.scan", "page.readerArticle", "page.waitForLoad"]);

export function readOnly(method, params = {}) {
  return READ_ONLY.has(method) || (method === "tab.select" && params.activate !== true) ||
    (method === "page.waitFor" && typeof params.selector === "string" && params.expr == null);
}

export function challengeFrame(...parts) {
  return /(?:captcha|turnstile|challenges\.cloudflare\.com|(?:arkose|funcaptcha)\.com|challenge-platform)/i.test(parts.join(" "));
}
