import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { test } from "node:test";
import { Controller } from "../extension/controller.mjs";
import { HOST_NAME, LEASE_MS, VERSION } from "../extension/shared.mjs";

globalThis.crypto ??= webcrypto;
const first = "runner-one";
const second = "runner-two";

function fakeChrome() {
  let nextTab = 20, nextWindow = 10, nextGroup = 30;
  let focused = 1;
  const calls = [];
  const clone = (value) => structuredClone(value);
  const store = (data = {}) => ({
    async get(keys) { return Object.fromEntries((Array.isArray(keys) ? keys : [keys]).map((key) => [key, clone(data[key])])); },
    async set(values) { Object.assign(data, clone(values)); },
  });
  const windows = new Map([[1, { id: 1, type: "normal", incognito: false }]]);
  const tabs = new Map([[1, { id: 1, windowId: 1, groupId: -1, incognito: false, active: true, status: "complete", url: "https://user.example/" }],
    [2, { id: 2, windowId: 1, groupId: -1, incognito: false, active: false, status: "complete", url: "https://user.example/keep" }]]);
  const groups = new Map();
  const docs = new Map();
  const contents = new Map();
  const get = (id) => {
    if (!tabs.has(id)) throw new Error(`No tab with id: ${id}`);
    return tabs.get(id);
  };
  const focusTab = (id) => { for (const tab of tabs.values()) if (tab.windowId === get(id).windowId) tab.active = tab.id === id; };
  const makeTab = ({ active, url, windowId }) => {
    calls.push(["tabs.create", { active, url, windowId }]);
    const tab = { id: ++nextTab, active, windowId, url, incognito: false, discarded: false, pinned: false, groupId: -1, status: "complete", title: "Fixture" };
    tabs.set(tab.id, tab);
    if (active) focusTab(tab.id);
    return clone(tab);
  };
  const api = {
    runtime: { id: "test-extension" }, storage: { session: store(), local: store() },
    windows: {
      async get(id) { if (!windows.has(id)) throw new Error("No window"); return clone(windows.get(id)); },
      async getLastFocused() { return clone(windows.get(focused)); },
      async getAll() { return [...windows.values()].map(clone); },
      async create(props) { calls.push(["windows.create", props]); const window = { id: ++nextWindow, incognito: false, ...props };
        windows.set(window.id, window); return { ...window, tabs: [makeTab({ active: true, url: props.url, windowId: window.id })] }; },
      async update(id, props) { calls.push(["windows.update", id, props]); if (props.focused) focused = id; return clone(windows.get(id)); },
    },
    tabs: {
      async create(props) { return makeTab(props); },
      async get(id) { return clone(get(id)); },
      async query(query) { return [...tabs.values()].filter((tab) => Object.entries(query).every(([name, value]) => tab[name] === value)).map(clone); },
      async group({ tabIds, createProperties, groupId }) {
        const id = groupId ?? ++nextGroup;
        if (!groups.has(id)) groups.set(id, { id, title: "", color: "grey", collapsed: false, windowId: createProperties.windowId });
        for (const tabId of tabIds) get(tabId).groupId = id;
        return id;
      },
      async ungroup(ids) { for (const id of ids) get(id).groupId = -1; },
      async move(id, { windowId }) { get(id).windowId = windowId; get(id).groupId = -1; },
      async remove(ids) {
        for (const id of Array.isArray(ids) ? ids : [ids]) {
          if (!tabs.delete(id)) throw new Error(`No tab with id: ${id}`);
          calls.push(["tabs.remove", id]);
        }
      },
      async update(id, props) { calls.push(["tabs.update", id, props]); if (props.active) focusTab(id); return clone(Object.assign(get(id), props)); },
      async discard(id) { if (get(id).refuseDiscard) return clone(get(id)); return clone(Object.assign(get(id), { discarded: true })); },
      async sendMessage(id, message, route) {
        if (message.channel === "chrome-agent-pill") return true;
        calls.push(["page", id, message.operation, route, message.args]);
        const content = contents.get(route.documentId || route.frameId);
        if (!content) throw new Error("Document missing");
        return { ok: true, result: content(message.operation, message.args) };
      },
    },
    tabGroups: {
      async query() { return [...groups.values()].map(clone); },
      async get(id) { if (!groups.has(id)) throw new Error("No group"); return clone(groups.get(id)); },
      async update(id, props) { return clone(Object.assign(groups.get(id), props)); },
    },
    webNavigation: { async getAllFrames({ tabId }) { return clone(docs.get(tabId) || []); } },
    debugger: {
      async attach(target) { calls.push(["attach", target.tabId]); },
      async detach(target) { calls.push(["detach", target.tabId]); },
      async sendCommand(target, method, args) {
        calls.push([method, target.tabId, args]);
        if (method === "Page.getLayoutMetrics") return { cssVisualViewport: { clientWidth: 800, clientHeight: 600, pageX: 0, pageY: 0 } };
        if (method === "Page.captureScreenshot") return { data: "fake-png" };
        return {};
      },
    },
  };
  return { api, calls, tabs, windows, groups, docs, contents };
}

