# ChromeHelm

[English](README.md) | [简体中文](README.zh-CN.md)

**Let AI take the helm of your everyday Google Chrome — fast, ultra-low-token, and silently isolated in an unfocused background window, without `--remote-debugging-port`, without binary patches, and without switching to a third-party wrapper browser.**

ChromeHelm (v1.1.2) connects AI agents directly to your logged-in Chrome profile on **Windows**, **macOS**, and **Linux** through a Manifest V3 extension, a local Node.js Native Messaging Host, and a ready-to-use `chrome-browser` Skill.

![ChromeHelm vs Ego Lite Benchmark](assets/benchmark-en.svg)

---

## What It Can Do

| Capability | What You Get in Practice |
|---|---|
| **Reuse Your Daily Chrome Profile** | Directly inherits your existing logins, cookies, extensions, and proxy setup. Survives Chrome auto-updates with zero binary modification and zero `--remote-debugging-port`. |
| **Silent Isolated Background Window** | By default (`mode: 'window'`), opens a separate, unfocused 1280×800 background window in the same profile so your main Chrome tab bar stays 100% uncluttered. Auto-cleans both created tabs and `target="_blank"` popup child tabs (`openerTabId`) and closes the temporary window on exit — never touches your own tabs. (Optional `{ mode: 'group' }` in-window collapsed `🤖 Agent` group is also available.) |
| **Ultra-Low-Token Reading** | `viewportSnapshot()` scans open and closed page Shadow DOM and supported visible iframes (including `about:blank` and `about:srcdoc` beneath HTTP(S)), returning compact interactive refs like `@f17_5`; `readerArticle()` extracts article prose. |
| **Millisecond Debugger-Free Interaction** | Default DOM `click`, `fill`, `scroll`, and `type` run in **4–10 ms** without attaching `chrome.debugger` — **no top yellow debugging banner** during everyday reading, form filling, searching, and scrolling. |
| **On-Demand Screenshot & Native Input** | Supports `screenshot()` and `{ trusted: true }` input on demand, detaching the debugger right after the call. |
| **Tamper-Resistant Human Takeover** | Closed Shadow DOM bottom-right pill (`👤 你正在接管` / `交还 Agent`). When a login or verification requires human action, RPC can lock control to you — and **only your real click** can unlock and return control to the Agent. |
| **Drop-in Multi-Agent Skill** | One install command syncs the `chrome-browser` Skill (`runner.mjs` + 56 helpers) to `.agents`, `.codex`, `.claude`, `.pi/agent`, and `.gemini/antigravity`. |

---

## Real-World Benchmark: ChromeHelm vs Ego Lite

Measured on the same machine (macOS, 3 rounds across real interactive tasks: UTF-8 form submission with server-side POST echo verification on `httpbin.org/forms/post`, a complex SPA portal, search + scroll, and background screenshots), plus a 15-site × 2-round unattended batch test on Windows.

| Dimension | **ChromeHelm** (default DOM mode) | **Ego Lite** (`ego-browser` CLI) | Advantage |
|---|---:|---:|---|
| **Snapshot Token Cost (median)** | **366 tokens** | 1,722 tokens | **-78.7% tokens** (4.7× leaner) |
| **Snapshot Token Cost (mean)** | **383 tokens** | 1,245 tokens | **-69.2% tokens** |
| **Page Scroll Latency (median)** | **4 ms** | 184 ms | **46× faster** |
| **Viewport Snapshot Latency (median)** | **9 ms** | 53.5 ms | **5.9× faster** |
| **Element Click Latency (median)** | **10 ms** | 54.5 ms | **5.5× faster** |
| **Form Input Latency (median)** | **7 ms** | 23 ms | **3.3× faster** |
| **Background Screenshot** | **3/3 pass, 94 ms median** | 1/3 pass, 369 ms (2 load timeouts) | **3.9× faster & far steadier** |
| **Verified Core Interactive Tasks** | **9/9 (100%)** | 8/9 (plus 3/3 load timeouts on SSPai) | Higher end-to-end reliability |
| **Windows Unattended Batch (15 sites × 2)** | **30/30 completed** | Halted on site #1 (local-network permission prompt) | Unattended-safe on Windows |
| **Browser Ecosystem** | **Native Google Chrome** (keep all logins & extensions) | Separate third-party wrapper browser | Zero migration cost |
| **Debugging Banner** | **None** in default DOM & read-only mode (only on screenshot / `trusted: true`) | None | Clean daily experience |

> **Practical note**: Default DOM interaction passed 9/9 verified form, search, and SPA tests with zero debugging banner. For background collapsed tabs, avoid `{ trusted: true }` (Chrome CDP input on unfocused collapsed tabs can stall); use `{ mode: 'window' }` when native trusted clicks are strictly required.

### Reproduce on Your Own Machine (Offline End-to-End Task Benchmark)

Verify total task tokens, per-step latency, zero focus theft, and zero leftover tabs directly against your own Chrome — no external network required:

```bash
npm run bench
# Optional: test collapsed tab-group mode, custom rounds, or machine-readable JSON
node tools/bench-local.mjs --mode=group --rounds=3 --json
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

- **Windows**: Installs the Native Host to `%USERPROFILE%\.chrome-agent-bridge\app`, writes `HKCU\Software\Google\Chrome\NativeMessagingHosts\com.bohan.chrome_agent_bridge`, and installs the `chrome-browser` Skill to 5 agent directories.
- **macOS**: Installs the Native Host and a local extension copy to `~/.chrome-agent-bridge/{app,extension}`, writes `~/Library/Application Support/Google/Chrome/NativeMessagingHosts/com.bohan.chrome_agent_bridge.json`, and installs the `chrome-browser` Skill to 5 agent directories.
- **Linux**: Installs the Native Host and a local extension copy to `~/.chrome-agent-bridge/{app,extension}`, writes `${XDG_CONFIG_HOME:-~/.config}/google-chrome/NativeMessagingHosts/com.bohan.chrome_agent_bridge.json` (or `chromium` with `--chromium`), and installs the `chrome-browser` Skill to 5 agent directories.

### 2. Load the Unpacked Extension in Chrome

1. Open your daily Chrome profile and go to `chrome://extensions`
2. Enable **Developer mode** → click **Load unpacked**
3. Select:
   - **Windows**: `<repo>\extension`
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

With `waitLoad: true`, `waitUntil` defaults to `'auto'`: it prefers `complete` but accepts a stable `interactive` document after up to 1.2 seconds. Use `'domcontentloaded'` (alias `'interactive'`) for immediate DOM readiness or `'complete'` for Chrome's full load. You can also call `waitForLoad({ timeoutMs: 10000, waitUntil: 'complete' })`.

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
