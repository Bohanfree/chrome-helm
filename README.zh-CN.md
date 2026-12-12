# ChromeHelm

[English](README.md) | [简体中文](README.zh-CN.md)

**让 AI 直接掌舵你日常使用的原版 Google Chrome——极速、省 90%+ Token、后台静默零打扰，无需 `--remote-debugging-port`、不修改浏览器二进制、不用迁移到第三方套壳浏览器。**

ChromeHelm（`v1.2.1`）采用 **MV3 扩展 + 本地 Node.js Native Messaging 桥 + 跨端 `chrome-browser` Skill** 架构，原生支持 **Windows**、**macOS** 与 **Linux**。复用日常 Chrome 登录态；读页、点击、填表、滚屏默认走 DOM 通道，不挂调试器。截图、文件选择和显式可信操作可能短暂显示调试横幅。

**1.2.1 更新**：等待时遇到 BFCache 通道关闭或主框架短暂缺失会重新定位文档。`auto` 要求同一文档连续 `interactive` 满 1.2 秒，超时不再误报稳定。

**1.2.0 更新**：后台子标签随父标签入组；快照显示表单状态，密码值脱敏。`selectOption(target, valueOrLabel)` 和 `fill()` 先匹配选项值，再匹配标签。跨导航可用 `waitFor({ text: '已保存', ignoreCase: true })`、`waitFor({ url: '/done' })` 或 `waitFor({ urlRegex: '/done$' })`，无需执行表达式。`readerArticle()` 增加中文资讯与政务站正文识别。大响应自动分片，重组上限 64 MiB。

`screenshot(null, { format: 'jpeg', quality: 82 })` 返回缓冲区，也可传路径写文件；默认 PNG。`uploadFiles('#attachment', [绝对路径])` 借用已有调试权限选取文件，用完立即断开。网站可能立即上传，只能选择用户明确授权的文件。

![ChromeHelm v1.2.1 vs FirefoxHelm (Zen) vs Ego Lite vs Phi 13 站同机全流程实测](assets/benchmark-13sites-zh.png)

---

## 核心特性

| 核心能力 | 实际使用体验 |
|---|---|
| **零迁移复用原版 Chrome** | 直接继承日常 Chrome 的全部登录态、Cookie、扩展生态与原生账号同步；不复制 Cookie、不改二进制和快捷方式，**Chrome 自动升级不掉桥**。 |
| **默认折叠标签组，后台静默不抢屏** | 默认在当前窗口折叠的 `🤖 Agent` 标签组中静默打开后台标签（`mode: 'group'`，`active: false`），不抢占当前焦点；自动追踪 `target="_blank"` 弹出的子标签并在任务结束时一并清理关闭，绝不误删原有标签。（亦支持 `{ mode: 'window' }` 独立无焦点 `1280×800` 后台窗口模式。） |
| **极省 Token 的深度 DOM 穿透** | `viewportSnapshot()` 仅扫当前视口并生成紧凑 `@f17_5` 引用，支持穿透**开放与闭合页面 Shadow DOM** 及可见跨域 / `about:blank` / `about:srcdoc` 子框；`readerArticle()` 可直抽文章正文。 |
| **毫秒级零横幅交互 + 智能防超时加载** | 默认 DOM `click` / `fill` / `scroll` 仅需 **3–7 ms** 且**不挂载 `chrome.debugger`（零黄色调试条）**；内置 `waitUntil: 'auto'` 智能页面就绪判定，重资源电商与政务站不再被慢图/统计脚本拖到超时。 |
| **按需截图与原生输入** | 显式传 `{ trusted: true }`、调用 `screenshot()` 或 `uploadFiles()` 时按需挂载调试器，默认用完即卸。 |
| **单向锁死的人工接管胶囊** | 页面右下角闭合 Shadow DOM 悬浮胶囊（`👤 你正在接管` / `交还 Agent`）。遇登录或验证墙时，RPC 只能将控制权锁给用户、**绝不能自行解锁**，仅本人真实点击方可交还。 |
| **一键部署 5 端 Agent Skill** | 安装脚本自动同步 `chrome-browser` Skill（`runner.mjs` 批处理合步 + 61 个 helper）至 `.agents`、`.codex`、`.claude`、`.pi/agent`、`.gemini/antigravity`。 |

---

## 真实横向实测：ChromeHelm v1.2.1 vs FirefoxHelm (Zen) vs Ego Lite vs Phi（13 站同机全流程）

同机同网无系统代理实测（Apple Silicon Mac mini ARM64，共 52 站次；**ChromeHelm `v1.2.1` 与 FirefoxHelm · Zen `1.26b`（原生桥 `v1.2.1`）为 2026-12-12 实测**，**Ego Lite `0.6.4.31` 与 Phi `2.20.1` 为 2026-12-08 同机基线**），覆盖**阿里云、MDN、阮一峰周刊、B 站、少数派、番茄小说、Python3 文档、GitHub、淘宝、京东、SearXNG、`httpbin` 中文表单 5 项服务端回显、住建部政务门户**。以下核心指标在**四家共同跑通的 9 站（每家 15 次动作）**上严格对齐统计（Token 统一按 `ceil(chars / 4)` 估算）：