test("popup reports a pong-backed connection and cannot unlock a persisted takeover", async (t) => {
  const { api, calls, tabs, docs } = fakeChrome();
  const events = () => ({ addListener(listener) { this.listener = listener; } });
  const links = [];
  const schedule = globalThis.setTimeout;
  const timers = [];
  t.mock.method(globalThis, "setTimeout", (callback, delay, ...args) => {
    const timer = schedule(callback, delay, ...args);
    timers.push(timer);
    return timer;
  });
  t.mock.method(globalThis, "setInterval", () => undefined);
  t.after(() => {
    timers.forEach(clearTimeout);
    delete globalThis.chrome;
  });
  Object.assign(api.runtime, {
    onStartup: events(), onInstalled: events(), onMessage: events(),
    connectNative(name) {
      assert.equal(name, HOST_NAME);
      const link = { onDisconnect: events(), onMessage: events(), sent: [], postMessage(message) { this.sent.push(message); } };
      links.push(link);
      return link;
    },
  });
  api.alarms = { onAlarm: events(), create() {} };
  for (const [target, names] of [[api.tabs, ["onCreated", "onRemoved", "onReplaced"]], [api.webNavigation, ["onCommitted"]], [api.debugger, ["onDetach"]]]) {
    for (const name of names) target[name] = events();
  }
  const query = api.tabs.query;
  api.tabs.query = (options) => query(options.active ? { active: true } : {});
  api.scripting = { async executeScript(details) { calls.push(["inject", details]); } };
  await api.storage.local.set({ ownership: "user", ownerStamp: 42 });
  globalThis.chrome = api;
  await import("../extension/background.js");
  const sender = { id: api.runtime.id };
  const listener = api.runtime.onMessage.listener;
  const popup = (action, extra = {}) => new Promise((resolve) => {
    assert.equal(listener({ channel: "chrome-agent-popup", action, ...extra }, sender, resolve), true);
  });
  const expected = { connected: false, version: VERSION, ownership: "user", activeWorkspaces: 0, tabId: 1, tabSupported: true };
  assert.deepEqual(await popup("status"), expected);
  assert.deepEqual(links[0].sent, [{ kind: "ping" }]);
  links[0].onMessage.listener({ kind: "pong", token: "synthetic-placeholder" });
  assert.deepEqual(await popup("status"), { ...expected, connected: true });
  links[0].onDisconnect.listener();
  links[0].onMessage.listener({ kind: "pong" });
  assert.deepEqual(await popup("status"), expected);
  const reconnect = popup("reconnect");
  await Promise.resolve();
  assert.equal(links.length, 2);
  links[1].onMessage.listener({ kind: "pong" });
  assert.deepEqual(await reconnect, { ...expected, connected: true });

  assert.equal(listener({ channel: "chrome-agent-popup", action: "takeover" }, { id: "different-extension" }, assert.fail), false);
  assert.equal(listener({ channel: "chrome-agent-popup", action: "takeover" }, { ...sender, tab: { id: 1 } }, assert.fail), false);
  assert.equal(await popup("return"), null);
  assert.equal(await popup("ownership.set", { owner: "agent" }), null);
  assert.equal((await popup("takeover", { owner: "agent" })).ownership, "user");

  assert.equal((await popup("showPill", { tabId: 2 })).ownership, "user");
  assert.deepEqual(calls.filter(([kind]) => kind === "inject"), [["inject", {
    target: { tabId: 1, frameIds: [0] }, files: ["content-core.js", "content.js"],
  }]]);
  tabs.get(1).url = "chrome://settings/";
  assert.equal((await popup("showPill")).tabSupported, false);
  assert.equal(calls.filter(([kind]) => kind === "inject").length, 1);
  assert.equal((await api.storage.local.get("ownership")).ownership, "user");

  tabs.get(1).url = "https://user.example/";
  docs.set(1, [{ frameId: 0, documentId: "active-page" }]);
  const capsule = { ...sender, tab: tabs.get(1), frameId: 0, documentId: "active-page", url: tabs.get(1).url };
  assert.equal((await new Promise((resolve) => listener({ channel: "chrome-agent-content", action: "return", ownerStamp: 42 }, capsule, resolve))).ownership, "agent");
  assert.equal((await popup("takeover")).ownership, "user");
  assert.equal((await api.storage.local.get("ownership")).ownership, "user");
});

test("default group mode is silent, concurrent leases are independent, and auto-cleanup never removes user tabs", async () => {
  const fixture = fakeChrome();
  let now = 100;
  const bridge = new Controller(fixture.api, () => now);
  const args = { clientId: first };
  assert.equal((await bridge.dispatch("status")).defaultMode, "group");
  const workspace = await bridge.dispatch("workspace.enter", { ...args, name: "🤖 Agent" });
  assert.equal(workspace.mode, "group");
  const tab = await bridge.dispatch("tab.open", { ...args, workspaceId: workspace.id, url: "https://example.com/" });
  assert.equal(tab.mode, "group");
  assert.equal(tab.active, false);
  assert.equal(fixture.tabs.get(1).active, true);
  assert.deepEqual(await fixture.api.tabGroups.get(tab.groupId), { id: tab.groupId, title: "🤖 Agent", color: "blue", collapsed: true, windowId: 1 });
  assert.equal((await bridge.dispatch("workspace.enter", { clientId: second, name: "Agent" })).id, workspace.id);
  await fixture.api.tabs.group({ tabIds: [2], groupId: tab.groupId });
  now += LEASE_MS - 1;
  assert.equal((await bridge.dispatch("runner.heartbeat", { clientId: second })).renewed, 1);
  now += 10;
  await bridge.tick();
  assert.equal(fixture.tabs.has(tab.tabId), false, "expired runner's temporary tab should be closed");
  assert.equal((await bridge.dispatch("workspace.list")).workspaces.length, 1, "another active lease keeps the workspace alive");
  assert.equal((await bridge.dispatch("workspace.complete", { clientId: second, workspaceId: workspace.id })).removed, true);
  assert.equal(fixture.tabs.has(2), true);
  assert.equal(fixture.tabs.get(2).groupId, tab.groupId);
});

test("window mode explicitly asks for no focus and keepWorkspace prevents expiry cleanup", async () => {
  const fixture = fakeChrome();
  let now = 0;
  const bridge = new Controller(fixture.api, () => now);
  assert.equal((await bridge.dispatch("workspace.enter", { clientId: first, mode: "window" })).mode, "window");
  const tab = await bridge.dispatch("tab.open", { clientId: first, mode: "window", url: "about:blank", waitLoad: true });
  assert.equal(tab.mode, "window");
  assert.equal(tab.loaded, true);
  assert.equal(tab.readyState, "complete");
  const create = fixture.calls.find(([event]) => event === "windows.create");
  assert.deepEqual(create[1], { focused: false, type: "normal", width: 1280, height: 800, url: "about:blank" });
  assert.equal(tab.groupId, null);
  assert.equal((await bridge.dispatch("workspace.keep", { clientId: first, workspaceId: tab.workspaceId })).kept, true);
  await bridge.dispatch("runner.release", { clientId: first });
  now += LEASE_MS * 2;
  await bridge.tick();
  assert.equal(fixture.tabs.has(tab.tabId), true);
  assert.equal((await bridge.dispatch("workspace.list")).workspaces[0].ephemeral, false);
});

