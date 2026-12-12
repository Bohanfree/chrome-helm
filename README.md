# ChromeHelm

[English](README.md) | [简体中文](README.zh-CN.md)

**Let AI take the helm of your everyday Google Chrome — fast, 90%+ leaner on tokens, and silently running in a collapsed tab group (or an unfocused background window), without `--remote-debugging-port`, without binary patches, and without switching to a third-party browser fork.**

ChromeHelm (`v1.2.1`) connects your logged-in Chrome profile on **Windows**, **macOS**, and **Linux** to a Manifest V3 extension, a local Node.js Native Messaging Host and the `chrome-browser` Skill. Ordinary DOM actions do not attach a debugger. Screenshots, file selection and explicit trusted actions can display a temporary debugging banner.

**New in 1.2.1:** waits reacquire the main document after BFCache channel closures and transient frame gaps. `auto` no longer reports a short timeout as a stable document.

**New in 1.2.0:** background child tabs join the agent group. Snapshots include form state but mask password values. `selectOption(target, valueOrLabel)` and `fill()` match select values before labels. Use `waitFor({ text: 'Saved', ignoreCase: true })`, `waitFor({ url: '/done' })` or `waitFor({ urlRegex: '/done$' })` across navigations without eval. `readerArticle()` recognizes Chinese news and government page layouts. Large results are chunked up to 64 MiB.

Use `screenshot(null, { format: 'jpeg', quality: 82 })` for a buffer or pass a path to save it. PNG is the default. `uploadFiles('#attachment', [absolutePath])` selects local files with the existing debugger permission and always detaches. Only select explicitly authorized files: the site can upload them immediately.

![ChromeHelm v1.2.1 vs FirefoxHelm (Zen) vs Ego Lite vs Phi 13-Site Benchmark](assets/benchmark-13sites-en.png)

---

## Key Capabilities

| Capability | What You Get in Practice |
|---|---|
| **Zero-Migration Stock Chrome** | Directly inherits your existing logins, cookies, extensions, proxy config, and native Chrome Sync. Zero cookie copying, zero binary patching, and **survives Chrome auto-updates**. |
| **Silent Background Tab Group** | Opens temporary pages in a collapsed `🤖 Agent` tab group (`active: false`) in your current window by default (`mode: 'group'`), without stealing focus. Automatically tracks `target="_blank"` child tabs (`openerTabId`) and closes temporary tabs on exit without ever touching your own tabs. (Optional `{ mode: 'window' }` separate unfocused `1280×800` background window also supported.) |
| **Ultra-Low-Token Deep DOM Reading** | `viewportSnapshot()` scans the visible viewport—piercing **open & closed page Shadow DOM** as well as cross-origin, `about:blank`, and `about:srcdoc` child frames beneath HTTP(S)—emitting compact `@f17_5` refs; `readerArticle()` extracts clean article text. |
| **Millisecond Banner-Free Actions + Smart Load Settle** | Default DOM `click`, `fill`, and `scroll` run in **3–7 ms** without attaching `chrome.debugger` (**no yellow debugging banner**). Default `waitUntil: 'auto'` settles shortly after `interactive` so heavy e-commerce and portal pages don't stall on slow trackers/ads. |
| **On-Demand Screenshot & Native Input** | Supports `screenshot()` and `{ trusted: true }` hardware-level input (auto-scrolling off-screen ancestor iframes into view), detaching the debugger immediately after the call. |
| **Tamper-Resistant Human Takeover** | Closed Shadow DOM bottom-right capsule (`👤 你正在接管` / `交还 Agent`). On login or verification walls, RPC can lock control to the user — **never unlock itself**; only your real click returns control to the Agent. |
| **One-Command Multi-Agent Skill** | Installer syncs the `chrome-browser` Skill (`runner.mjs` batched execution + 61 helpers) to `.agents`, `.codex`, `.claude`, `.pi/agent`, and `.gemini/antigravity`. |

---

## Real-World Benchmark: ChromeHelm v1.2.1 vs FirefoxHelm (Zen) vs Ego Lite vs Phi (13 Sites, Same Machine)

Tested on the same Apple Silicon Mac mini (ARM64, no system proxy, 52 runs total; **ChromeHelm `v1.2.1` & FirefoxHelm · Zen `1.26b` (bridge `v1.2.1`) measured 2026-12-12**; **Ego Lite `0.6.4.31` & Phi `2.20.1` same-machine baseline from 2026-12-08**) across **Aliyun, MDN, Ruanyifeng Blog, Bilibili, Sspai, Fanqie Novel, Python 3 Docs, GitHub, Taobao, JD.com, SearXNG, `httpbin` UTF-8 form with 5/5 server echo checks, and MOHURD gov portal**. Core metrics below are strictly aligned on the **9 common passing sites (15 actions each)** (`ceil(chars / 4)` token estimate):

