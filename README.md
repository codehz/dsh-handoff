# dsh-handoff

DSH 外置插件：增加 `/handoff [focus instructions]`，并在每个已完成 turn 结尾的操作栏里增加与复制/反馈同风格的“直接 Handoff”图标按钮。对标 [omp `/handoff`](https://omp.sh/docs/handoff)：创建一个**新子会话**注入上下文并切换过去。旧会话完整保留，不自动发下一轮。

## 安装

要求已安装 DSH（`0.1.0-rc.6` 量级），Node.js **>= 22.19.0**。

```bash
cd /path/to/dsh-handoff
pnpm install
pnpm verify
dsh plugin --profile web add /path/to/dsh-handoff
```

重启 `dsh web`。打开 Web GUI 后斜杠面板会出现 `/handoff`。

改 client 代码后需要重新 `pnpm build` 再重启 profile；不要指望本仓库的 client 会跟着 DSH checkout 的 `dev:web` 热更新。

## 用法

```
/handoff
/handoff continue from the approved plan
```

- 当前会话必须空闲（没有正在跑的 turn，inbox 也没有排队 prompt）。
- 至少要有两条模型可见消息（一次用户/助手来回）。
- `/handoff` 会调用一次 LLM 生成交接文档；“直接 Handoff”出现在每个已完成 turn 的结尾（与 fork 同行），且该 turn 最后一条模型消息是可见文本；原样使用这条回复，不调用 LLM。
- 成功后 Web 会切到新会话。新会话第一条是交接文档；下一条用户消息才开始工作。
- 生成中 Esc / 取消：旧会话不变，不留下半成品子会话。

## 行为

| 面 | 行为 |
|---|---|
| 源会话 | 只记 `command/run` + `command/done` |
| 生成 | `/handoff` 回放上次 routed 请求的 system/tools + 当前 surface，把交接指令作为最后一条 user，走 `ctx.llm.stream`（`purpose: compaction`）；直接按钮由 Host 按 message ID 取该 turn 最后一条助手的 text blocks，零 LLM 调用 |
| 子会话 | `parentSession` 指向源会话，复制 cwd / agent preset / model；seed 一条 `user/message`（`plugin: handoff`），权限使用 DSH 为新会话配置的默认 preset |
| 工作区 | 若源会话在某个 workspace 里，会 `attachSession` |
| 不迁移 | goal / todo / plan / jobs / subagent / terminal 留在旧会话 |

## 开发

```bash
pnpm install
pnpm verify
```