function loadFixture() {
  const fixture = fakeChrome();
  const tab = fixture.tabs.get(1);
  tab.status = "loading";
  fixture.docs.set(tab.id, [{ frameId: 0, parentFrameId: -1, documentId: "load", url: tab.url }]);
  const setInfo = (result) => fixture.contents.set("load", (operation) => {
    assert.equal(operation, "info");
    return { url: tab.url, readyState: result() };
  });
  return { ...fixture, tab, setInfo };
}

test("auto waits for a stable interactive document without waiting for slow resources", { timeout: 3000 }, async () => {
  const fixture = loadFixture();
  let now = 0, probes = 0;
  const bridge = new Controller(fixture.api, () => now);
  fixture.setInfo(() => { now = probes++ * 600; return "interactive"; });
  assert.deepEqual(await bridge.dispatch("page.waitForLoad", { tabId: 1 }), {
    loaded: true, readyState: "interactive", settledAfterInteractive: true, tabId: 1, url: fixture.tab.url,
  });
  assert.equal(probes, 3);
  assert.equal(fixture.tab.status, "loading");
});

test("auto prefers DOM complete but never truncates the stability window", { timeout: 3000 }, async () => {
  const fixture = loadFixture();
  let now = 0, probes = 0;
  const bridge = new Controller(fixture.api, () => now);
  fixture.setInfo(() => {
    now = probes * 100;
    return ++probes === 1 ? "interactive" : "complete";
  });
  assert.deepEqual(await bridge.waitLoad(1, 5000), {
    loaded: true, readyState: "complete", tabId: 1, url: fixture.tab.url,
  });
  assert.equal(now, 100);
  fixture.setInfo(() => { now += 10; return "interactive"; });
  assert.deepEqual(await bridge.waitLoad(1, 20), {
    loaded: false, timedOut: true, tabId: 1,
  });
  assert.equal(now, 120);
});

const bfcache = "The page keeping the extension port is moved into back/forward cache, so the message channel is closed.";
const missingMain = "Page content is available only in loaded HTTP(S) tabs";

test("waitLoad reacquires the main document after BFCache and missing HTTP frames without swallowing takeover", async () => {
  const fixture = loadFixture();
  const bridge = new Controller(fixture.api);
  const errors = [bfcache, missingMain];
  fixture.setInfo(() => {
    if (errors.length) throw new Error(errors.shift());
    return "interactive";
  });
  assert.equal((await bridge.waitLoad(1, 1500, undefined, "interactive")).loaded, true);
  fixture.setInfo(() => { throw Object.assign(new Error(bfcache), { pausedByUser: true }); });
  await assert.rejects(bridge.waitLoad(1, 200), { pausedByUser: true });
  fixture.api.webNavigation.getAllFrames = async () => { throw Object.assign(new Error(missingMain), { pausedByUser: true }); };
  await assert.rejects(bridge.dispatch("page.info", { tabId: 1 }), { pausedByUser: true });
});

test("same-URL replacement restarts auto settlement even if the old frame replies interactive", async () => {
  const fixture = loadFixture();
  let now = 0;
  const bridge = new Controller(fixture.api, () => now);
  fixture.setInfo(() => {
    now += 600;
    if (now === 1200) fixture.docs.get(1)[0].documentId = "replacement";
    return "interactive";
  });
  fixture.contents.set("replacement", () => {
    now += 600;
    return { readyState: "interactive", url: fixture.tab.url };
  });
  assert.equal((await bridge.waitLoad(1, 5000)).settledAfterInteractive, true);
  assert.equal(now, 3000);
});

test("standalone eval retries only preflight; expression waits retry lost channels", async () => {
  const fixture = loadFixture();
  const bridge = new Controller(fixture.api);
  const errors = [missingMain, bfcache];
  fixture.setInfo(() => {
    if (errors.length) throw new Error(errors.shift());
    return "interactive";
  });
  let runs = 0;
  fixture.api.scripting = { async executeScript() {
    if (++runs < 3) throw new Error(bfcache);
    return [{ result: { value: true } }];
  } };
  const args = { tabId: 1, expr: "true", timeoutMs: 1500 };
  await assert.rejects(bridge.dispatch("page.eval", args), { message: bfcache });
  assert.equal(runs, 1);
  assert.equal((await bridge.dispatch("page.waitFor", args)).found, true);
  assert.equal(runs, 3);
});

for (const reset of ["pendingUrl", "loading", "url change"]) {
  test(`auto restarts the stability window on ${reset}`, { timeout: 3000 }, async () => {
    const fixture = loadFixture();
    let now = 0, probes = 0, reads = 0;
    const bridge = new Controller(fixture.api, () => now);
    const getTab = fixture.api.tabs.get;
    fixture.api.tabs.get = async (id) => {
      if (++reads === 3 && reset === "url change") fixture.tab.url += "next";
      const tab = await getTab(id);
      if (tab.pendingUrl) delete fixture.tab.pendingUrl;
      return tab;
    };
    fixture.setInfo(() => {
      now = probes++ === 0 ? 0 : 600 * probes;
      if (probes === 2) {
        if (reset === "pendingUrl") fixture.tab.pendingUrl = fixture.tab.url;
        if (reset === "loading") return "loading";
      }
      return "interactive";
    });
    assert.deepEqual(await bridge.waitLoad(1, 5000), {
      loaded: true, readyState: "interactive", settledAfterInteractive: true, tabId: 1, url: fixture.tab.url,
    });
    assert.equal(probes, reset === "url change" ? 4 : 5);
  });
}

test("DOM readiness is immediate for standalone waits and navigation, tolerating unavailable page info", async () => {
  const fixture = loadFixture();
  const bridge = new Controller(fixture.api);
  const timedOut = { loaded: false, timedOut: true, tabId: 1 };
  assert.deepEqual(await bridge.dispatch("page.waitForLoad", { tabId: 1, timeoutMs: 0 }), timedOut);
  fixture.setInfo(() => "interactive");
  const result = { loaded: true, readyState: "interactive", tabId: 1, url: fixture.tab.url };
  assert.deepEqual(await bridge.dispatch("page.waitForLoad", { tabId: 1, waitUntil: "interactive" }), result);
  const url = "https://user.example/next";
  assert.deepEqual(await bridge.dispatch("page.navigate", { tabId: 1, url, waitLoad: true, waitUntil: "domcontentloaded" }), { ...result, url });
  assert.equal(fixture.calls.filter(([event]) => event === "page").length, 3);
});

