import { challengeFrame, pausedError } from "./shared.mjs";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const http = (url) => /^https?:\/\//i.test(url || "");
const childUrl = (url) => http(url) || /^about:(?:blank|srcdoc)(?:[?#].*)?$/i.test(url || "");
const sameDocument = (left, right) => left.frameId === right.frameId && left.documentId === right.documentId && (left.documentId || left.url === right.url);
const missingReceiver = /receiving end does not exist|could not establish connection/i;
const navigationErrors = [
  /^Page content is available only in loaded HTTP\(S\) tabs$/,
  /^(?:Document missing|No content response|Page evaluation (?:failed|timed out))$/,
  /execution context (?:was destroyed|is not available)|cannot find context with specified id|context (?:was |has been )?invalidated|inspected target navigated/i,
  /no (?:document|frame) with id|frame(?: with id .+)? (?:was removed|is not ready)/i,
  missingReceiver, /message (?:port|channel) (?:is |was )?closed|back\/forward cache/i,
];
export function isTransientNavError(error) {
  return !error?.pausedByUser && navigationErrors.some((pattern) => pattern.test(error?.message || String(error)));
}

function imageOptions({ format = "png", quality = 82, scale = 1 }) {
  if (!["png", "jpeg"].includes(format)) throw new Error("format must be png or jpeg");
  if (!Number.isInteger(quality) || quality < 1 || quality > 100) throw new Error("quality must be an integer from 1 to 100");
  if (!Number.isFinite(scale) || scale < 0.1 || scale > 2) throw new Error("scale must be between 0.1 and 2");
  return { format, scale, ...(format === "jpeg" ? { quality } : {}) };
}
function framePath(docs, frame) {
  const path = [];
  let current = docs.find((entry) => sameDocument(entry, frame));
  while (current?.frameId) {
    if (!childUrl(current.url) || challengeFrame(current.url) || path.includes(current)) return [];
    path.push(current);
    current = docs.find((entry) => entry.frameId === current.parentFrameId);
  }
  return current && http(current.url) ? [...path, current] : [];
}
const modifiers = (args) => (args.altKey ? 1 : 0) | (args.ctrlKey ? 2 : 0) | (args.metaKey ? 4 : 0) | (args.shiftKey ? 8 : 0);
const keys = {
  Enter: [13, "Enter"], Escape: [27, "Escape"], Tab: [9, "Tab"], Backspace: [8, "Backspace"], Delete: [46, "Delete"],
  ArrowLeft: [37, "ArrowLeft"], ArrowUp: [38, "ArrowUp"], ArrowRight: [39, "ArrowRight"], ArrowDown: [40, "ArrowDown"],
  Home: [36, "Home"], End: [35, "End"], PageUp: [33, "PageUp"], PageDown: [34, "PageDown"], " ": [32, "Space"],
};
const aliases = { Esc: "Escape", Return: "Enter", Space: " " };

export class PageController {
  constructor(api, guard, generation, pillState) {
    this.api = api;
    this.guard = guard;
    this.generation = generation;
    this.pillState = pillState;
    this.refs = new Map();
    this.attachments = new Map();
    this.queues = new Map();
  }
  clearTab(id) { for (const key of this.refs.keys()) if (key.startsWith(`${id}:`)) this.refs.delete(key); }
  serial(tabId, task) {
    const prior = this.queues.get(tabId) || Promise.resolve();
    const current = prior.then(task);
    const tail = current.catch(() => {});
    this.queues.set(tabId, tail);
    void tail.then(() => { if (this.queues.get(tabId) === tail) this.queues.delete(tabId); });
    return current;
  }
  async documents(tab) {
    const frames = await this.api.webNavigation.getAllFrames({ tabId: tab.id });
    return (frames || []).filter((frame) => frame.documentLifecycle == null || frame.documentLifecycle === "active");
  }
  async main(tab) {
    const frame = (await this.documents(tab)).find((entry) => entry.frameId === 0 && http(entry.url));
    if (!frame) throw new Error("Page content is available only in loaded HTTP(S) tabs");
    return frame;
  }
  channel(frame) { return frame.documentId ? { documentId: frame.documentId } : { frameId: frame.frameId }; }
  async send(tabId, frame, operation, args = {}, epoch) {
    const options = this.channel(frame);
    const message = { channel: "chrome-agent-page", operation, args };
    const check = () => { if (epoch !== undefined) this.check(epoch); };
    const send = async () => {
      check();
      if (epoch !== undefined) await this.api.tabs.sendMessage(tabId, { channel: "chrome-agent-pill", ...this.pillState(tabId) }, options);
      check();
      return this.api.tabs.sendMessage(tabId, message, options);
    };
    let reply;
    try { reply = await send(); }
    catch (error) {
      if (error.pausedByUser || !missingReceiver.test(error.message)) throw error;
      check();
      await this.api.scripting.executeScript({ target: { tabId, ...(frame.documentId ? { documentIds: [frame.documentId] } : { frameIds: [frame.frameId] }) },
        files: ["content-core.js", "content.js"] });
      reply = await send();
    }
    if (reply?.pausedByUser) throw pausedError();
    if (!reply?.ok) throw new Error(reply?.error || "No content response");
    return reply.result;
  }
  check(epoch) { this.guard(); if (epoch !== this.generation()) throw pausedError(); }
  async scan(tab, args) {
    const docs = await this.documents(tab);
    const root = docs.find((frame) => frame.frameId === 0 && http(frame.url));
    if (!root) return { url: tab.url || "", title: tab.title || "", text: "", info: null, elements: [], headings: [], challenge: false };
    const key = `${tab.id}:${args.clientId || "anonymous"}`;
    const previous = this.refs.get(key);
    const within = args.within;
    let scope = root, scopeRef = within;
    if (typeof within === "string" && within.startsWith("@")) {
      const route = previous?.get(within.slice(1));
      scope = route && framePath(docs, route.frame)[0];
      if (!scope) {
        throw new Error("Stale snapshot scope; scan the page again");
      }
      scopeRef = within.replace(/^@f\d+_/, "@");
    }
    const scanFrame = (frame, options) => this.send(tab.id, frame, "scan", { ...options, framePrefix: frame.frameId ? `f${frame.frameId}_` : "" });
    const main = await scanFrame(scope, { ...args, within: scopeRef });
    const all = [{ frame: scope, result: main }];
    const routes = new Map();
    let challenge = main.challenge;
    let scanCount = 0;
    const buffer = Number.isFinite(args.bufferPx) ? Math.max(0, Math.min(1600, args.bufferPx)) : 120;
    const viewport = args.viewportOnly !== false && main.info.w >= 50 && main.info.h >= 50;
    const descend = async (parent, result, clip) => {
      if (result.info.challenge || scanCount >= 24) return;
      for (const child of docs.filter((entry) => entry.parentFrameId === parent.frameId).slice(0, 40)) {
        if (scanCount >= 24) break;
        if (!childUrl(child.url)) continue;
        if (challengeFrame(child.url)) { challenge = true; continue; }
        scanCount++;
        const geometry = await this.send(tab.id, child, "geometry").catch(() => null);
        const box = result.frames.find((entry) => entry.index === geometry?.index);
        if (!box || box.challenge) { if (box?.challenge) challenge = true; continue; }
        if (!box.visible) continue;
        if (viewport && (box.left > clip.right + buffer || box.top > clip.bottom + buffer ||
            box.left + box.width < clip.left - buffer || box.top + box.height < clip.top - buffer)) continue;
        const bounds = !viewport ? null : { left: Math.max(0, clip.left - box.x), top: Math.max(0, clip.top - box.y),
          right: Math.min(geometry.info.w, clip.right - box.x), bottom: Math.min(geometry.info.h, clip.bottom - box.y) };
        const childResult = await scanFrame(child, { ...args, within: null, bounds }).catch(() => null);
        if (!childResult) continue;
        challenge ||= childResult.challenge;
        all.push({ frame: child, result: childResult });
        await descend(child, childResult, bounds);
      }
    };
    if (!within && args.includeSubframes !== false) await descend(root, main, { left: 0, top: 0, right: main.info.w, bottom: main.info.h });
    const elements = [], headings = [], text = [];
    const max = Math.min(1000, Math.max(1, Number(args.maxElements) || 500));
    for (const { frame, result } of all) {
      const emitted = new Set();
      for (const element of result.elements) {
        if (elements.length >= max) break;
        emitted.add(element.ref);
        routes.set(element.ref, { frame });
        elements.push(frame.frameId ? { ...element, frameId: frame.frameId } : element);
      }
      headings.push(...result.headings);
      const lines = result.text.split("\n").filter((line) => !line.startsWith("@") || emitted.has(line.split(" ", 1)[0].slice(1)));
      if (frame.frameId && lines.some(Boolean)) text.push(`[frame f${frame.frameId}]`);
      text.push(...lines);
    }
    if (this.refs.size >= 128 && !this.refs.has(key)) this.refs.delete(this.refs.keys().next().value);
    this.refs.set(key, routes);
    return { title: main.title, url: main.url, info: main.info, elements, headings, text: text.join("\n").slice(0, 240_000), challenge };
  }
  async target(tab, args) {
    const ref = typeof args.target === "string" && args.target.match(/^@((?:f\d+_)?\d+)$/);
    if (!ref) return { frame: await this.main(tab), args };
    const route = this.refs.get(`${tab.id}:${args.clientId || "anonymous"}`)?.get(ref[1]);
    const frame = route && framePath(await this.documents(tab), route.frame)[0];
    if (!frame) {
      throw new Error("Stale or foreign frame ref; run viewportSnapshot/observe again");
    }
    return { frame, args: { ...args, target: args.target.replace(/^@f\d+_/, "@") } };
  }
  async framePosition(tab, frame, point, epoch, scrollIntoView) {
    if (!frame.frameId) return point;
    const path = framePath(await this.documents(tab), frame);
    if (!path.length) throw new Error("Inaccessible parent frame");
    for (let index = 0; index < path.length - 1; index++) {
      const current = path[index], parent = path[index + 1];
      const [child, ancestor] = await Promise.all([this.send(tab.id, current, "geometry"), this.send(tab.id, parent, "geometry")]);
      let box = ancestor.frames.find((entry) => entry.index === child.index), info = ancestor.info;
      const checkBox = () => {
        if (!box?.visible || box.challenge || box.transformed || info.challenge || child.info.challenge) {
          throw new Error("Hidden, transformed, or protected frame; use an untrusted DOM action instead");
        }
      };
      checkBox();
      const translate = () => ({ x: point.x + box.x, y: point.y + box.y });
      const outside = ({ x, y }) => x < 0 || y < 0 || x >= info.w || y >= info.h;
      if (scrollIntoView !== false && outside(translate())) {
        ({ box, info } = await this.send(tab.id, parent, "frameScroll", { index: child.index }, epoch));
        checkBox();
      }
      point = translate();
      if (outside(point) || point.x >= box.left + box.width || point.y >= box.top + box.height) {
        throw new Error("Frame target is clipped; scroll its parent or use a window workspace");
      }
      if (!(await this.send(tab.id, parent, "framePoint", { ...point, index: child.index }))) {
        throw new Error("Frame target is covered; no trusted browser input was sent");
      }
      this.check(epoch);
    }
    return point;
  }
  async attach(tabId, epoch) {
    this.check(epoch);
    let attached = this.attachments.get(tabId);
    if (!attached) {
      attached = { target: { tabId }, timer: null };
      this.attachments.set(tabId, attached);
      attached.ready = this.api.debugger.attach(attached.target, "1.3");
    }
    try { await attached.ready; this.check(epoch); }
    catch (error) { await this.detach(tabId); throw error; }
    clearTimeout(attached.timer);
    return attached;
  }
  async detach(tabId) {
    const attached = this.attachments.get(tabId);
    if (!attached) return { detached: false };
    clearTimeout(attached.timer);
    this.attachments.delete(tabId);
    try { await attached.ready; await this.api.debugger.detach(attached.target); } catch {}
    return { detached: true };
  }
  onDetach(tabId) {
    clearTimeout(this.attachments.get(tabId)?.timer);
    this.attachments.delete(tabId);
  }
  detachAll() { return Promise.all([...this.attachments.keys()].map((tabId) => this.detach(tabId))); }
  async usingDebugger(tab, args, epoch, task) {
    const attachment = await this.attach(tab.id, epoch);
    const send = (method, params = {}) => {
      this.check(epoch);
      return this.api.debugger.sendCommand(attachment.target, method, params);
    };
    try { return await task(send); }
    finally {
      if (this.attachments.get(tab.id) === attachment) {
        if (args.detach === false) attachment.timer = setTimeout(() => void this.detach(tab.id), 10_000);
        else await this.detach(tab.id);
      }
    }
  }
  async key(send, given, args) {
    const key = aliases[given] ?? String(given);
    const [virtual, code] = keys[key] || (/^[a-z]$/i.test(key) ? [key.toUpperCase().charCodeAt(0), `Key${key.toUpperCase()}`] :
      /^\d$/.test(key) ? [key.charCodeAt(0), `Digit${key}`] : [0, ""]);
    const flags = modifiers(args);
    const text = flags & 7 ? "" : key === "Enter" ? "\r" : [...key].length === 1 ? key : "";
    const properties = { key, code: args.code || code, modifiers: flags, windowsVirtualKeyCode: virtual };
    const commands = args.selectAll ? ["selectAll"] : [];
    await send("Input.dispatchKeyEvent", { ...properties, type: text ? "keyDown" : "rawKeyDown", ...(text ? { text, unmodifiedText: text } : {}), commands });
    await send("Input.dispatchKeyEvent", { ...properties, type: "keyUp" });
  }
  async trusted(tab, action, frame, args, epoch) {
    if (action === "scroll" && (args.to !== undefined || (!Number.isFinite(args.by) && !Number.isFinite(args.dy) && !Number.isFinite(args.dx)))) {
      throw new Error("Trusted scroll requires a relative wheel delta: { by, dx, trusted: true }");
    }
    let coordinates;
    if (["click", "hover", "scroll"].includes(action)) {
      const geometry = args.target == null && action === "scroll" ? await this.send(tab.id, frame, "info") : null;
      const target = geometry ? { x: geometry.w / 2, y: geometry.h / 2 } : args.target;
      const point = await this.send(tab.id, frame, "point", { ...args, target }, epoch);
      coordinates = await this.framePosition(tab, frame, point, epoch, args.scrollIntoView);
    } else await this.send(tab.id, frame, "focus", args, epoch);
    return this.usingDebugger(tab, args, epoch, async (send) => {
      if (action === "click" || action === "hover") {
        const event = { ...coordinates, modifiers: modifiers(args), pointerType: "mouse" };
        await send("Input.dispatchMouseEvent", { ...event, type: "mouseMoved" });
        if (action === "click") {
          await send("Input.dispatchMouseEvent", { ...event, type: "mousePressed", button: "left", buttons: 1, clickCount: 1 });
          await send("Input.dispatchMouseEvent", { ...event, type: "mouseReleased", button: "left", buttons: 0, clickCount: 1 });
        }
      } else if (action === "scroll") {
        await send("Input.dispatchMouseEvent", { ...coordinates, type: "mouseWheel", modifiers: modifiers(args), deltaX: Number(args.dx) || 0, deltaY: Number(args.by ?? args.dy) || 0 });
      } else if (action === "press") await this.key(send, args.key, args);
      else {
        const text = String(action === "fill" ? args.value ?? "" : args.text ?? "");
        if (action === "fill" && args.clear !== false) {
          await this.key(send, "a", { ctrlKey: true, selectAll: true });
          if (!text) await this.key(send, "Backspace", {});
        }
        if (text) await send("Input.insertText", { text });
        if (args.submit === true) await this.key(send, "Enter", {});
      }
      return { dispatched: true, trusted: true };
    });
  }
  async evaluate(tab, args, epoch, deadline) {
    if (typeof args.expr !== "string" || !args.expr.trim()) throw new Error("A page expression is required");
    const end = deadline ?? Date.now() + Math.min(35_000, Math.max(50, Number(args.timeoutMs) || 8000));
    let frame, info;
    for (;;) {
      this.check(epoch);
      try {
        frame = await this.main(tab);
        info = await this.send(tab.id, frame, "info");
        break;
      } catch (error) {
        if (deadline !== undefined || !isTransientNavError(error)) throw error;
        this.check(epoch);
        const remaining = end - Date.now();
        if (remaining <= 0) throw error;
        await sleep(Math.min(120, remaining));
      }
    }
    if (info.challenge) throw new Error("Browser challenge detected; ask the user to take over");
    this.check(epoch);
    const timeout = Math.min(35_000, end - Date.now());
    if (timeout <= 0) throw new Error("Page evaluation timed out");
    if (args.trusted === true) return this.usingDebugger(tab, args, epoch, async (send) => {
      const result = await send("Runtime.evaluate", { expression: args.expr, awaitPromise: true, returnByValue: true, timeout, allowUnsafeEvalBlockedByCSP: false });
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
      return { value: result.result?.value ?? result.result?.unserializableValue };
    });
    let timer;
    try {
      const result = await Promise.race([
        this.api.scripting.executeScript({ target: { tabId: tab.id, ...(frame.documentId ? { documentIds: [frame.documentId] } : { frameIds: [0] }) }, world: "MAIN",
          func: async (expression) => {
            try {
              const value = await (0, eval)(expression);
              return { value: typeof value === "bigint" ? String(value) : value === undefined ? null : JSON.parse(JSON.stringify(value)) };
            } catch (error) { return { error: String(error?.message || error) }; }
          }, args: [args.expr] }),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("Page evaluation timed out")), timeout); }),
      ]);
      this.check(epoch);
      const response = result?.[0]?.result;
      if (response?.pausedByUser) throw pausedError();
      if (!response || response.error) throw new Error(response?.error || "Page evaluation failed");
      return response;
    } finally { clearTimeout(timer); }
  }
  async wait(tab, args, epoch) {
    if (typeof args.expr === "string" && !args.expr.trim()) throw new Error("A page expression is required");
    const modes = [args.expr, args.selector, args.text, args.url ?? args.urlRegex].filter((value) => value != null);
    if (modes.length !== 1 || typeof modes[0] !== "string" || !modes[0].trim() ||
        (args.urlRegex != null && typeof args.urlRegex !== "string")) throw new Error("Specify one selector, text, url/urlRegex or expression");
    const pattern = args.urlRegex == null ? null : new RegExp(args.urlRegex);
    const deadline = Date.now() + Math.min(40_000, Math.max(50, Number(args.timeoutMs) || 15_000));
    do {
      try {
        if (args.expr != null) {
          this.check(epoch);
          const result = await this.evaluate(tab, args, epoch, deadline);
          this.check(epoch);
          if (result.value) return { found: true, value: result.value };
        } else if (args.url != null || pattern) {
          const url = (await this.api.tabs.get(tab.id)).url || "";
          if (url && (!args.url || url.includes(args.url)) && (!pattern || pattern.test(url))) return { found: true };
        } else {
          const frame = await this.main(tab);
          const found = args.text != null
            ? await this.send(tab.id, frame, "hasText", { text: args.text, ignoreCase: args.ignoreCase === true })
            : await this.send(tab.id, frame, "hasSelector", { selector: args.selector });
          if (found) return { found: true };
        }
      } catch (error) {
        if (!isTransientNavError(error)) throw error;
        if (args.expr != null) this.check(epoch);
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      await sleep(Math.min(120, remaining));
    } while (Date.now() < deadline);
    return { found: false, timedOut: true };
  }
  async dispatch(method, tab, args) {
    const epoch = this.generation();
    if (method === "page.info" || method === "page.readerArticle") {
      const frame = await this.main(tab).catch((error) => {
        if (!isTransientNavError(error)) throw error;
        return null;
      });
      if (!frame) return { url: tab.url || "", title: tab.title || "", text: "", supported: false };
      return this.send(tab.id, frame, method.slice(5));
    }
    if (method === "page.scan") return this.serial(tab.id, () => this.scan(tab, args));
    if (method === "page.waitFor" && args.expr == null) return this.wait(tab, args, epoch);
    return this.serial(tab.id, async () => {
      this.check(epoch);
      if (method === "page.detach") return this.detach(tab.id);
      if (method === "page.waitFor") return this.wait(tab, args, epoch);
      if (method === "page.eval") return this.evaluate(tab, args, epoch);
      if (method === "page.screenshot") {
        const frame = await this.main(tab);
        const info = await this.send(tab.id, frame, "info");
        if (info.challenge) throw new Error("Browser challenge detected; ask the user to take over");
        const { scale, ...options } = imageOptions(args);
        return this.usingDebugger(tab, args, epoch, async (send) => {
          const layout = await send("Page.getLayoutMetrics");
          const viewport = layout.cssVisualViewport;
          const size = layout.cssContentSize;
          const width = args.fullPage ? size.width : viewport.clientWidth;
          const height = args.fullPage ? size.height : viewport.clientHeight;
          if (width * height * scale * scale > 32_000_000 || !width || !height) throw new Error("Screenshot size is too large or the background tab has no viewport; use a window workspace or reduce scale");
          const capture = await send("Page.captureScreenshot", { ...options, captureBeyondViewport: args.fullPage === true, fromSurface: true,
            clip: { x: args.fullPage ? size.x : viewport.pageX, y: args.fullPage ? size.y : viewport.pageY, width, height, scale } });
          return { base64: capture.data, width: Math.round(width * scale), height: Math.round(height * scale), format: options.format };
        });
      }
      const action = method.slice(5);
      if (!["click", "hover", "fill", "press", "type", "scroll", "selectOption", "uploadFiles"].includes(action)) throw new Error("Unknown page operation");
      const target = await this.target(tab, args);
      if (target.frame.frameId) {
        const info = await this.send(tab.id, await this.main(tab), "info");
        if (info.challenge) throw new Error("Browser challenge detected; ask the user to take over");
      }
      if (action === "uploadFiles") return this.uploadFiles(tab, target, epoch);
      if (action === "selectOption" && args.trusted) throw new Error("selectOption uses DOM events only");
      return args.trusted === true ? this.trusted(tab, action, target.frame, target.args, epoch)
        : this.send(tab.id, target.frame, action, target.args, epoch);
    });
  }
  async uploadFiles(tab, { frame, args }, epoch) {
    const { target, files } = args;
    if (!Array.isArray(files) || !files.length || files.some((file) => typeof file !== "string" || !/^(?:\/|[a-z]:[\\/]|\\\\)/i.test(file) || file.includes("\0"))) {
      throw new Error("files must be a nonempty array of absolute paths");
    }
    if (challengeFrame(frame.url)) throw new Error("Protected frame");
    const marker = `data-helm-${crypto.randomUUID()}`;
    await this.send(tab.id, frame, "markFile", { target, marker, count: files.length }, epoch);
    try {
      return await this.usingDebugger(tab, {}, epoch, async (send) => {
        const { root } = await send("DOM.getDocument", { depth: -1, pierce: true });
        const stack = [root], matches = [];
        while (stack.length) {
          const node = stack.pop();
          if (node.localName === "input" && node.attributes?.some((name, index) => index % 2 === 0 && name === marker)) matches.push(node.nodeId);
          for (const child of node.children || []) stack.push(child);
          for (const shadow of node.shadowRoots || []) stack.push(shadow);
          if (node.contentDocument) stack.push(node.contentDocument);
        }
        if (matches.length !== 1 || !matches[0]) throw new Error("File input is unavailable or ambiguous");
        await this.send(tab.id, frame, "confirmFile", { marker }, epoch);
        await send("DOM.setFileInputFiles", { nodeId: matches[0], files });
        return { uploaded: files.length };
      });
    } finally { await this.send(tab.id, frame, "unmarkFile", { marker }).catch(() => {}); }
  }
}