| Dimension | **ChromeHelm `v1.2.1`** (default DOM) | **FirefoxHelm · Zen `1.26b`** (bridge `v1.2.1`) | **Ego Lite `0.6.4.31`** | **Phi `2.20.1`** (stock `observe()`) | Takeaway |
|---|---:|---:|---:|---:|---|
| **13-Site Pass Rate** | **12 / 13 (92.3%)** | 11 / 13 (84.6%) | **12 / 13 (92.3%)** | 11 / 13 (84.6%) | Tied #1, **0 open timeouts** |
| **9 Common Sites · Full-Flow Tokens** | **3,973 tokens** | 10,983 tokens | 45,961 tokens | 211,546 tokens | **-63.8% vs Zen · -91.4% vs Ego · -98.1% vs Phi** |
| **9 Common Sites · First Snapshot (median)** | **215 tokens** | 449 tokens | 2,459 tokens | 7,554 tokens | **11.4× leaner** than Ego Lite |
| **9 Common Sites · First Snapshot Time (med)** | 20.8 ms | **18.6 ms** | 44.6 ms | 22.9 ms | Both ~20 ms class |
| **Median Full-Flow Time per Site** | **2.05 s** | 2.21 s | 2.76 s | 4.01 s | Fastest end-to-end |
| **Element Click Latency (median, n=5)** | 4.0 ms | **3.2 ms** | 79.2 ms | 602.6 ms | **19.8× faster vs Ego · 151× vs Phi** |
| **Form Fill Latency (median, n=3)** | **4.4 ms** | 171.0 ms | 8.3 ms | 2,187.8 ms | **1.9× faster vs Ego · 497× vs Phi** |
| **Page Scroll Latency (median, n=7)** | **3.2 ms** | 83.1 ms | 365.5 ms | 2,267.8 ms | **114× faster vs Ego · 709× vs Phi** |
| **Mean Action Receipt Tokens** | 8.80 tokens | 18.93 tokens | **0.53 tokens** | 2.27 tokens | Receipts are tiny; 96%+ is snapshots |
| **Browser Ecosystem & Sync** | **Stock Chrome + Native Sync** | Zen / Firefox Sync | No official multi-device sync | Separate Chromium fork | **Zero migration cost** |
| **Debugging Banner** | **None in default DOM mode** | **None** | None | None | Transient only on screenshot / `trusted: true` |

> **Honest architectural tradeoff**: Custom Chromium builds (such as Ego Lite) maintain a kernel-level floor for banner-free native input and obscure protected surfaces. ChromeHelm covers 95%+ of everyday cross-origin iframes, open/closed Shadow DOM, and real form flows right inside your stock Chrome — trading away the need for a third-party browser fork in exchange for **native Chrome Sync, millisecond speed, and 91%–98% lower token usage**. When hardware-level input is needed, pass `{ trusted: true }` (or combine with `{ mode: 'window' }` when window isolation is preferred).

### Reproduce on Your Own Machine (Offline End-to-End Task Benchmark)

Verify total task tokens, per-step latency, zero focus theft, and zero leftover tabs directly against your own Chrome — no external network required:

```bash
npm run bench
# Optional: test isolated background window mode, custom rounds, or machine-readable JSON
node tools/bench-local.mjs --mode=window --rounds=3 --json
```

It spins up a temporary loopback (`127.0.0.1`) form server with standard page chrome (header, sidebar, footer), discovers controls dynamically via `viewportSnapshot()`, fills UTF-8 fields, scrolls, submits, verifies the server-side POST echo with a second snapshot, and reports total task tokens + cleanup checks.

---

## Requirements

- **Google Chrome 120+** (latest stable recommended)
- **Node.js 18+**

## Installation

### 1. Clone and Run the Installer

**Windows (PowerShell):**
```powershell
git clone https://github.com/Bohanfree/chrome-helm.git
cd chrome-helm
node install_win.mjs
```

**macOS:**
```bash
git clone https://github.com/Bohanfree/chrome-helm.git
cd chrome-helm
node install_mac.mjs
```

**Linux (Google Chrome / Chromium):**
```bash
git clone https://github.com/Bohanfree/chrome-helm.git
cd chrome-helm
node install_linux.mjs          # Google Chrome (~/.config/google-chrome/NativeMessagingHosts)
# node install_linux.mjs --chromium  # Optional: Chromium (~/.config/chromium/NativeMessagingHosts)
```