test("strict waits require a completed tab, and pending, previous and blank URLs cannot use DOM readiness", async () => {
  const fixture = loadFixture();
  const bridge = new Controller(fixture.api);
  fixture.setInfo(() => "complete");
  const timedOut = { loaded: false, timedOut: true, tabId: 1 };
  assert.deepEqual(await bridge.dispatch("page.waitForLoad", { tabId: 1, waitUntil: "complete", timeoutMs: 20 }), timedOut);
  fixture.tab.status = "complete";
  fixture.tab.pendingUrl = "https://user.example/next";
  assert.deepEqual(await bridge.waitLoad(1, 0), timedOut);
  delete fixture.tab.pendingUrl;
  assert.deepEqual(await bridge.waitLoad(1, 0, fixture.tab.url), timedOut);
  assert.deepEqual(await bridge.waitLoad(1, 0, undefined, "complete"), {
    loaded: true, readyState: "complete", tabId: 1, url: fixture.tab.url,
  });
  Object.assign(fixture.tab, { status: "loading", url: "about:blank" });
  assert.deepEqual(await bridge.waitLoad(1, 0), timedOut);
  fixture.tab.status = "complete";
  assert.deepEqual(await bridge.waitLoad(1, 0, undefined, "auto", "https://example.test/"), timedOut);
  assert.ok(!fixture.calls.some(([event]) => event === "page"));
});

test("invalid load modes are rejected before navigation starts", async () => {
  const fixture = loadFixture();
  const bridge = new Controller(fixture.api);
  await assert.rejects(bridge.dispatch("page.waitForLoad", { tabId: 1, waitUntil: "networkidle" }), /waitUntil must be/);
  await assert.rejects(bridge.dispatch("page.navigate", { tabId: 1, url: "https://other.example/", waitLoad: true, waitUntil: null }), /waitUntil must be/);
  assert.ok(!fixture.calls.some(([event]) => event === "tabs.update"));
});

test("expression waits retry an initial about:blank and transient document errors", { timeout: 3000 }, async () => {
  const fixture = loadFixture();
  const bridge = new Controller(fixture.api);
  const url = fixture.tab.url;
  const [frame] = fixture.docs.get(1);
  fixture.tab.url = frame.url = "about:blank";
  fixture.setInfo(() => "interactive");
  const getFrames = fixture.api.webNavigation.getAllFrames;
  let frameReads = 0, evaluations = 0;
  fixture.api.webNavigation.getAllFrames = async (args) => {
    const frames = await getFrames(args);
    if (++frameReads === 1) fixture.tab.url = frame.url = url;
    return frames;
  };
  fixture.api.scripting = { async executeScript({ args, target }) {
    assert.deepEqual(target, { tabId: 1, documentIds: ["load"] });
    assert.deepEqual(args, ["document.readyState === 'interactive'"]);
    if (++evaluations === 1) throw new Error("Execution context was destroyed.");
    if (evaluations === 2) return [];
    return [{ result: { value: true } }];
  } };
  assert.deepEqual(await bridge.dispatch("page.waitFor", { tabId: 1, expr: "document.readyState === 'interactive'", timeoutMs: 1500 }),
    { found: true, value: true });
  assert.equal(frameReads, 4);
  assert.equal(evaluations, 3);
});

test("expression waits time out when the tab stays blank", { timeout: 1000 }, async () => {
  const fixture = loadFixture();
  const bridge = new Controller(fixture.api);
  fixture.tab.url = fixture.docs.get(1)[0].url = "about:blank";
  assert.deepEqual(await bridge.dispatch("page.waitFor", { tabId: 1, expr: "true", timeoutMs: 50 }), { found: false, timedOut: true });
});

test("expression waits fail immediately on takeover, challenge and invalid expressions", async () => {
  const fixture = loadFixture();
  const bridge = new Controller(fixture.api);
  let checks = 0;
  fixture.contents.set("load", () => { checks++; return { challenge: true }; });
  const wait = (expr) => bridge.dispatch("page.waitFor", { tabId: 1, expr, timeoutMs: 300 });
  await assert.rejects(wait(" "), /A page expression is required/);
  assert.equal(checks, 0);
  await assert.rejects(wait("true"), /Browser challenge detected/);
  assert.equal(checks, 1);
  fixture.contents.set("load", () => {
    checks++;
    throw Object.assign(new Error("No content response"), { pausedByUser: true });
  });
  await assert.rejects(wait("true"), (error) => error.pausedByUser === true);
  assert.equal(checks, 2);
  fixture.setInfo(() => "interactive");
  let evaluations = 0;
  fixture.api.scripting = { async executeScript() {
    evaluations++;
    return [{ result: { error: "Unexpected end of input" } }];
  } };
  await assert.rejects(wait("("), /Unexpected end of input/);
  assert.equal(evaluations, 1);
});

