---
name: chrome-browser
description: Operate the selected logged-in Chrome profile through a locally registered Native Messaging bridge, with silent background tab groups, compact snapshots and explicit manual takeover.
version: 1.2.1
---

# Chrome Browser

Batch actions into one UTF-8 script using `scripts/runner.mjs`. Use the existing Chrome profile with ChromeHelm loaded. This skill is independent of Zen; no remote-debugging port or alternate Chrome profile is required.

```powershell
[Console]::OutputEncoding = $OutputEncoding = [Text.UTF8Encoding]::new($false)
@'
await enterWorkspace('Agent', { create: true, switchTo: false })
await openTab('https://example.com/', { active: false, waitLoad: true })
console.log(await viewportSnapshot())
'@ | node "$env:USERPROFILE\.agents\skills\chrome-browser\scripts\runner.mjs"
```

- Default `mode: 'group'` opens background tabs in a collapsed `🤖 Agent` tab group in your current Chrome window without stealing focus, and auto-closes temporary tabs on exit. Pass `{ mode: 'window' }` (e.g., `enterWorkspace('Agent', { mode: 'window' })`) for a separate, unfocused 1280×800 background window in the same profile. Avoid `active: true`, `activate: true`, and `switchTo: true` unless specifically authorized to foreground Chrome.
- Each runner has a 120-second idle lease, renewed while its batch runs. On normal exit/handled signals it releases automatically. `await keepWorkspace()` or `autoClose: false` preserves it. In another batch use `listWorkspaces()` and pass the `workspaceId` or re-enter the exact name and mode. Windows forced process termination relies on lease expiration.
- For page actions select an explicit tab first. Use `viewportSnapshot({ maxChars: 16000, bufferPx: 120, fullPage: false, diff: false })` to scan open/closed page Shadow DOM and supported visible child frames, including `about:blank` and `about:srcdoc` under HTTP(S). Refs such as `@f21_4` are scoped to the runner/tab/document. Re-scan after navigation or a stale ref. `observe`, `readerArticle`, `pageInfo`, `compactSnapshot` are available.
- `click`, `hover`, `fill`/`fillInput`, `press`, `type`, and `scroll` default to untrusted DOM events; no debugger banner. DOM `press` dispatches events, not browser default shortcuts. Explicitly opt into `{ trusted: true }` for native page input. Trusted pointer actions can scroll off-screen ancestor frames before hit-testing; pass `scrollIntoView: false` to opt out. `screenshot(path, opts)` temporarily attaches Chrome's debugger too; warn when needed. Use `{ detach: false }` for short reuse or `detach()` to explicitly release it. Trusted scrolling uses a relative `by`/`dx` wheel delta.
- `selectOption(target, valueOrLabel)` selects by value then label. Form snapshots may contain sensitive non-password values. `uploadFiles(target, [absolutePath])` uses the debugger, always detaches and can trigger an immediate upload. Verify the destination and get explicit authorization for each file. PNG is the default; `screenshot(null, { format: 'jpeg', quality: 82 })` returns a buffer and dimensions.
- Navigation: `navigate`, `back`, `forward`, `reload`, `waitForLoad`; only HTTP(S) and exact `about:blank` are accepted for initial URLs. Prefer `waitFor(selector)`, `waitFor({text: 'Saved', ignoreCase: true})`, `waitFor({url: '/done'})` or `waitFor({urlRegex: '/done$', timeoutMs: 5000})`. `waitFor({expr})` and `evalInPage` are subject to the site's CSP.
- With `waitLoad: true`, `openTab` and navigation accept `waitUntil`. The default `'auto'` prefers `complete` and otherwise requires 1.2 seconds of stable `interactive` on the same HTTP(S) document. A shorter deadline returns `timedOut` instead of claiming stability. Use `'domcontentloaded'` (alias `'interactive'`) for immediate DOM readiness or `'complete'` for Chrome's full load. Standalone forms: `waitForLoad(10000)`, `waitForLoad({ timeoutMs: 10000, waitUntil: 'complete' })`, or `waitForLoad(10000, { waitUntil: 'domcontentloaded' })`.
- Tabs/workspaces: `listWorkspaces`, `enterWorkspace`, `switchWorkspace`, `removeWorkspace`, `complete`, `keepWorkspace`, `openTab`, `listTabs`, `selectTab`, `closeTab`, `moveTabsToWorkspace`, `pinTab`, `unpinTab`, `unloadTabs`.
- Groups/folders: `listTabGroups`, `createTabGroup`, `updateTabGroup`, `addTabsToGroup`, `removeTabsFromGroup`, `ungroupTabGroup`, `closeTabGroup`, `unloadGroup`. Zen aliases: `listFolders`, `createFolder`, `updateFolder`, `addTabsToFolder`, `removeTabsFromFolder`, `moveFolderToWorkspace`, `ungroupFolder`, `deleteFolder`, `unloadFolder`. Chrome has no nested folders or Essentials; nesting becomes a flat group with a warning. Explicit close operations are destructive; use only on requested tabs/groups. Discard reports actual outcomes and skips active/already discarded tabs.
- Diagnostics: `status()`, `health()`, `readBridgeInfo()` (no token), `sleep(ms)`. `debugConsole()` reports unsupported, and `hidePill()` deliberately does not hide the takeover control.

Never attempt to solve or bypass a CAPTCHA, browser challenge, or login requirement. If the target content is already rendered normally and does not require verification, continue read-only inspection without calling `setOwnership('user')`. If the target is actually blocked by a CAPTCHA, browser challenge, or login wall, stop immediately: for background read-only tasks, close only the temporary tabs created by this task and report the block; call `setOwnership('user')` to hand control back only when the user actually needs to complete verification or sign-in on that page to continue the current session. During takeover, writes, eval, expression waits, debugger actions, active tab changes, and automatic tab cleanup are blocked. Only the person at Chrome can click `交还 Agent` in the capsule; there is no RPC unlock. If an already-open HTTP(S) page shows no capsule, click the ChromeHelm toolbar action on that page to restore it. The bridge does not activate Chrome for you.
