# dsh-handoff

DSH 外置插件：增加 `/handoff [focus instructions]`，并在已完成 turn 的操作栏中增加“直接 Handoff”按钮。Handoff 像一次会话内 checkpoint：把当前模型可见历史替换为一份完整交接文档，并在**同一个 session** 中等待用户下一条消息继续。

生成路径会启动一个临时 **oneshot spawn 子会话**（可观测 running UI、结构化分节输出），仅用于生成文档；**checkpoint 仍落在当前 session**。Direct Handoff 不经子代理。

> Handoff 会替换当前分支的全部模型上下文。若还想从原上下文继续，请在执行 Handoff **之前**使用 DSH 的 Fork 功能保留分支。

## 安装

要求 DSH `0.1.0-rc.6` 量级以及 Node.js **>= 22.19.0**。Profile 需注册 `spawn` subagent provider（如 `@deepseek-ai/dsh-subagent-spawn-in-process`）。

```bash
cd /path/to/dsh-handoff
pnpm install
pnpm verify
dsh plugin --profile web add /path/to/dsh-handoff
```

重启 `dsh web`。打开 Web GUI 后，斜杠面板会出现 `/handoff`。

修改 client 代码后需要重新 `pnpm build` 再重启 profile；只有从同一 DSH checkout 运行的 `pnpm run dev:web` watcher 才可能接收 client-plugin HMR。

## 用法

```
/handoff
/handoff continue from the approved plan
```

- 当前 agent 必须空闲，且不能有阻塞性 pending input；pending `plugin` + `form: 'notice'` 消息会被吸收进 handoff，不会阻塞生成。
- 当前 surface 必须至少包含一条模型可见消息。
- `/handoff` 通过 oneshot spawn 子代理生成结构化交接文档；可选参数会作为额外 focus instruction。Host 将 user/assistant 文本和已捕获的 notice 转录注入子代理（字符 cap，从最早截断），子代理无工具。
- “直接 Handoff”原样使用所选 turn 最后一条助手回复的 text blocks，不创建子代理。选择旧 turn 的回复意味着以该回复为 checkpoint，丢弃其后的模型可见上下文。
- 成功后仍停留在当前 Web 会话；聊天区显示一张默认折叠、可展开 Markdown 的 Handoff 上下文卡片。
- 插件不会自动触发下一轮。用户下一条消息才会基于 checkpoint 开始工作。
- 生成失败、取消、校验失败、生成期间 surface 发生变化或 pending input 发生变化时，不提交 replacement；已捕获的 notice 保留在 inbox。

## 行为

| 面 | 行为 |
|---|---|
| 当前会话 | 在 append-only log 中追加一条 `user/message`，source 为 `plugin: handoff`，并用 `surfaceOp: replace` 覆盖执行前的完整 surface |
| 模型上下文 | 成功后 `deriveMessages()` 只包含 wrapped handoff checkpoint；旧事件仍存在于 session log，但不再进入后续模型请求 |
| 生成 | Host 编排 oneshot `spawn` 子代理：注入 instruction + 转录，`outputSchema` 分节校验，Host 渲染 markdown 后 `wrapHandoffContext`；模型优先使用设置中的 `provider`/`model`，未配置时跟随父 agent；`maxTokens` 取设置值 |
| 并发 | 整个“快照、生成、稳定性检查、提交”在 `agent.runMaintenance` 中执行；普通 turn 与其他 maintenance 不会同时驱动 agent |
| UI | 独立 conversation node 识别 handoff replacement，并渲染折叠式 checkpoint 卡；生成期间可见临时子会话 running 状态；不导航到其他 session |
| 不发生 | 不 fork 继承完整会话 seed，不复制 workspace/preset/权限，不自动 fork，不自动发送下一条 prompt；校验失败不重试、不替换 surface |
| 非目标 | checkpoint 不使用 `compaction/*` 协议，也不提供 shadowed token 统计或压缩率 |

## 配置

| 键 | 默认 | 说明 |
|---|---|---|
| `provider` + `model` | （空） | 可选；同时填写时用于 oneshot 生成，否则跟随当前会话模型 |
| `maxTokens` | `8192` | 子代理生成 token 上限（1024–65536） |
| `transcriptCapChars` | `120000` | 注入子代理的 user/assistant + pending notice 转录字符上限（超长从最早截断） |
| `timeoutMs` | `600000` | 生成墙钟超时（超时 abort 子代理） |

均可在 Web **设置 → 插件 → 插件配置** 中的 Handoff 卡片里修改，也可写在 `$DSH_HOME/settings.yaml` 的 `handoff:` 段。有 settings 服务时，改动对下一次 `/handoff` 立即生效，无需重启。

## 失败与恢复

- 子代理失败、结构化校验失败、空输出、取消、超时：surface 保持原样。
- 生成期间上下文或 pending input 变化：返回 changed 错误，新追加的上下文和 pending input 保留，但 handoff replacement 不落地。
- 只有 checkpoint 成功落地后，已吸收的 notice 才会从 inbox 移除。
- replacement append 是同步原子提交；成功结果通过 `sourceEventSeq` 指向 checkpoint event。
- 若需要旧上下文的可继续副本，请在 Handoff 前 Fork；插件不会隐式创建备份 session。
- Profile 未注册 `spawn` provider 时 fail loud。

## 开发

```bash
pnpm install
pnpm verify
```

测试覆盖普通生成（stub `ctx.subagents.start`）、Direct Handoff、重复 Handoff、完整 surface replacement、失败/取消不变性、surface 变化保护，以及 checkpoint conversation node 的识别和摘要提取。