test("takeover blocks writes, expression waits, foreground selection and cleanup; only current capsule can restore", async () => {
  const fixture = fakeChrome();
  const bridge = new Controller(fixture.api);
  const tab = await bridge.dispatch("tab.open", { clientId: first, mode: "group" });
  const frame = { frameId: 0, parentFrameId: -1, documentId: "a", url: "https://user.example" };
  fixture.docs.set(1, [frame]);
  fixture.contents.set("a", (operation) => operation === "hasSelector" ? true : { title: "User" });
  const held = await bridge.dispatch("ownership.set", { owner: "user" });
  assert.equal(held.ownership, "user");
  for (const [method, args] of [["tab.open", {}], ["page.eval", { expr: "location.href" }], ["page.waitFor", { expr: "true" }],
    ["tab.select", { activate: true }], ["page.screenshot", {}], ["tab.close", {}], ["workspace.keep", {}]]) {
    await assert.rejects(bridge.dispatch(method, { clientId: first, tabId: 1, ...args }), (error) => error.pausedByUser === true);
  }
  await assert.rejects(bridge.dispatch("ownership.set", { owner: "agent" }), /cannot unlock/);
  assert.equal((await bridge.dispatch("ui.hidePill")).hidden, false);
  assert.equal((await bridge.dispatch("tab.select", { clientId: first, tabId: 1 })).tabId, 1);
  assert.equal((await bridge.dispatch("page.waitFor", { tabId: 1, selector: "body" })).found, true);
  await bridge.dispatch("runner.release", { clientId: first });
  assert.ok(fixture.tabs.has(tab.tabId));
  const restored = new Controller(fixture.api);
  assert.equal((await restored.dispatch("status")).ownership, "user");
  const sender = { id: fixture.api.runtime.id, frameId: 0, tab: fixture.tabs.get(1), documentId: "a", url: frame.url };
  await assert.rejects(restored.fromContent({ action: "return", ownerStamp: held.ownerStamp }, { ...sender, id: "website" }), /Invalid/);
  await assert.rejects(restored.fromContent({ action: "return", ownerStamp: held.ownerStamp - 1 }, sender), /Stale/);
  await assert.rejects(restored.fromContent({ action: "return", ownerStamp: held.ownerStamp }, { ...sender, documentId: "old" }), /no longer/);
  assert.equal((await restored.fromContent({ action: "return", ownerStamp: held.ownerStamp }, sender)).ownership, "agent");
  await restored.tick();
  assert.equal(fixture.tabs.has(tab.tabId), false);
});

test("group adapters warn about nesting and discard returns observed results", async () => {
  const fixture = fakeChrome();
  const bridge = new Controller(fixture.api);
  const tab = await bridge.dispatch("tab.open", { clientId: first, mode: "group" });
  fixture.tabs.get(tab.tabId).refuseDiscard = true;
  const group = await bridge.dispatch("folder.create", { label: "Phi", tabIds: [2, tab.tabId], kind: "zen-folder", parentFolderId: 99 });
  assert.equal(group.title, "Phi");
  assert.equal(group.token, group.folderId);
  assert.equal(group.parentFolderId, null);
  assert.equal(group.downgraded, true);
  assert.deepEqual(group.tabs.map((item) => item.tabId), [2, tab.tabId]);
  const result = await bridge.dispatch("tab.unload", { tabIds: [1, 2, tab.tabId, 12345] });
  assert.deepEqual(result, { unloadedCount: 1, unloadedTabIds: [2], failedTabIds: [tab.tabId, 12345], skippedTabIds: [1] });
  assert.equal((await bridge.dispatch("folder.unload", { folderId: group.token })).collapsed, true);
  assert.equal((await bridge.dispatch("folder.ungroup", { folderId: group.token })).ungrouped, true);
});

test("frame refs route by active document, filter challenges, and only requested input attaches debugger", async () => {
  const fixture = fakeChrome();
  const bridge = new Controller(fixture.api);
  const main = { frameId: 0, parentFrameId: -1, documentId: "main", url: "https://user.example/" };
  const child = { frameId: 17, parentFrameId: 0, documentId: "child", url: "https://other.example/" };
  const challenge = { frameId: 24, parentFrameId: 0, documentId: "captcha", url: "https://challenges.cloudflare.com/cdn-cgi/challenge-platform/" };
  fixture.docs.set(1, [main, child, challenge]);
  const info = { url: main.url, title: "Main", w: 800, h: 600, challenge: false };
  const box = { index: 0, left: 100, top: 120, width: 400, height: 380, x: 101, y: 121, visible: true, transformed: false };
  fixture.contents.set("main", (operation) => operation === "framePoint" ? true : operation === "info" ? info : operation === "geometry" ? { info, frames: [box] }
    : { info, title: "Main", text: "Main", url: main.url, frames: [box], headings: [], elements: [] });
  fixture.contents.set("child", (operation, args) => {
    if (operation === "geometry") return { index: 0, info: { w: 398, h: 378 }, frames: [] };
    if (operation === "scan") return { info, url: child.url, text: `@${args.framePrefix}5 button Child`, frames: [], headings: [], elements: [{ ref: `${args.framePrefix}5` }] };
    assert.equal(args.target, "@5");
    return operation === "point" ? { x: 20, y: 30 } : { dispatched: true, trusted: false };
  });
  const params = { tabId: 1, clientId: first };
  const scan = await bridge.dispatch("page.scan", params);
  assert.match(scan.text, /@f17_5 button Child/);
  assert.equal(scan.challenge, true);
  assert.equal(fixture.calls.some((entry) => entry[3]?.documentId === "captcha"), false);
  await assert.rejects(bridge.dispatch("page.click", { ...params, clientId: second, target: "@f17_5" }), /foreign/);
  assert.equal((await bridge.dispatch("page.click", { ...params, target: "@f17_5" })).trusted, false);
  assert.equal(fixture.calls.some(([event]) => event === "attach"), false);
  assert.equal((await bridge.dispatch("page.click", { ...params, target: "@f17_5", trusted: true })).trusted, true);
  const mouse = fixture.calls.find(([event, , args]) => event === "Input.dispatchMouseEvent" && args.type === "mousePressed");
  assert.deepEqual([mouse[2].x, mouse[2].y], [121, 151]);
  assert.ok(fixture.calls.some(([event]) => event === "detach"));
  assert.equal((await bridge.dispatch("page.screenshot", params)).base64, "fake-png");
  fixture.docs.set(1, [main, { ...child, documentId: "next" }]);
  await assert.rejects(bridge.dispatch("page.click", { ...params, target: "@f17_5" }), /Stale/);
});

