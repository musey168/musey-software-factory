---
name: musey-factory
description: Run the Musey software factory in T3 Code — start the dev-factory workflow on a repo's ready-for-agent issues, check progress, answer the deploy gate, re-run a blocked ticket, and read the flow docs. Use when the user says 启动流水线 / 跑工厂 / dev-factory / 验收部署 / ticket 卡住了.
---

# Musey Software Factory

T3 Code 上的「软件工厂」：开头用规划技能聊需求 → 拆成 `ready-for-agent` 的 GitHub issue → 用 `dev-factory` workflow 并行写代码、审查、等 CI、自动合并 → 最后停在「部署吗」等人点。

## 什么时候用这个 skill

| 用户说 | 你做什么 |
|---|---|
| 「启动流水线 / 跑工厂 / 把 ready-for-agent 的 issue 都跑了」 | 走「启动」一节 |
| 「流水线跑到哪了」 | 走「看状态」 |
| 「部署 / 先不部署 / 验收」 | 走「回答部署」 |
| 「#12 卡住了 / 重跑 #12」 | 走「重跑一个 ticket」 |
| 想改并发、改流程 | 先读 `docs/operations.md` |

## 启动

1. 确认仓库已注册：`t3 project add <仓库绝对路径>`（没注册过才需要）。
2. 确认有 `ready-for-agent` 标签的 open issue：`gh issue list --label ready-for-agent --state open`。
3. 启动（`key` 自己起，同 key 不会重复开 run）：

```bash
t3 workflow start dev-factory \
  --input '{"project":"<仓库绝对路径>","maxBuilders":4}' \
  --key "factory-$(date +%Y%m%d-%H%M%S)"
```

只想跑某几个 issue：`--input '{"project":"<路径>","tickets":["#12","#13"]}'`。
要部署命令：加 `"deployCommand":"<sh 命令>"`。没配就只报告不部署。

并发上限默认 4（`maxBuilders`，1–8），是服务器共享的 `builders` 池。

## 看状态

```bash
t3 workflow list
t3 workflow show <run-id>
t3 workflow questions
```

## 回答部署

流程跑完会停在 `deploy-approval`。**必须得到用户的明确答复**才能发 signal：

```bash
t3 workflow signal '{"choice":"deploy"}' --run <run-id> --wait deploy-approval
t3 workflow signal '{"choice":"hold"}'   --run <run-id> --wait deploy-approval
```

## 重跑一个 ticket

```bash
t3 workflow start dev-factory \
  --input '{"project":"<路径>","tickets":["<issue url>"]}' \
  --key "retry-$(date +%Y%m%d-%H%M%S)"
```

## 不要做

- 不要替用户点 `deploy`——部署必须本人批准。
- 不要改 `~/.t3/workflows/dev-factory.ts` 里已有 run 的步骤名；要改就升 `version`。
- 不要自己 `gh pr merge` 已开出来的 PR（workflow 会等 CI 后合并）；只有 blocked 且用户同意时才手动处理。