Use `--browser=chrome|chromium|edge|brave` on the installer, verifier and uninstaller (default `chrome`; Linux `--chromium` remains supported). Only the browser registration changes. Use one active profile across these targets. The paths below show Chrome defaults.

- **Windows**: Installs the host and local extension to `%USERPROFILE%\.chrome-agent-bridge\{app,extension}`, writes `HKCU\Software\Google\Chrome\NativeMessagingHosts\com.bohan.chrome_agent_bridge`, and installs the `chrome-browser` Skill to 5 agent directories.
- **macOS**: Installs the Native Host and a local extension copy to `~/.chrome-agent-bridge/{app,extension}`, writes `~/Library/Application Support/Google/Chrome/NativeMessagingHosts/com.bohan.chrome_agent_bridge.json`, and installs the `chrome-browser` Skill to 5 agent directories.
- **Linux**: Installs the Native Host and a local extension copy to `~/.chrome-agent-bridge/{app,extension}`, writes `${XDG_CONFIG_HOME:-~/.config}/google-chrome/NativeMessagingHosts/com.bohan.chrome_agent_bridge.json` (or `chromium` with `--chromium`), and installs the `chrome-browser` Skill to 5 agent directories.

### 2. Load the Unpacked Extension in Chrome

1. Open your daily Chrome profile and go to `chrome://extensions`
2. Enable **Developer mode** → click **Load unpacked**
3. Select:
   - **Windows**: `%USERPROFILE%\.chrome-agent-bridge\extension` (if upgrading from a repository path, manually switch to this local copy)
   - **macOS / Linux**: `~/.chrome-agent-bridge/extension`

The Extension ID (`hicneekdbkllhbefhbpokpghigemegfm`) is pinned by the RSA public key in `extension/manifest.json` (no private key is distributed). Enable the extension in only one active Chrome profile per host at a time.

### 3. Verify Installation

```bash
# Verify manifest, Skill files, and PATH-free Native Host framing
node tools/verify-installed.mjs
# (On Linux with Chromium: node tools/verify-installed.mjs --chromium)

# End-to-end check against your running Chrome profile
node self-check.mjs

# Optional: run offline end-to-end token & latency benchmark on your own Chrome
npm run bench
```

---

## Quick Usage Example

Batch multiple browser steps into a single fast script via `runner.mjs`:

```bash
node "$HOME/.agents/skills/chrome-browser/scripts/runner.mjs" <<'EOF'
await enterWorkspace('Agent', { create: true, switchTo: false })
await openTab('https://example.com/', { active: false, waitLoad: true })
console.log(await viewportSnapshot())
EOF
```

With `waitLoad: true`, `waitUntil` defaults to `'auto'`: it prefers `complete` but accepts the same document after 1.2 seconds of stable `interactive`. Use `'domcontentloaded'` (alias `'interactive'`) for immediate DOM readiness or `'complete'` for Chrome's full load. You can also call `waitForLoad({ timeoutMs: 10000, waitUntil: 'complete' })`.

See [skill/SKILL.md](skill/SKILL.md) for the full helper reference and Windows PowerShell examples.

---

## Security & Architecture Notes

- **Loopback-only authenticated RPC**: Host listens on `127.0.0.1:19333` (auto-fallback on conflict) with a random 256-bit Bearer token stored atomically in `~/.chrome-agent-bridge/bridge.json` (`0600` on macOS / user NTFS ACL on Windows). Rejects any `Origin` header and forged `Host` headers; 16 MiB body cap.
- **Zero Chrome policy tampering**: Never modifies Chrome binaries, shortcuts, enterprise policies, or extension settings.
- **CAPTCHA & login respect**: Protected CAPTCHA frames are filtered from automated DOM targeting; when a task is genuinely blocked by verification or sign-in, stop and hand over to the user.
- **Optional banner suppression**: If you frequently use `screenshot()` and prefer no Chrome debugger infobar, Chrome natively supports launching with `--silent-debugger-extension-api` (not applied automatically by the installer).

---

## Tests & Clean Uninstallation

```bash
npm test
```

Disable or remove the extension in `chrome://extensions`, then run:

```bash
# Windows
node uninstall_win.mjs

# macOS
node uninstall_mac.mjs

# Linux
node uninstall_linux.mjs
# (Chromium: node uninstall_linux.mjs --chromium)
```

Uninstallation removes only the Native Messaging registration and unmodified bridge-owned files while preserving your Chrome profile and any custom edits.

## Community

- [LINUX DO](https://linux.do/): Welcome to share your experience, report issues, and suggest improvements.

## License

[MIT](LICENSE)

## Privacy

[Privacy Policy (English / 简体中文)](PRIVACY.md)
