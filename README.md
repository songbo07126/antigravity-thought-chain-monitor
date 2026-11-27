# Antigravity 思考链实时监控（反重力）· Thought Chain Monitor

> **反重力 Antigravity 插件** —— 原生侧边栏实时展示主任务与后台子任务的**思考链（Thinking）**和**工具调用路径**，零额度消耗。
>
> 关键词：Antigravity（反重力）、Gemini、思考链 / Thinking / Chain-of-Thought、工具调用（tool calls）、Sidecar 侧边栏插件。

插件直接基于 Antigravity App 原生 UI Extension（Sidecar SDK）编写：不打开内置浏览器、不需要 Python、不依赖任何第三方 npm 包。

## 特性

- **原生侧边栏停靠**：和「上下文与额度观察」等原生面板并排，不占用对话区。
- **思考链可视化**：把每条 step 的 `thinking` 单独高亮成紫色区块，一眼看清模型在决策什么。
- **工具调用路径**：展示工具名 + 关键参数摘要，可展开完整 JSON 参数。
- **子任务 / 浏览器识别**：会话列表标记含浏览器或子任务（subagent）的会话。
- **跟随活跃会话**：有新活动时自动切换；可关掉手动选会话。
- **精简模式**：过滤 `CONVERSATION_HISTORY`、`CHECKPOINT` 之类的系统簿记，只看有效内容。
- **重复调用告警**：同一工具 + 同样参数连续出现 ≥3 次时标记 `疑似重复 ×N`，方便早发现模型打转。
- **零网络请求**：纯本地读文件，不上传任何内容，不消耗额度。

## 安装

需要 Node.js 18+（`node` 在 PATH 中）。

1. 下载本仓库（`Code → Download ZIP` 后解压，或 `git clone`）。
2. 双击运行 **`双击安装插件.bat`**。它会：
   - 把 `thought-chain-monitor\` 复制到 `%USERPROFILE%\.gemini\config\plugins\thought-chain-monitor`
   - 在 `%USERPROFILE%\.gemini\config\config.json` 中启用 sidecar `thought-chain-monitor/monitor`
   - 对 5 个必需文件做完整性自检
3. 完全退出并重新打开 Antigravity App。

> 安装脚本在改写 `config.json` 前会读取现有配置、只增删 `sidecars` 下它自己的那一项，不会动其它设置；解析失败时会先备份成 `config.json.bak.<时间戳>`。

## 打开面板

- **方式一（推荐）**：任意对话右上角 `⋮` → **扩展 / Extensions** → **思考链实时监控**，面板停靠在右侧边栏。
- **方式二**：对话里输入 `/thought-monitor`，点击回复里的快捷胶囊。

## 卸载

- 双击运行 **`双击卸载插件.bat`**（删除插件目录并从 `config.json` 移除启用项），然后重启 Antigravity App。
- 或者手动删除 `%USERPROFILE%\.gemini\config\plugins\thought-chain-monitor` 并重启。

## 工作原理

插件启动一个本地 sidecar 进程，扫描以下目录（存在哪个用哪个）：

```
%USERPROFILE%\.gemini\antigravity\brain\<会话ID>\          # App
%USERPROFILE%\.gemini\antigravity-ide\brain\<会话ID>\      # IDE
%USERPROFILE%\.gemini\antigravity-cli\brain\<会话ID>\      # CLI
```

每个会话目录下读取 `.system_generated\logs\transcript_full.jsonl`（或分片的 `chunks/transcript_full/*.jsonl`），解析出 `thinking` / `tool_calls` / `content` / `status`，通过 sidecar 的 `/api/sessions`、`/api/session` 两个只读接口提供给前端页面，前端每 1.5 秒轮询一次。

环境变量 `ANTIGRAVITY_BRAIN_DIR` 可覆盖 brain 根目录（自定义安装位置时用）。

## 隐私说明

- 插件**只读**本地日志文件，代码中**没有任何 HTTP 出站请求**，对话内容和工具参数不会离开你的机器。
- 读取范围就是上面那三个 brain 目录；卸载后不再读取。
- 注意：面板会把**本地会话原文**（含工具参数、文件路径）显示在 UI 上，分享屏幕或截图时请留意。

## 目录结构

```
antigravity-thought-chain-monitor/
├─ 双击安装插件.bat            # 一键安装
├─ 双击卸载插件.bat            # 一键卸载
├─ install.cjs                 # 安装/卸载逻辑（Node）
├─ 安装与使用说明.txt          # 纯文本版说明
└─ thought-chain-monitor/      # 插件本体（会被复制到 .gemini/config/plugins/）
   ├─ plugin.json              # 插件清单
   ├─ sidecars/monitor/
   │  ├─ sidecar.json          # sidecar 定义（node main.mjs，AUX_PANE 视图）
   │  ├─ main.mjs              # 日志扫描 + 结构化 API
   │  └─ index.html            # 侧边栏 UI（原生 CSS 变量适配主题）
   └─ skills/thought-monitor/
      └─ SKILL.md              # /thought-monitor 快捷入口
```

## 已知限制

- 依赖 Antigravity 的本地日志格式；官方若改字段名需要同步调整 `main.mjs`。
- `brain` 目录只保留最近若干会话，插件最多列出 40 个、每个会话最多读最近 300 条 step。
- 单条内容超过 4000 字符会折叠，工具参数超过 1500 字符会截断。

## 反馈

我平时不常登 GitHub，Issue 可能没法及时发现和回复，见谅。有问题欢迎先开个 Issue 留档，我看到后会尽量处理。

## License

[MIT](LICENSE)
