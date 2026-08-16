# dsh-handoff

DSH 外置插件：增加 `/handoff [focus instructions]`，并在已完成 turn 的操作栏中增加“直接 Handoff”按钮。Handoff 不再创建子会话，而是像一次会话内 checkpoint：把当前模型可见历史替换为一份完整交接文档，并在**同一个 session** 中等待用户下一条消息继续。

> Handoff 会替换当前分支的全部模型上下文。若还想从原上下文继续，请在执行 Handoff **之前**使用 DSH 的 Fork 功能保留分支。

## 安装

要求 DSH `0.1.0-rc.6` 量级以及 Node.js **>= 22.19.0**。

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

- 当前 agent 必须空闲，inbox 也不能已有排队 prompt。
- 当前 surface 必须至少包含一条模型可见消息。
- `/handoff` 调用一次 LLM 生成结构化交接文档；可选参数会作为额外 focus instruction。
- “直接 Handoff”原样使用所选 turn 最后一条助手回复的 text blocks，不调用 LLM。选择旧 turn 的回复意味着以该回复为 checkpoint，丢弃其后的模型可见上下文。
- 成功后仍停留在当前 Web 会话；聊天区显示一张默认折叠、可展开 Markdown 的 Handoff 上下文卡片。
- 插件不会自动触发下一轮。用户下一条消息才会基于 checkpoint 开始工作。
- 生成失败、取消或生成期间 surface 发生变化时，不提交 replacement。

## 行为

| 面 | 行为 |
|---|---|
| 当前会话 | 在 append-only log 中追加一条 `user/message`，source 为 `plugin: handoff`，并用 `surfaceOp: replace` 覆盖执行前的完整 surface |
| 模型上下文 | 成功后 `deriveMessages()` 只包含 wrapped handoff checkpoint；旧事件仍存在于 session log，但不再进入后续模型请求 |
| 生成 | 回放最近 routed request 的 system/tools 与当前 surface，把交接指令作为最后一条 user，走 `ctx.llm.stream`（`purpose: compaction` 仅用于请求用途标签） |
| 并发 | 整个“快照、生成、稳定性检查、提交”在 `agent.runMaintenance` 中执行；普通 turn 与其他 maintenance 不会同时驱动 agent |
| UI | 独立 conversation node 识别 handoff replacement，并渲染折叠式 checkpoint 卡；不打开或导航到其他 session |
| 不发生 | 不创建 child agent/session，不复制 workspace/preset/权限，不自动 fork，不自动发送下一条 prompt |
| 非目标 | checkpoint 不使用 `compaction/*` 协议，也不提供 shadowed token 统计或压缩率 |

## 失败与恢复

- LLM 失败、空输出、取消：surface 保持原样。
- 生成期间上下文变化：返回 changed 错误，新追加的上下文保留，但 handoff replacement 不落地。
- replacement append 是同步原子提交；成功结果通过 `sourceEventSeq` 指向 checkpoint event。
- 若需要旧上下文的可继续副本，请在 Handoff 前 Fork；插件不会隐式创建备份 session。

## 开发

```bash
pnpm install
pnpm verify
```

测试覆盖普通生成、Direct Handoff、重复 Handoff、完整 surface replacement、失败/取消不变性、surface 变化保护，以及 checkpoint conversation node 的识别和摘要提取。
