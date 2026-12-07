# Chrome Agent Bridge 1.0.0（Windows & macOS）

[English](README.md) | [简体中文](README.zh-CN.md)

在日常 Chrome Profile 中使用 MV3 解压扩展、Node.js Native Messaging Host 和 `chrome-browser` Skill。复用当前 Profile 的登录态，不复制 Cookie，不修改 Chrome 二进制或快捷方式，不使用 `--remote-debugging-port`。与 [zen-browser-agent-bridge](https://github.com/Bohanfree/zen-browser-agent-bridge) 的 56 个公开 helper 对齐，Zen 的 `19222` 及 `zen-browser` Skill 不受影响。

## 安装与联调

需要 Chrome 120+（建议使用最新稳定版）和 Node.js 18+。在此目录执行：

```powershell
# Windows
node install_win.mjs
```

```bash
# macOS
node install_mac.mjs
```

Windows 安装器把 Native Host 复制到 `%USERPROFILE%\.chrome-agent-bridge\app`，写入 `HKCU\Software\Google\Chrome\NativeMessagingHosts\com.bohan.chrome_agent_bridge`；macOS 安装器把 Native Host 与本地扩展副本复制到 `~/.chrome-agent-bridge/{app,extension}`，写入 `~/Library/Application Support/Google/Chrome/NativeMessagingHosts/com.bohan.chrome_agent_bridge.json`，并同步安装五端 Skill（`.agents`、`.codex`、`.claude`、`.pi/agent`、`.gemini/antigravity`）。安装器不修改 Chrome 的扩展设置或浏览器配置文件。

在**要复用登录态的 Chrome Profile** 中打开 `chrome://extensions` → 打开「开发者模式」→「加载已解压的扩展程序」→ 选择本项目的 `extension` 目录。扩展 ID `hicneekdbkllhbefhbpokpghigemegfm` 由固定 RSA 公钥决定；不分发私钥，不要替换公钥。本机每次仅服务一个已连上的 Chrome Profile；请不要在多个 Profile 同时启用。如 Chrome 的企业策略阻止解压扩展或 Native Host，请由管理员按正常流程处理，不修改安全策略。

端到端自检（安装器验证、单元测试或直接运行宿主脚本不能替代这一步）：

```bash
node self-check.mjs
```

该命令验证已启用扩展的版本、后台打开 Example Domain、读取实际 DOM、并关闭自检创建的标签。完整接口及 PowerShell 批处理示例见 `skill/SKILL.md`。

## 使用与限制

- 默认使用折叠 `🤖 Agent` 标签组且不主动激活标签。对动态布局或截图，可在创建时指定 `{ mode: 'window' }`，使用同 Profile 的 1280×800 `focused:false` 窗口。窗口尺寸由 Chrome/系统约束，首次启动没有可用窗口时也不能保证系统焦点行为。
- Runner 租约默认 120 秒，执行期间独立续约；正常结束和可捕获信号会释放。最后一份租约过期或释放才清理由桥创建的临时标签以及活跃租约期间由 Agent 临时标签 `openerTabId` 弹出的 `target="_blank"` 子标签，空分组/空窗口由 Chrome 自行收起。即使用户把原有标签移入临时组/窗口，自动清理也不关闭该标签；不直接删除窗口或整组。Windows 上强制结束进程时由过期清理兜底。`keepWorkspace()` 或 `autoClose:false` 保留。
- 只读浏览、DOM 交互默认不挂调试器。`{ trusted:true }` 和截图按需挂载调试器（Chrome 可能出现提示条）；`detach()` 或请求结束释放，显式 `{ detach:false }` 也只暂留 10 秒。安装器仅提示可选 `--silent-debugger-extension-api`，不会添加该参数。真实输入不会尝试跨越隐藏或变换后的 iframe 点击遮挡。
- `webNavigation` 仅用于枚举定位当前文档的 frame/document ID；`alarms` 用于 Worker 唤醒与过期清理。快照穿透开放的 Shadow DOM，不访问站点私有的封闭 Shadow DOM；浏览器内页和未获站点访问权限的框架没有内容读写。HTTP 页面针对受保护 CAPTCHA 框过滤，遇挑战由用户处理。Chrome 不支持 Zen 嵌套文件夹，创建请求以平铺组降级并回警告。`debugConsole()` 不收集控制台历史。
- 用户接管锁保存在扩展 Profile 内，重启扩展不能解锁。RPC 只能锁定，不能解锁；手动点击右下角「交还 Agent」。胶囊使用闭合 Shadow DOM，恢复常规移除/隐藏，页面无法用脚本合成可解锁的点击；网页仍控制它自己的顶层布局（例如全屏/遮盖），必要时退出全屏并点工具栏图标在可访问 HTTP(S) 页恢复胶囊。已发出的浏览器命令或已经运行的页面脚本无法回滚。
- 回环 Host 默认 `127.0.0.1:19333`，冲突自动选择可用端口；`/health` 和 `/rpc` 均要求正确的回环 Host、Bearer 授权，不接受任何 `Origin`，RPC 正文上限 16 MiB。授权文件由 Host 原子写入 `%USERPROFILE%\.chrome-agent-bridge\bridge.json`，Windows 继承当前用户目录 NTFS ACL；请勿共享其中内容。Node 客户端始终直连回环，不使用代理或不可信文件里的 Host。

## 自动化与卸载

`npm test` 运行协议、HTTP、扩展 API 替身、客户端与安装检查。Windows 检测到标准安装的 Chrome 时，额外用临时独立无头实例检查真实 DOM；不加载扩展、不访问日常 Profile。只有手动加载后才能确认 Native Messaging 在日常 Chrome 的端到端联调、系统焦点与真实输入体验。

关闭或移除 Chrome 中的扩展后运行 `node uninstall_win.mjs`（Windows）或 `node uninstall_mac.mjs`（macOS），仅移除该注册和未被修改的自有文件，保留其他 Skill、文件和浏览器数据。
