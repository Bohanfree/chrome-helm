# Chrome Agent Bridge

[English](README.md) | [简体中文](README.zh-CN.md)

Local, authenticated AI browser automation for everyday **Google Chrome** profiles (Windows & macOS) via a Manifest V3 unpacked extension, a Node.js Native Messaging Host, and a drop-in `chrome-browser` Agent Skill — **v1.0.0**.

Companion project to [zen-browser-agent-bridge](https://github.com/Bohanfree/zen-browser-agent-bridge) with a fully aligned 56-helper API.

## Highlights

- **Zero browser binary patches & zero `--remote-debugging-port`**: Reuses your daily logged-in Chrome profile without copying cookies, modifying Chrome binaries/shortcuts, or enabling remote debugging ports. Survives Chrome auto-updates.
- **Silent background tab groups & automatic cleanup**: Opens background tabs in a collapsed `🤖 Agent` tab group (`active: false`) without stealing focus. Automatically tracks both bridge-created tabs and popup child tabs (`target="_blank"` via `openerTabId`) spawned during an active lease, and cleans them up on exit without ever touching user tabs.
- **Token-efficient viewport snapshots**: Compact `viewportSnapshot()` and `readerArticle()` extraction with open Shadow DOM & visible iframe frame-ref routing (`@f17_5`).
- **Debugger-free default DOM interaction**: Read-only browsing and default DOM `click`/`fill`/`scroll`/`type` never attach `chrome.debugger` (no Chrome debugging banner). `{ trusted: true }` input and `screenshot()` attach on demand and detach immediately.
- **Hardened manual takeover capsule**: Closed Shadow DOM bottom-right pill (`👤 你正在接管` / `交还 Agent`). RPC can lock takeover to the user, never unlock it; only a trusted user click restores Agent control.
- **Loopback security**: Random 256-bit Bearer token in `~/.chrome-agent-bridge/bridge.json` (mode `0600` / user NTFS ACL), strict loopback `Host` check, rejects any `Origin` header, 16 MiB body cap.
- **Ready-to-use Agent Skill**: Auto-installs to `.agents`, `.codex`, `.claude`, `.pi/agent`, and `.gemini/antigravity`.

## Requirements

- Google Chrome 120+ (latest stable recommended)
- Node.js 18+

## Installation

Clone this repository and run the platform installer:

### Windows (PowerShell)
```powershell
git clone https://github.com/Bohanfree/chrome-agent-bridge.git
cd chrome-agent-bridge
node install_win.mjs
```

### macOS
```bash
git clone https://github.com/Bohanfree/chrome-agent-bridge.git
cd chrome-agent-bridge
node install_mac.mjs
```

- **Windows**: Copies the Native Host to `%USERPROFILE%\.chrome-agent-bridge\app`, registers `HKCU\Software\Google\Chrome\NativeMessagingHosts\com.bohan.chrome_agent_bridge`, and installs the `chrome-browser` Skill to 5 agent directories.
- **macOS**: Copies the Native Host and a local extension copy to `~/.chrome-agent-bridge/{app,extension}`, registers `~/Library/Application Support/Google/Chrome/NativeMessagingHosts/com.bohan.chrome_agent_bridge.json`, and installs the `chrome-browser` Skill to 5 agent directories.

### Load the Unpacked Extension in Chrome

1. Open your daily Chrome profile and navigate to `chrome://extensions`
2. Enable **Developer mode** → click **Load unpacked**
3. Select the extension directory:
   - Windows: `<repo>\extension`
   - macOS: `~/.chrome-agent-bridge/extension` (local copy installed by `install_mac.mjs`)

The fixed Extension ID (`hicneekdbkllhbefhbpokpghigemegfm`) is derived from the public RSA key in `extension/manifest.json` (no private key is distributed). Use only one active Chrome profile per host at a time.

### End-to-End Verification

```bash
# Verify installed Native Host, manifest, and Skill files (no Chrome needed)
node tools/verify-installed.mjs

# End-to-end check against your running Chrome profile
node self-check.mjs
```

## Quick Example

```bash
node "$HOME/.agents/skills/chrome-browser/scripts/runner.mjs" <<'EOF'
await enterWorkspace('Agent', { create: true, switchTo: false })
await openTab('https://example.com/', { active: false, waitLoad: true })
console.log(await viewportSnapshot())
EOF
```

See [skill/SKILL.md](skill/SKILL.md) for the complete helper API and PowerShell batch examples.

## Tests & Uninstallation

```bash
npm test
```

Disable or remove the extension in `chrome://extensions`, then run:

```bash
# Windows
node uninstall_win.mjs

# macOS
node uninstall_mac.mjs
```

Uninstallation removes only the Native Messaging registration and unmodified bridge-owned files; Chrome profiles and user edits are preserved.

## License

[MIT](LICENSE)