test("JPEG options reach CDP and file input selection always detaches and cleans the marker", async () => {
  const fixture = loadFixture();
  const bridge = new Controller(fixture.api);
  let marker;
  fixture.contents.set("load", (operation, args) => {
    if (operation === "markFile") marker = args.marker;
    if (operation === "unmarkFile") marker = null;
    return {};
  });
  const params = { tabId: 1, files: ["/tmp/test.txt"], target: "#file", detach: false };
  assert.equal((await bridge.dispatch("page.screenshot", { tabId: 1, format: "jpeg" })).format, "jpeg");
  assert.equal(fixture.calls.find(([event]) => event === "Page.captureScreenshot")[2].quality, 82);
  await assert.rejects(bridge.dispatch("page.screenshot", { tabId: 1, quality: 0 }), /quality/);
  let uploads = 0;
  fixture.api.debugger.sendCommand = async (target, method, args) => {
    if (method === "DOM.getDocument") return { root: { shadowRoots: [{ nodeId: 9, localName: "input", attributes: [marker, ""] }] } };
    assert.equal(method, "DOM.setFileInputFiles");
    assert.deepEqual(args, { nodeId: 9, files: params.files });
    if (++uploads === 2) throw Error("File refused");
  };
  await assert.rejects(bridge.dispatch("page.uploadFiles", { ...params, files: ["relative"] }), /absolute/);
  assert.equal((await bridge.dispatch("page.uploadFiles", params)).uploaded, 1);
  assert.equal(marker, null);
  await assert.rejects(bridge.dispatch("page.uploadFiles", params), /File refused/);
  assert.equal(marker, null);
  assert.equal(fixture.calls.filter(([event]) => event === "detach").length, 3);
  await bridge.dispatch("ownership.set", { owner: "user" });
  await assert.rejects(bridge.dispatch("page.uploadFiles", params), (error) => error.pausedByUser);
});

test("nested anonymous frames stay rooted in HTTP(S) and trusted input scrolls each clipped ancestor", async () => {
  const fixture = fakeChrome();
  const bridge = new Controller(fixture.api);
  const params = { tabId: 1, clientId: first };
  const main = { frameId: 0, parentFrameId: -1, documentId: "root", url: "https://main.example/" };
  const cross = { frameId: 7, parentFrameId: 0, documentId: "cross", url: "https://cross.example/" };
  const blank = { frameId: 8, parentFrameId: 7, documentId: "blank", url: "about:blank" };
  const srcdoc = { frameId: 9, parentFrameId: 8, documentId: "srcdoc", url: "about:srcdoc" };
  const blocked = { frameId: 10, parentFrameId: 8, documentId: "blocked", url: "about:srcdoc" };
  const unsafe = { frameId: 11, parentFrameId: 8, documentId: "unsafe", url: "data:text/html,unsafe" };
  const docs = [main, cross, blank, srcdoc, blocked, unsafe];
  fixture.docs.set(1, docs);
  let covered = false;
  const reset = [];
  for (const [position, frame] of [main, cross, blank, srcdoc].entries()) {
    const offscreen = { index: 0, left: 50, top: 900, x: 51, y: 901, width: 500, height: 400, visible: true, transformed: false };
    const placed = { ...offscreen, top: 35, y: 36 };
    let box = offscreen;
    reset.push(() => { box = offscreen; });
    const info = { url: frame.url, w: 800 - position * 100, h: 600 - position * 100, challenge: false };
    fixture.contents.set(frame.documentId, (operation, args) => {
      const frames = position === 3 ? [] : [box, ...(position === 2 ? [{ index: 1, challenge: true }] : [])];
      if (operation === "info") return info;
      if (operation === "geometry") return { index: position === 0 ? -1 : 0, info, frames };
      if (operation === "scan") {
        if (args.within) assert.equal(args.within, "@4");
        const ref = `${args.framePrefix}4`;
        return { info, frames, headings: [], url: frame.url, title: "", text: position === 3 ? `@${ref} button Nested` : "",
          elements: position === 3 ? [{ ref }] : [] };
      }
      if (operation === "point") { assert.equal(args.target, "@4"); return { x: 10, y: 20 }; }
      if (operation === "frameScroll") { assert.equal(args.index, 0); box = placed; return { info, box }; }
      if (operation === "framePoint") return !covered;
      throw new Error(`Unexpected ${operation}`);
    });
  }
  fixture.contents.set("blocked", (operation) => { assert.equal(operation, "geometry"); return { index: 1 }; });
  const scan = await bridge.dispatch("page.scan", { ...params, viewportOnly: false });
  assert.match(scan.text, /@f9_4 button Nested/);
  assert.equal(scan.challenge, true);
  assert.ok(!fixture.calls.some((entry) => entry[3]?.documentId === "unsafe"));
  assert.match((await bridge.dispatch("page.scan", { ...params, within: "@f9_4" })).text, /@f9_4/);
  const target = { ...params, target: "@f9_4", trusted: true };
  await assert.rejects(bridge.dispatch("page.click", { ...target, scrollIntoView: false }), /clipped/);
  assert.ok(!fixture.calls.some((entry) => entry[2] === "frameScroll" || entry[0] === "attach"));
  assert.equal((await bridge.dispatch("page.click", target)).trusted, true);
  assert.deepEqual(fixture.calls.filter((entry) => entry[2] === "frameScroll").map((entry) => entry[3].documentId), ["blank", "cross", "root"]);
  const mouse = fixture.calls.find(([event, , args]) => event === "Input.dispatchMouseEvent" && args.type === "mousePressed");
  assert.deepEqual([mouse[2].x, mouse[2].y], [163, 128]);
  fixture.calls.length = 0;
  for (const restore of reset) restore();
  covered = true;
  await assert.rejects(bridge.dispatch("page.click", target), /covered/);
  assert.ok(!fixture.calls.some(([event]) => event === "attach"));
  fixture.docs.set(1, [main, { ...cross, url: "https://challenge.example/captcha" }, blank, srcdoc]);
  await assert.rejects(bridge.dispatch("page.click", target), /Stale/);
  fixture.docs.set(1, [{ ...main, url: "about:blank" }, cross, blank, srcdoc]);
  assert.deepEqual((await bridge.dispatch("page.scan", params)).elements, []);
});

