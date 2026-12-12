# ChromeHelm Privacy Policy / 隐私政策

## English

**Local data handling.** ChromeHelm runs entirely on your device. The extension communicates with its local host via Chrome Native Messaging; the host accepts authenticated requests only on `127.0.0.1`. ChromeHelm operates no cloud service, collects no telemetry or analytics, and does not upload web page content, cookies, or form data. Page content, screenshots, and input values needed for a requested operation travel only through the local bridge to the calling local client. The bridge does not export Chrome’s cookie store. Websites you choose to visit or submit to and any external services used by your chosen agent client are separate from ChromeHelm. The popup opens GitHub only when you click a link.

**Forms and files.** Snapshots can include non-password values and selections. Nonempty password fields are marked without their values. Selecting files via `uploadFiles` exposes their contents to the chosen website, which may immediately send them to its server. Only authorize intended files and destinations.

**Chrome permissions and their purposes:**

| Manifest permission | Purpose |
| --- | --- |
| `tabs` | Find and manage tabs for browser tasks and identify the active tab for the popup. |
| `tabGroups` | Organize agent workspace tabs into Chrome tab groups. |
| `scripting` | Run local scripts for page interaction and show or restore the takeover capsule. |
| `activeTab` | Allow the toolbar action to work on the current tab following a user gesture. |
| `nativeMessaging` | Communicate with the separately installed local Native Host. |
| `debugger` | Capture screenshots, select local files and deliver browser-native input on demand. |
| `storage` | Keep workspace state for the session and preserve the takeover lock across Chrome restarts. |
| `webNavigation` | Track frames and navigation to route page operations and validate the active capsule document. |
| `alarms` | Check workspace lease expiry periodically and maintain the local host connection. |
| `http://*/*`, `https://*/*` | Access ordinary HTTP(S) pages for user-directed browser work and the takeover capsule, including eligible embedded frames. |

**Human control.** The local client and the toolbar popup may pause automation and give control to you. Once you take over, only your real click on **交还 Agent** in the page’s bottom-right capsule resumes automation. The popup can reveal the capsule but cannot unlock it. ChromeHelm does not solve or bypass CAPTCHAs or browser verification; complete those steps yourself before returning control.

**Uninstall.** Disable or remove the extension at `chrome://extensions`, then run the [matching uninstall script](README.md#tests--clean-uninstallation). It removes the Native Messaging registration and unchanged installed files, preserving your Chrome profile, personal files, and modified files.

## 简体中文

**本地数据处理。** ChromeHelm 完全在设备本地运行：扩展通过 Chrome Native Messaging 与本地宿主通信，宿主仅在 `127.0.0.1` 接收经身份校验的请求。ChromeHelm 不运营云端服务器，不收集遥测或统计数据，不上传网页内容、Cookie 或表单数据。执行你发起的操作时，相关网页内容、截图和输入值仅经本地桥转给发起请求的本地客户端；本地桥不导出 Chrome 的 Cookie 存储。你主动访问或提交数据的网站，以及所选 Agent 客户端使用的外部服务，均独立于 ChromeHelm。弹窗中的 GitHub 链接仅在你点击后打开。

**表单与文件。** 快照可能包含非密码字段的值和选项；非空密码框仅作标记，不返回密码值。`uploadFiles` 将所选文件交给目标网站，网站可能立即将其上传至服务器。请核对授权的文件及目标站点。

**Chrome 权限及用途：**

| 权限 | 用途 |
| --- | --- |
| `tabs` | 为浏览器任务查找、管理标签页，并为弹窗识别当前标签页。 |
| `tabGroups` | 将 Agent 工作区的标签页归入 Chrome 标签组。 |
| `scripting` | 运行本地页面交互脚本，并显示或恢复接管胶囊。 |
| `activeTab` | 在用户主动点击工具栏按钮后，对当前标签页执行该操作。 |
| `nativeMessaging` | 与单独安装的本地宿主通信。 |
| `debugger` | 按需通过 Chrome 调试接口截图、选取本地文件及发送浏览器原生输入。 |
| `storage` | 在当前会话保存工作区状态，并在 Chrome 重启后保留人工接管锁。 |
| `webNavigation` | 跟踪框架与导航，将操作发往正确页面，并校验胶囊所在文档是否仍有效。 |
| `alarms` | 定期检查工作区租约是否到期，并保持本地宿主连接。 |
| `http://*/*`、`https://*/*` | 在普通 HTTP(S) 网页及符合条件的嵌入框架内，执行用户发起的浏览器任务并显示接管胶囊。 |

**人工接管。** 本地客户端和工具栏弹窗只能暂停自动操作、交由你接管。接管后，必须由你本人点击网页右下角胶囊里的「交还 Agent」，自动操作才会恢复。弹窗可以显示胶囊，但不能解锁。ChromeHelm 不求解或绕过验证码及浏览器人机验证，请自行完成验证后再交还控制权。

**无损卸载。** 在 `chrome://extensions` 禁用或移除此扩展，然后运行[对应系统的卸载脚本](README.zh-CN.md#测试与无损卸载)。脚本仅移除 Native Messaging 注册项和未修改的安装文件，保留 Chrome 用户资料、个人文件及已修改的文件。
