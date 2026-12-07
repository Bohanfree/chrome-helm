import assert from "node:assert/strict";
import { test } from "node:test";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { findChrome } from "../install-checks.mjs";
import { isolatedTemp } from "../tools/probe-native.mjs";

const chrome = findChrome();

test("Chromium DOM: buffered Range text, display:contents, open shadow, CAPTCHA filter, native value setter and protected capsule", {
  timeout: 35_000, skip: !chrome && "No Chrome executable at standard paths",
}, async (t) => {
  const temp = isolatedTemp("chrome-agent-dom-");
  t.after(temp.cleanup);
  const core = readFileSync(new URL("../extension/content-core.js", import.meta.url), "utf8");
  const content = readFileSync(new URL("../extension/content.js", import.meta.url), "utf8");
  const fixture = join(temp.directory, "fixture.html");
  writeFileSync(fixture, `<!doctype html><meta charset="utf-8"><title>DOM Probe</title>
<h1>Browser DOM</h1><div id="contents" style="display:contents">Contents text<button id="flattened" style="display:contents">Flat button</button></div>
<div id="shadow-host"></div><input id="react" value="old"><div style="position:absolute;top:1500px">Below viewport</div>
<div id="buffer" style="position:absolute;top:0">Buffered Range</div>
<iframe title="reCAPTCHA" style="width:100px;height:40px" srcdoc="&lt;button&gt;Protected&lt;/button&gt;"></iframe>
<pre id="result"></pre>
<script>
const relayed = [];
let listen;
const chrome = { runtime: { id: 'probe', onMessage: { addListener: fn => { listen = fn } },
  sendMessage: async (message) => { if (message.action !== 'state') relayed.push(message.action); return { ownership: 'agent', ownerStamp: 1, visible: true } } } };
const root = document.querySelector('#shadow-host').attachShadow({ mode: 'open' });
root.innerHTML = '<button id="shadow">Shadow button</button>';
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
    assert(snapshot.text.includes('Buffered Range'), '120px text buffer');
    assert(!dom.scan({ viewportOnly: true, bufferPx: 0 }).text.includes('Buffered Range'), 'Range rejects off-screen text without buffer');
    assert(!snapshot.text.includes('Below viewport') && dom.scan({ viewportOnly: false }).text.includes('Below viewport'), 'viewport vs. full page');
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