test("popup child tabs spawned from active agent tabs are tracked and cleaned up without touching user tabs", async () => {
  const fixture = fakeChrome();
  let now = 100;
  const bridge = new Controller(fixture.api, () => now);
  const args = { clientId: first };
  const workspace = await bridge.dispatch("workspace.enter", { ...args, name: "🤖 Agent" });
  const parent = await bridge.dispatch("tab.open", { ...args, workspaceId: workspace.id, url: "https://sspai.com/" });
  const child = { id: 90, openerTabId: parent.tabId, windowId: 1, groupId: parent.groupId, incognito: false, active: false, status: "complete", url: "https://sspai.com/post/120108" };
  child.groupId = -1;
  fixture.tabs.set(child.id, child);
  await bridge.onTabCreated(child);
  assert.equal(child.groupId, parent.groupId);
  assert.equal(fixture.groups.get(parent.groupId).collapsed, true);
  await bridge.onTabCreated({ ...child, id: 92 });
  assert.ok(!bridge.workspaces.forTab(92));
  const userChild = { id: 91, openerTabId: 1, windowId: 1, groupId: parent.groupId, incognito: false, active: false, status: "complete", url: "https://user.example/child" };
  fixture.tabs.set(userChild.id, userChild);
  await bridge.onTabCreated(userChild);
  await bridge.dispatch("runner.release", { ...args, workspaceId: workspace.id });
  assert.equal(fixture.tabs.has(parent.tabId), false, "Agent parent tab should be closed");
  assert.equal(fixture.tabs.has(child.id), false, "Popup child tab from active agent tab should be closed");
  assert.equal(fixture.tabs.has(userChild.id), true, "User-opened tab must never be closed");
});

test("selector and visible text retry only navigation failures, even during lazy injection", async () => {
  for (const args of [{ selector: "#done" }, { text: "提交成功", ignoreCase: true }]) {
    const fixture = loadFixture();
    const bridge = new Controller(fixture.api);
    let sends = 0, injections = 0;
    fixture.api.tabs.sendMessage = async (id, message) => {
      assert.equal(message.operation, args.text ? "hasText" : "hasSelector");
      if (++sends === 1) throw Error(bfcache);
      if (sends === 2) throw Error("Could not establish connection. Receiving end does not exist.");
      if (sends === 3) throw Error("Frame with id 3 was removed");
      if (sends === 4) throw Error(missingMain);
      if (sends === 5) throw Error("The message port closed before a response was received");
      return { ok: true, result: true };
    };
    fixture.api.scripting = { async executeScript() { injections++; throw Error("No document with id x in tab with id 1"); } };
    const wait = () => bridge.dispatch("page.waitFor", { tabId: 1, ...args, timeoutMs: 1800 });
    assert.deepEqual(await wait(), { found: true });
    assert.equal(injections, 1);
    fixture.api.tabs.sendMessage = async () => ({ ok: false, error: "No frame with id 9", pausedByUser: true });
    await assert.rejects(wait(), (error) => error.pausedByUser);
    fixture.api.tabs.sendMessage = async () => { throw Error("Syntax error"); };
    await assert.rejects(wait(), /Syntax error/);
  }
});

test("URL waits poll tabs without scripting; declarative waits remain read-only during takeover", async () => {
  const fixture = loadFixture();
  const bridge = new Controller(fixture.api);
  await bridge.dispatch("ownership.set", { owner: "user" });
  const original = fixture.api.tabs.get;
  let count = 0;
  fixture.api.tabs.get = async (id) => {
    if (++count === 2) throw Error("No frame with id 0");
    if (count === 4) fixture.tab.url = "https://example.test/done";
    return original(id);
  };
  assert.deepEqual(await bridge.dispatch("page.waitFor", { tabId: 1, url: "/done", urlRegex: "done$", timeoutMs: 1500 }), { found: true });
  assert.equal(count, 4);
  fixture.contents.set("load", (operation) => operation === "hasText");
  assert.equal((await bridge.dispatch("page.waitFor", { tabId: 1, text: "成功" })).found, true);
  await assert.rejects(bridge.dispatch("page.waitFor", { tabId: 1, urlRegex: "[" }), SyntaxError);
});

test("kept workspace only auto-closes temporary runner tabs and child tabs on release or expiry", async () => {
  const fixture = fakeChrome();
  let now = 100;
  const bridge = new Controller(fixture.api, () => now);
  const owner = "runner-keep";
  const workspace = await bridge.dispatch("workspace.enter", { clientId: owner, name: "Agent" });
  const kept = await bridge.dispatch("tab.open", { clientId: owner, workspaceId: workspace.id, url: "https://kept.example/" });
  assert.equal((await bridge.dispatch("workspace.keep", { clientId: owner, workspaceId: workspace.id })).kept, true);
  await bridge.dispatch("runner.release", { clientId: owner, workspaceId: workspace.id });

  const temp = await bridge.dispatch("tab.open", { clientId: second, workspaceId: workspace.id, url: "https://temp.example/" });
  const child = { id: 90, openerTabId: temp.tabId, windowId: 1, groupId: -1, incognito: false, active: false, status: "complete", url: "https://temp.example/child" };
  fixture.tabs.set(child.id, child);
  await bridge.onTabCreated(child);
  assert.ok(bridge.workspaces.forTab(child.id));
  await bridge.dispatch("runner.release", { clientId: second, workspaceId: workspace.id });
  assert.equal(fixture.tabs.has(temp.tabId), false);
  assert.equal(fixture.tabs.has(child.id), false);
  assert.equal(fixture.tabs.has(kept.tabId), true);
  let listed = await bridge.dispatch("workspace.list");
  assert.equal(listed.workspaces.length, 1);
  assert.deepEqual(listed.workspaces[0].tabIds, [kept.tabId]);
  assert.equal(listed.workspaces[0].ephemeral, false);

  const third = "runner-three";
  const expiring = await bridge.dispatch("tab.open", { clientId: third, workspaceId: workspace.id, url: "https://expire.example/" });
  const childTwo = { id: 91, openerTabId: expiring.tabId, windowId: 1, groupId: -1, incognito: false, active: false, status: "complete", url: "https://expire.example/child" };
  fixture.tabs.set(childTwo.id, childTwo);
  await bridge.onTabCreated(childTwo);
  now += LEASE_MS * 2;
  await bridge.tick();
  assert.equal(fixture.tabs.has(expiring.tabId), false);
  assert.equal(fixture.tabs.has(childTwo.id), false);
  assert.equal(fixture.tabs.has(kept.tabId), true);
  listed = await bridge.dispatch("workspace.list");
  assert.equal(listed.workspaces.length, 1);
  assert.deepEqual(listed.workspaces[0].tabIds, [kept.tabId]);
});