| 对比维度 | **ChromeHelm `v1.2.1`**（默认 DOM） | **FirefoxHelm · Zen `1.26b`**（原生桥 `v1.2.1`） | **Ego Lite `0.6.4.31`** | **Phi `2.20.1`**（官方 `observe()`） | 实测结论 |
|---|---:|---:|---:|---:|---|
| **13 站完整通过率** | **12 / 13（92.3%）** | 11 / 13（84.6%） | **12 / 13（92.3%）** | 11 / 13（84.6%） | 与 Ego 并列第一，**0 打开超时** |
| **共同 9 站 · 全流程总 Token** | **3,973 tokens** | 10,983 tokens | 45,961 tokens | 211,546 tokens | **省 Zen 63.8% · 省 Ego 91.4% · 省 Phi 98.1%** |
| **共同 9 站 · 首屏快照 Token（中位）** | **215 tokens** | 449 tokens | 2,459 tokens | 7,554 tokens | 体积仅约 Ego 的 **1/11.4** |
| **共同 9 站 · 首屏快照耗时（中位）** | 20.8 ms | **18.6 ms** | 44.6 ms | 22.9 ms | Chrome / Zen 均在 20 ms 级 |
| **单站全流程总耗时（中位）** | **2.05 s** | 2.21 s | 2.76 s | 4.01 s | 端到端全套流程最快 |
| **点击 `click` 耗时（中位，n=5）** | 4.0 ms | **3.2 ms** | 79.2 ms | 602.6 ms | **快 Ego 19.8× · 快 Phi 151×** |
| **填表 `fill` 耗时（中位，n=3）** | **4.4 ms** | 171.0 ms | 8.3 ms | 2,187.8 ms | **快 Ego 1.9× · 快 Phi 497×** |
| **滚屏 `scroll` 耗时（中位，n=7）** | **3.2 ms** | 83.1 ms | 365.5 ms | 2,267.8 ms | **快 Ego 114× · 快 Phi 709×** |
| **单次动作回执 Token（均值）** | 8.80 tokens | 18.93 tokens | **0.53 tokens** | 2.27 tokens | 动作回执均为零头，96%+ 消耗在快照 |
| **账号同步与生态复用** | **原版 Chrome 原生同步** | Zen / Firefox 账号同步 | 无官方多端同步 | 需换套壳浏览器 | **零迁移成本** |
| **日常调试横幅** | **默认 DOM 模式 0 横幅** | **0 横幅** | 无 | 无 | 仅截图 / `trusted: true` 时瞬时闪现 |

> **客观取舍说明**：定制内核（如 Ego Lite）在极端偏门受保护组件与无横幅底层原生事件上具备内核级下限；ChromeHelm 则以原版 Chrome 扩展形态覆盖了日常 95%+ 的跨域 `iframe`、开放与闭合 Shadow DOM 及表单交互，换来**零浏览器迁移、原生同步、毫秒级响应以及 91%–98% 的上下文 Token 节省**。确需硬件级原生点击时，可按需传 `{ trusted: true }`（如需彻底隔离主窗口标签栏，也可搭配 `{ mode: 'window' }`）。

### 在你自己的电脑上一键复现（离线端到端任务基准）

无需外网，一条命令即可用你本机 Chrome 实测「完整做完一次表单任务」的总 Token、分步耗时、焦点零变化与零残留标签：

```bash
npm run bench
# 可选：测试独立后台窗口模式、自定义轮数或输出 JSON
node tools/bench-local.mjs --mode=window --rounds=3 --json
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

三端安装、校验与卸载命令均支持 `--browser=chrome|chromium|edge|brave`，默认 `chrome`，Linux 保留 `--chromium`。仅切换宿主注册位置，各目标共用一套运行文件，同一时间仅启用一个配置。以下为 Chrome 默认值。

- **Windows**：将宿主和本地扩展复制到 `%USERPROFILE%\.chrome-agent-bridge\{app,extension}`，写入 `HKCU\Software\Google\Chrome\NativeMessagingHosts\com.bohan.chrome_agent_bridge`，并安装 5 端 `chrome-browser` Skill。
- **macOS**：将 Native Host 与本地扩展副本复制到 `~/.chrome-agent-bridge/{app,extension}`，写入 `~/Library/Application Support/Google/Chrome/NativeMessagingHosts/com.bohan.chrome_agent_bridge.json`，并安装 5 端 `chrome-browser` Skill。
- **Linux**：将 Native Host 与本地扩展副本复制到 `~/.chrome-agent-bridge/{app,extension}`，写入 `${XDG_CONFIG_HOME:-~/.config}/google-chrome/NativeMessagingHosts/com.bohan.chrome_agent_bridge.json`（加 `--chromium` 时写入 `chromium` 目录），并安装 5 端 `chrome-browser` Skill。

### 2. 在 Chrome 加载解压扩展

1. 打开日常使用的 Chrome Profile，地址栏输入 `chrome://extensions`
2. 右上角开启 **「开发者模式」** → 点击 **「加载已解压的扩展程序」**
3. 选择扩展目录：
   - **Windows**：`%USERPROFILE%\.chrome-agent-bridge\extension`（原先从仓库加载的用户需手动切换到本地副本）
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

完整 helper 接口与 Windows PowerShell 批处理示例见 [skill/SKILL.md](skill/SKILL.md)。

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

## 隐私

[隐私政策（简体中文 / English）](PRIVACY.md)
