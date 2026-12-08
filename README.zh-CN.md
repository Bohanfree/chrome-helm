# ChromeHelm

[English](README.md) | [简体中文](README.zh-CN.md)

**让 AI 在后台独立窗口替你掌舵原版 Google Chrome——极速、省 Token、零打扰，不需要 `--remote-debugging-port`、不修改浏览器二进制、不用迁移到第三方套壳浏览器。**

ChromeHelm（v1.1.2）通过 **MV3 解压扩展 + 本地 Node.js Native Messaging Host + 开箱即用 `chrome-browser` Skill**，支持 **Windows**、**macOS** 与 **Linux**，直接复用你日常 Chrome Profile 的全部登录态与扩展生态。

![ChromeHelm vs Ego Lite 实测对比](assets/benchmark-zh.svg)

---

## 它能做什么？

| 核心能力 | 实际使用体验 |
|---|---|
| **直接复用日常 Chrome** | 继承你日常 Chrome 里的全部登录态、Cookie、扩展与代理配置；不复制 Cookie、不改 Chrome 二进制和快捷方式、**Chrome 自动升级不掉桥**。 |
| **独立无焦点后台窗口不打扰主屏** | 默认采用独立无焦点 1280×800 后台窗口（`mode: 'window'`）干活，你正在看的主窗口标签栏彻底保持干净、绝不冒出多余标签组；任务结束自动清理创建的临时标签与网页 `target="_blank"` 弹出的子标签（按 `openerTabId` 追踪）并自动收起关闭临时窗口，绝不误删你的原有标签。（仍可选 `{ mode: 'group' }` 折叠标签组模式。） |
| **极省 Token 网页阅读** | `viewportSnapshot()` 扫描页面开放和闭合的 Shadow DOM，以及支持的可见 iframe（含 HTTP(S) 页面下的 `about:blank` 和 `about:srcdoc`），生成 `@f17_5` 等精简引用；`readerArticle()` 可直抽正文。 |
| **毫秒级无横幅键鼠交互** | 默认 DOM `click` / `fill` / `scroll` / `type` 仅需 **4–10 ms**，**完全不挂载 `chrome.debugger`（顶部不弹黄色调试横幅）**，日常读网页、填表、搜索、滚动丝滑无打扰。 |
| **按需截图与原生输入** | 需要时支持 `screenshot()` 后台截图与 `{ trusted: true }` 原生输入，调用结束立即卸载调试器。 |
| **防失控人工接管胶囊** | 右下角闭合 Shadow DOM 悬浮胶囊（`👤 你正在接管` / `交还 Agent`）。遇需人工介入的场景时，RPC 只能将控制权锁给用户、**绝不能自行解锁**，只有你本人真实点击才交还控制权。 |
| **一键安装 5 端 Agent Skill** | 安装脚本自动同步 `chrome-browser` Skill 到 `.agents`、`.codex`、`.claude`、`.pi/agent`、`.gemini/antigravity`。 |

---

## 效果怎么样？与 Ego Lite 真实横向实测对比

同机实测（macOS，3 轮真实端到端交互：中文表单填写提交并验证 `httpbin.org/forms/post` 服务端回显、复杂 SPA 政务门户操作、站内搜索与滚动、后台截图），并结合 Windows 15 站 × 2 轮无人值守批采结果：