test("temporary runner tabs are promoted when kept by workspace.keep or release keepWorkspace", async () => {
  const fixture = fakeChrome();
  let now = 0;
  const bridge = new Controller(fixture.api, () => now);
  const owner = "runner-keep";
  const workspace = await bridge.dispatch("workspace.enter", { clientId: owner, name: "Agent" });
  const kept = await bridge.dispatch("tab.open", { clientId: owner, workspaceId: workspace.id, url: "https://kept.example/" });
  await bridge.dispatch("workspace.keep", { clientId: owner, workspaceId: workspace.id });
  await bridge.dispatch("runner.release", { clientId: owner, workspaceId: workspace.id });

  const viaKeep = await bridge.dispatch("tab.open", { clientId: second, workspaceId: workspace.id, url: "https://keep.example/" });
  assert.equal((await bridge.dispatch("workspace.keep", { clientId: second, workspaceId: workspace.id })).kept, true);
  await bridge.dispatch("runner.release", { clientId: second, workspaceId: workspace.id });
  assert.equal(fixture.tabs.has(viaKeep.tabId), true);

  const third = "runner-three";
  const viaRelease = await bridge.dispatch("tab.open", { clientId: third, workspaceId: workspace.id, url: "https://release.example/" });
  await bridge.dispatch("runner.release", { clientId: third, workspaceId: workspace.id, keepWorkspace: true });
  assert.equal(fixture.tabs.has(viaRelease.tabId), true);
  now += LEASE_MS * 2;
  await bridge.tick();
  assert.equal(fixture.tabs.has(kept.tabId), true);
  assert.equal(fixture.tabs.has(viaKeep.tabId), true);
  assert.equal(fixture.tabs.has(viaRelease.tabId), true);
  const listed = await bridge.dispatch("workspace.list");
  assert.equal(listed.workspaces.length, 1);
  assert.deepEqual(listed.workspaces[0].tabIds, [kept.tabId, viaKeep.tabId, viaRelease.tabId]);
});

test("empty kept workspaces are reclaimed after their tabs close and leases end", async () => {
  const fixture = fakeChrome();
  let now = 0;
  const bridge = new Controller(fixture.api, () => now);
  const owner = "runner-keep";

  const first = await bridge.dispatch("workspace.enter", { clientId: owner, name: "Agent" });
  const firstTab = await bridge.dispatch("tab.open", { clientId: owner, workspaceId: first.id, url: "https://one.example/" });
  await bridge.dispatch("workspace.keep", { clientId: owner, workspaceId: first.id });
  await bridge.dispatch("runner.release", { clientId: owner, workspaceId: first.id, keepWorkspace: true });
  await bridge.dispatch("tab.close", { clientId: owner, tabId: firstTab.tabId });
  assert.deepEqual((await bridge.dispatch("workspace.list")).workspaces, []);

  const secondWorkspace = await bridge.dispatch("workspace.enter", { clientId: owner, name: "Agent" });
  const secondTab = await bridge.dispatch("tab.open", { clientId: owner, workspaceId: secondWorkspace.id, url: "https://two.example/" });
  await bridge.dispatch("workspace.keep", { clientId: owner, workspaceId: secondWorkspace.id });
  await bridge.dispatch("runner.release", { clientId: owner, workspaceId: secondWorkspace.id, keepWorkspace: true });
  await fixture.api.tabs.remove(secondTab.tabId);
  await bridge.onTabRemoved(secondTab.tabId);
  assert.deepEqual((await bridge.dispatch("workspace.list")).workspaces, []);

  const thirdWorkspace = await bridge.dispatch("workspace.enter", { clientId: owner, name: "Agent" });
  const thirdTab = await bridge.dispatch("tab.open", { clientId: owner, workspaceId: thirdWorkspace.id, url: "https://three.example/" });
  await bridge.dispatch("workspace.keep", { clientId: owner, workspaceId: thirdWorkspace.id });
  await bridge.dispatch("tab.close", { clientId: owner, tabId: thirdTab.tabId });
  assert.equal((await bridge.dispatch("workspace.list")).workspaces.length, 1, "active lease keeps the empty workspace until it expires");
  now += LEASE_MS * 2;
  await bridge.tick();
  assert.deepEqual((await bridge.dispatch("workspace.list")).workspaces, []);
});

test("tabs opened in a non-ephemeral workspace stay alive when their runner releases with keepWorkspace false", async () => {
  const fixture = fakeChrome();
  const bridge = new Controller(fixture.api, () => 0);
  const keeper = "runner-keep-enter";
  const temp = "runner-temp-enter";
  const workspace = await bridge.dispatch("workspace.enter", { clientId: keeper, name: "KeepWork", ephemeral: false });
  assert.equal(workspace.ephemeral, false);
  const keptTab = await bridge.dispatch("tab.open", { clientId: keeper, workspaceId: workspace.id, url: "https://kept-work.example/" });
  const tempTab = await bridge.dispatch("tab.open", { clientId: temp, workspaceId: workspace.id, url: "https://temp-work.example/" });

  await bridge.dispatch("runner.release", { clientId: keeper, workspaceId: workspace.id, keepWorkspace: false });
  assert.equal(fixture.tabs.has(keptTab.tabId), true, "non-ephemeral workspace tab survives keepWorkspace false release");
  assert.equal(fixture.tabs.has(tempTab.tabId), true, "other runner's tab still has an active lease");

  await bridge.dispatch("runner.release", { clientId: temp, workspaceId: workspace.id, keepWorkspace: false });
  assert.equal(fixture.tabs.has(keptTab.tabId), true, "kept tab still alive");
  assert.equal(fixture.tabs.has(tempTab.tabId), false, "temporary runner tab is closed on release");
  const listed = await bridge.dispatch("workspace.list");
  assert.equal(listed.workspaces.length, 1);
  assert.deepEqual(listed.workspaces[0].tabIds, [keptTab.tabId]);
  assert.equal(listed.workspaces[0].ephemeral, false);
});
