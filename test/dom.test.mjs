import assert from "node:assert/strict";
import { test } from "node:test";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { findChrome, findChromeLinux, findChromeMac } from "../install-checks.mjs";
import { isolatedTemp } from "../tools/probe-native.mjs";

const macChrome = process.platform === "darwin" && findChromeMac(homedir());
const chrome = macChrome ? join(macChrome, "Contents", "MacOS", "Google Chrome") :
  process.platform === "linux" ? findChromeLinux() : findChrome();

test("Chromium DOM: snapshots, closed shadow, frame scrolling, independent refs and protected capsule", {
  timeout: 35_000, skip: !chrome && "No Chrome executable at standard paths",
}, async (t) => {
  const temp = isolatedTemp("chrome-agent-dom-");
  t.after(temp.cleanup);
  const core = readFileSync(new URL("../extension/content-core.js", import.meta.url), "utf8");
  const content = readFileSync(new URL("../extension/content.js", import.meta.url), "utf8");
  const fixture = join(temp.directory, "fixture.html");
  writeFileSync(fixture, `<!doctype html><meta charset="utf-8"><title>DOM Probe</title>
<h1>Browser DOM</h1><div id="contents" style="display:contents">Contents text<button id="flattened" style="display:contents">Flat button</button></div>
<svg width="0" height="0"><path d="M0 0"/></svg>
<div id="shadow-host"></div><input id="react" value="old"><div style="position:absolute;top:1500px">Below viewport</div>
<h2><a id="article-title" href="#article">Nested article title</a></h2>
<div id="container" tabindex="0" onclick=""><span><button id="nested">Nested control</button></span></div>
<input type="submit" value="Save form"><input type="reset" value="Reset form"><input type="button" value="Plain button">
<label for="labelled">Explicit label</label><input id="labelled" type="button" value="Fallback value">
<input type="button" aria-label="ARIA label" value="Another fallback"><input id="private" type="text" value="hidden input value">
<main><div id="closed-host"></div><div class="cf-turnstile" id="blocked-host"></div></main>
<div id="buffer" style="position:absolute;top:0">Buffered Range</div>
<iframe title="reCAPTCHA" style="width:100px;height:40px" srcdoc="&lt;button&gt;Protected&lt;/button&gt;"></iframe>
<iframe id="offscreen-frame" style="position:absolute;top:1700px;width:180px;height:60px" srcdoc="fixture"></iframe>
<pre id="result"></pre>
<script>
const relayed = [];
let listen;
const closed = new WeakMap();
const attachShadow = Element.prototype.attachShadow;
Element.prototype.attachShadow = function (init) { const shadow = attachShadow.call(this, init); closed.set(this, shadow); return shadow; };
const shadowLookups = new Set();
globalThis.chrome = { dom: { openOrClosedShadowRoot: element => {
  shadowLookups.add(element);
  if (!(element instanceof HTMLElement)) throw new TypeError("Error in invocation of dom.openOrClosedShadowRoot(HTMLElement element)");
  return closed.get(element);
} },
  runtime: { id: 'probe', onMessage: { addListener: fn => { listen = fn } },
  sendMessage: async (message) => { if (message.action !== 'state') relayed.push(message.action); return { ownership: 'agent', ownerStamp: 1, visible: true } } } };
const root = document.querySelector('#shadow-host').attachShadow({ mode: 'open' });
root.innerHTML = '<button id="shadow">Shadow button</button>';
const closedHost = document.querySelector('#closed-host');
const closedRoot = closedHost.attachShadow({ mode: 'closed' });
closedRoot.innerHTML = '<p>Closed article prose</p><input id="closed-input" aria-label="Closed editor"><button id="closed-button">Closed button</button>';
const blockedHost = document.querySelector('#blocked-host');
blockedHost.attachShadow({ mode: 'closed' }).innerHTML = '<button id="blocked-button">Protected shadow control</button>';
document.querySelector('#buffer').style.top = (innerHeight + 80) + 'px';
const assert = (value, name) => { if (!value) throw Error(name) };
</script>
<script>${core}</script><script>${content}</script><script>
queueMicrotask(() => {
  try {
    const dom = globalThis.__chromeAgentDOM;
    const snapshot = dom.scan({ viewportOnly: true });
    assert(snapshot.text.includes('Contents text'), 'display:contents text');
    assert(snapshot.elements.some(item => item.name === 'Flat button'), 'display:contents control');
    assert(snapshot.elements.some(item => item.name === 'Shadow button'), 'open shadow control');
    const named = name => snapshot.elements.find(item => item.name === name);
    assert(named('Nested article title')?.tag === 'a' && snapshot.headings.some(item => item.text === 'Nested article title'), 'heading child gets ref');
    assert(snapshot.text.split('Nested article title').length === 2, 'heading title emitted once');
    assert(snapshot.elements.some(item => item.tag === 'div' && item.name === 'Nested control') &&
      snapshot.elements.some(item => item.tag === 'button' && item.name === 'Nested control'), 'interactive parent and child get refs');
    assert(snapshot.text.split('Nested control').length === 2, 'interactive parent name emitted once');
    for (const name of ['Save form', 'Reset form', 'Plain button', 'Explicit label', 'ARIA label']) {
      assert(snapshot.elements.some(item => item.tag === 'input' && item.name === name), name);
    }
    assert(!named('hidden input value'), 'text input value stays out of names');
    const form = document.createElement('section');
    form.id = 'controls';
    form.innerHTML = '<input type="password" value="secret-never-show"><input type="checkbox" checked><textarea readonly>中文   输入</textarea><select id="city"><option value="1">广州</option><option value="2">深  圳</option></select><button id="spa" aria-expanded="false">展开</button><div id="editor" contenteditable></div><div hidden>不可见文字</div>';
    document.body.append(form);
    const state = dom.scan({ within: '#controls', viewportOnly: false });
    assert(!JSON.stringify(state).includes('secret-never-show') && state.text.includes('[password]'), 'masked password');
    assert(state.text.includes('[checked]') && state.text.includes('[readonly]') && state.text.includes('[val="中文 输入"]') && state.text.includes('[selected="广州"]') && state.text.includes('[collapsed]'), 'state markers');
    assert(state.elements.some(item => item.expanded === false) && state.elements.some(item => item.checked) && state.elements.some(item => item.selectedText === '广州'), 'structured state');
    assert(dom.hasText({ text: 'closed ARTICLE', ignoreCase: true }) && !dom.hasText({ text: '不可见文字' }), 'visible shadow text');
    const events = [];
    const spa = document.querySelector('#spa');
    for (const type of ['pointerdown','mousedown','pointerup','mouseup','click']) spa.addEventListener(type, event => events.push(event.type));
    dom.interact('click', { target: '#spa' });
    assert(events.join() === 'pointerdown,mousedown,pointerup,mouseup,click', 'SPA pointer order');
    dom.interact('selectOption', { target: '#city', value: '深 圳' });
    assert(document.querySelector('#city').value === '2', 'option by label');
    dom.interact('fill', { target: '#city', value: '1' });
    let rejected = false;
    try { dom.interact('fill', { target: '#city', value: 'missing' }); } catch { rejected = true; }
    assert(rejected && document.querySelector('#city').value === '1', 'unmatched option preserved');
    const changes = [];
    for (const type of ['beforeinput','input','change']) document.querySelector('#editor').addEventListener(type, event => changes.push(event.type + ':' + (event.data || '')));
    dom.interact('fill', { target: '#editor', value: '中文' });
    assert(changes.join() === 'beforeinput:中文,input:中文,change:', 'contenteditable InputEvent');
    form.innerHTML = '<div class="TRS_Editor"><div role="navigation">导航</div><p>政务正文示例</p></div>';
    const mainNode = document.querySelector('main');
    mainNode.replaceWith(form);
    assert(dom.readerArticle().text === '政务正文示例', 'Chinese article and role exclusions');
    form.replaceWith(mainNode);
    const closedButton = closedRoot.querySelector('#closed-button');
    assert(!closedHost.shadowRoot && named('Closed button') && dom.resolve('#closed-button') === closedButton, 'closed scan and selector');
    const buttonRect = closedButton.getBoundingClientRect();
    const buttonPoint = { x: buttonRect.x + buttonRect.width / 2, y: buttonRect.y + buttonRect.height / 2 };
    assert(dom.resolve(buttonPoint) === closedButton && dom.interact('point', { target: '#closed-button' }).x === buttonPoint.x, 'closed point hit');
    assert(dom.readerArticle().text.includes('Closed article prose'), 'closed article reader');
    assert(!dom.hasSelector('#blocked-button') && !shadowLookups.has(blockedHost), 'blocked shadow never opened');
    dom.interact('focus', { target: '#closed-input' });
    dom.interact('type', { text: 'typed inside' });
    assert(closedRoot.querySelector('#closed-input').value === 'typed inside', 'closed focus resolution');
    const firstClient = dom.scan({ clientId: 'first', within: '#container' });
    const nestedRef = '@' + firstClient.elements.find(item => item.tag === 'button').ref;
    dom.scan({ clientId: 'second', within: '#closed-button' });
    const nestedButton = document.querySelector('#nested');
    assert(dom.resolve(nestedRef) === nestedButton, 'another client scan preserves connected ref');
    nestedButton.remove();
    dom.scan({ clientId: 'second', within: '#closed-button' });
    let stale = false;
    try { dom.resolve(nestedRef); } catch { stale = true; }
    assert(stale, 'disconnected ref pruned');
    document.querySelector('#container span').append(nestedButton);
    assert('@' + dom.scan({ clientId: 'first', within: '#container' }).elements.find(item => item.tag === 'button').ref === nestedRef, 'stable ID on reconnect');
    assert(snapshot.text.includes('Buffered Range'), '120px text buffer');
    assert(!dom.scan({ viewportOnly: true, bufferPx: 0 }).text.includes('Buffered Range'), 'Range rejects off-screen text without buffer');
    assert(!snapshot.text.includes('Below viewport') && dom.scan({ viewportOnly: false }).text.includes('Below viewport'), 'viewport vs. full page');
    assert(![...document.querySelectorAll('svg, path')].some(element => shadowLookups.has(element)), 'SVG nodes never reach Chrome shadow API');
    assert(snapshot.challenge && snapshot.frames.some(frame => frame.challenge), 'CAPTCHA detected and omitted');
    assert(!snapshot.text.includes('Protected') && !dom.hasSelector('iframe[title="reCAPTCHA"]'), 'CAPTCHA omitted in text and selector');
    const input = document.querySelector('#react');
    let calls = 0;
    Object.defineProperty(input, 'value', { configurable: true, get: () => 'wrapped', set: () => { throw Error('framework own setter invoked') } });
    input.addEventListener('input', () => calls++);
    input.addEventListener('change', () => calls++);
    dom.interact('fill', { target: '#react', value: '新值' });
    assert(Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').get.call(input) === '新值' && calls === 2, 'native setter + events');
    const pill = [...document.documentElement.children].find(item => item.style.zIndex === '2147483647');
    assert(pill && pill.shadowRoot === null, 'closed capsule');
    const pillButton = closed.get(pill).querySelector('button');
    const pillRect = pillButton.getBoundingClientRect();
    let pillBlocked = false;
    try { dom.resolve({ x: pillRect.x + pillRect.width / 2, y: pillRect.y + pillRect.height / 2 }); } catch { pillBlocked = true; }
    assert(pillBlocked && !dom.hasSelector('span[role="status"]') && !shadowLookups.has(pill), 'capsule shadow never opened');
    pillButton.click();
    pill.click();
    assert(relayed.length === 0, 'synthetic host click did not relay unlock');
    pill.remove();
    queueMicrotask(() => {
      try {
        assert(pill.isConnected, 'capsule restored after removal');
        pill.style.display = 'none';
        queueMicrotask(() => {
          try {
            assert(pill.style.display === 'block', 'capsule restored after style change');
            listen({ channel: 'chrome-agent-pill', ownership: 'user', ownerStamp: 2, visible: true }, { id: 'probe' }, () => {});
            let response;
            listen({ channel: 'chrome-agent-page', operation: 'click', args: { target: '#flattened' } }, { id: 'probe' }, value => response = value);
            assert(response.pausedByUser === true, 'content script honors takeover');
            const frame = document.querySelector('#offscreen-frame');
            const index = Array.from(window.frames).findIndex(child => child === frame.contentWindow);
            assert(index >= 0 && dom.frames().some(box => box.index === index && box.top > innerHeight), 'iframe discovered offscreen');
            listen({ channel: 'chrome-agent-page', operation: 'frameScroll', args: { index } }, { id: 'probe' }, value => response = value);
            assert(response.pausedByUser === true && window.scrollY === 0, 'takeover prevents frame scroll');
            listen({ channel: 'chrome-agent-pill', ownership: 'agent', ownerStamp: 3, visible: true }, { id: 'probe' }, () => {});
            listen({ channel: 'chrome-agent-page', operation: 'frameScroll', args: { index } }, { id: 'probe' }, value => response = value);
            const box = response.result?.box;
            assert(response.ok && box?.top >= 0 && box.top < innerHeight && window.scrollY > 0, 'frame scroll recomputes geometry');
            assert(dom.verifyFramePoint({ index, x: box.x + 5, y: box.y + 5 }), 'verify scrolled frame point');
            document.querySelector('#result').textContent = 'DOM_PROBE_PASS';
          } catch (error) { document.querySelector('#result').textContent = 'DOM_PROBE_FAIL: ' + error.message }
        });
      } catch (error) { document.querySelector('#result').textContent = 'DOM_PROBE_FAIL: ' + error.message }
    });
  } catch (error) { document.querySelector('#result').textContent = 'DOM_PROBE_FAIL: ' + error.message }
});
</script>`, "utf8");
  const { stdout } = await promisify(execFile)(chrome, ["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--window-size=900,700",
    "--disable-background-networking", `--user-data-dir=${join(temp.directory, "profile")}`, "--dump-dom", pathToFileURL(fixture).href], { timeout: 12_000, windowsHide: true });
  const result = stdout.match(/<pre id="result">([^<]*)<\/pre>/)?.[1];
  assert.equal(result, "DOM_PROBE_PASS");
});