| 对比维度 | **ChromeHelm**（默认 DOM 模式） | **Ego Lite**（`ego-browser` CLI） | 实测差距 |
|---|---:|---:|---|
| **视口快照 Token（中位数）** | **366 tokens** | 1,722 tokens | **省 78.7% Token**（体积仅约 1/4.7） |
| **视口快照 Token（均值）** | **383 tokens** | 1,245 tokens | **省 69.2% Token** |
| **页面滚动 `scroll`（中位数）** | **4 ms** | 184 ms | **快 46 倍** |
| **视口快照耗时（中位数）** | **9 ms** | 53.5 ms | **快 5.9 倍** |
| **元素点击 `click`（中位数）** | **10 ms** | 54.5 ms | **快 5.5 倍** |
| **表单输入 `fill`（中位数）** | **7 ms** | 23 ms | **快 3.3 倍** |
| **后台截图成功率与耗时** | **3/3 成功，中位 94 ms** | 1/3 成功，369 ms（另 2 次加载超时） | **快 3.9 倍且更稳** |
| **已验证核心交互通过率** | **9/9（100%）** | 8/9（另少数派 3 轮加载超时） | 端到端稳定性更高 |
| **Windows 15 站无人值守批采** | **30/30 跑满无中断** | 首站触发本地网络权限弹窗交还人工中断 | 无人值守更可靠 |
| **日常生态复用** | **原版 Google Chrome**（零迁移成本） | 需切换第三方套壳浏览器 | 保留全部习惯与插件 |
| **调试提示横幅** | **日常读写与 DOM 交互 0 弹条**（仅截图/`trusted:true` 临时闪现） | 无 | 日常观感干净 |

> **实战提示**：默认 DOM 模式在中文表单回显、搜索回车和 SPA 政务站上均达成 9/9 通过且零调试横幅。后台折叠未激活标签组内建议保持默认 DOM 交互，避免传 `{ trusted: true }`；确需原生级点击时，优先使用 `{ mode: 'window' }` 独立窗口模式。

### 在你自己的电脑上一键复现（离线端到端任务基准）

无需外网，一条命令即可用你本机 Chrome 实测「完整做完一次表单任务」的总 Token、分步耗时、焦点零变化与零残留标签：

```bash
npm run bench
# 可选：测试折叠标签组模式、自定义轮数或输出 JSON
node tools/bench-local.mjs --mode=group --rounds=3 --json
```

脚本会在本机 `127.0.0.1` 临时起一个带导航栏、侧边栏和页脚的仿真表单页，按真实 Agent 流程完成「后台开页 → 视口快照找控件 → 填写 UTF-8 表单 → 滚动 → 勾选提交 → 二次快照校验服务端回显 → 自动清页」，直接输出整套任务的总 Token 与无打扰核验结果。

---

## 环境要求

- **Google Chrome 120+**（推荐最新稳定版）
- **Node.js 18+**

## 安装与联调

### 1. 克隆仓库并运行安装器

**Windows（PowerShell）：**
```powershell
git clone https://github.com/Bohanfree/chrome-helm.git
cd chrome-helm
node install_win.mjs
```

**macOS：**
```bash
git clone https://github.com/Bohanfree/chrome-helm.git
cd chrome-helm
node install_mac.mjs
```

**Linux（Google Chrome / Chromium）：**
```bash
git clone https://github.com/Bohanfree/chrome-helm.git
cd chrome-helm
node install_linux.mjs          # Google Chrome（~/.config/google-chrome/NativeMessagingHosts）
# node install_linux.mjs --chromium  # 可选：Chromium（~/.config/chromium/NativeMessagingHosts）
```

- **Windows**：将 Native Host 复制到 `%USERPROFILE%\.chrome-agent-bridge\app`，写入 `HKCU\Software\Google\Chrome\NativeMessagingHosts\com.bohan.chrome_agent_bridge`，并安装 5 端 `chrome-browser` Skill。
- **macOS**：将 Native Host 与本地扩展副本复制到 `~/.chrome-agent-bridge/{app,extension}`，写入 `~/Library/Application Support/Google/Chrome/NativeMessagingHosts/com.bohan.chrome_agent_bridge.json`，并安装 5 端 `chrome-browser` Skill。
- **Linux**：将 Native Host 与本地扩展副本复制到 `~/.chrome-agent-bridge/{app,extension}`，写入 `${XDG_CONFIG_HOME:-~/.config}/google-chrome/NativeMessagingHosts/com.bohan.chrome_agent_bridge.json`（加 `--chromium` 时写入 `chromium` 目录），并安装 5 端 `chrome-browser` Skill。

### 2. 在 Chrome 加载解压扩展

1. 打开日常使用的 Chrome Profile，地址栏输入 `chrome://extensions`
2. 右上角开启 **「开发者模式」** → 点击 **「加载已解压的扩展程序」**
3. 选择扩展目录：
   - **Windows**：`<仓库目录>\extension`
   - **macOS / Linux**：`~/.chrome-agent-bridge/extension`（本地副本，不依赖外置/网络盘）

扩展 ID（`hicneekdbkllhbefhbpokpghigemegfm`）由 `extension/manifest.json` 中的固定 RSA 公钥决定（不分发私钥，请勿替换公钥）。同一台机器每次仅在一个 Chrome Profile 中启用该扩展。

### 3. 端到端自检

```bash
# 校验已安装的 Native Host、manifest、5 端 Skill 及无 PATH 通信（无需运行 Chrome）
node tools/verify-installed.mjs
# （Linux Chromium 用户：node tools/verify-installed.mjs --chromium）

# 针对正在运行的 Chrome 执行端到端自检（后台开页、读 DOM、自动关标签）
node self-check.mjs

# 可选：在本机 Chrome 上运行离线端到端任务 Token 与耗时基准
npm run bench
```

---

## 快速上手示例

通过 `runner.mjs` 将多步浏览器操作合并为一次批处理执行：

```bash
node "$HOME/.agents/skills/chrome-browser/scripts/runner.mjs" <<'EOF'
await enterWorkspace('Agent', { create: true, switchTo: false })
await openTab('https://example.com/', { active: false, waitLoad: true })
console.log(await viewportSnapshot())
EOF
```

启用 `waitLoad: true` 时，`waitUntil` 默认为 `'auto'`：优先等页面完整加载，若 DOM 持续处于 `interactive`，最多等 1.2 秒即返回。可用 `'domcontentloaded'`（也可写 `'interactive'`）在 DOM 就绪时立即返回，或用 `'complete'` 严格等待 Chrome 完整加载。也可单独调用 `waitForLoad({ timeoutMs: 10000, waitUntil: 'complete' })`。

完整 56 个 helper 接口与 Windows PowerShell 批处理示例见 [skill/SKILL.md](skill/SKILL.md)。

---

## 安全设计与边界

- **严格回环鉴权**：Native Host 监听 `127.0.0.1:19333`（冲突自动换端口），启动时原子写入 256 位随机 Bearer Token 至 `~/.chrome-agent-bridge/bridge.json`（macOS `0600` / Windows 用户目录 NTFS ACL）；校验回环 `Host`、拒绝任何 `Origin` 头、单请求上限 16 MiB。
- **零侵入策略**：不修改 Chrome 二进制、快捷方式或企业策略；如企业策略阻止加载解压扩展，请按正常管理员流程处理。
- **验证与登录边界**：自动过滤受保护的 CAPTCHA 框架，严禁自动求解或绕过验证码；遇到真正阻断任务的登录墙或验证页时立即停止并交由用户处理。
- **可选静音调试横幅**：如果高频使用 `screenshot()` 且不希望看到顶部调试横幅，Chrome 原生支持启动参数 `--silent-debugger-extension-api`（安装器不会自动修改你的快捷方式）。

---

## 测试与无损卸载

```bash
npm test
```

先在 `chrome://extensions` 中禁用或移除扩展，再运行对应卸载脚本：

```bash
# Windows
node uninstall_win.mjs

# macOS
node uninstall_mac.mjs

# Linux
node uninstall_linux.mjs
# （Chromium 用户：node uninstall_linux.mjs --chromium）
```

卸载器仅移除 Native Messaging 注册项与未被修改的自有文件，完整保留你的 Chrome 数据与其他个人文件。

## 社区与友链

- [LINUX DO](https://linux.do/)：欢迎在社区交流使用体验、反馈问题与提出改进建议。

## 开源协议

[MIT](LICENSE)
