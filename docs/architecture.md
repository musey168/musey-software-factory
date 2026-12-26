# 架构：谁负责什么

这套流水线只有 5 层，每层只干一件事。

| 层 | 谁 | 干什么 | 不干什么 |
|---|---|---|---|
| 意图层 | 你 + AI + 规划技能 | 把想法聊清楚 → 规格 → 拆成 ticket → 你确认一次 | 不写代码、不调度 |
| 调度层 | T3 Workflow（`dev-factory.ts`） | 选 ticket、排队、并发上限、等 CI、合并、问部署、记状态 | 不思考怎么改代码 |
| 干活层 | T3 `agent` 线程 + `musey-builder` 规范 + `docs/discipline/` | 每个 ticket 一个写手线程、一个独立 worktree、一个独立审查线程、一个独立验收线程 | 不决定接不接别的 ticket |
| 上下文层 | MCP：Context7、Serena（可选 `mem-search`） | 查库文档、查符号引用、查以前做过什么 | 不存流程状态 |
| 事实层 | GitHub（issue、PR、Actions、标签） | 唯一真相：issue 是否开了 PR、CI 绿没绿、合没合 | 不记 workflow 内部状态 |

## 一条 ticket 的一生

```
GitHub issue (ready-for-agent)
        │  workflow step: select-tickets
        ▼
within("builders", limit 4)            ← 这一步开始占并发位，超出的排队（run 显示 queue builders）
        │
        ├─ agent: build-<key>          新线程 + worktree(origin/main) + Full access
        │     musey-builder:builder-mode → feature/bug-fix playbook → 测试 → commit → push → gh pr create
        │
        ├─ agent: review-<key>-1       新线程，读 gh pr diff，按 code-review 的 Spec / Standards 审
        │     FAIL → agent: t-<key>-rework-1（回到原写手线程改）→ 下一轮
        │
        ├─ pullRequests.wait           直到 checks 不是 pending（超时 ciTimeout）
        │     failing → agent: t-<key>-fix-ci-1-1（原写手线程）→ 再 wait 一次 → 仍红就 blocked
        │
        ├─ agent: accept-<key>-1       新线程，逐条对 issue 验收标准 + DoD + 测试/安全/性能/无障碍清单
        │     FAIL（= 打回）→ 回到原写手线程改 → 下一轮（审查、CI、验收重走）
        │     审查和验收共用 maxRework 轮预算，默认总共 3 轮
        │
        ├─ step: merge-<key>           pullRequests.act(pr, "merge")，带重试
        ├─ pullRequests.wait           until: "merged"，确认真的合了
        │
        └─ blocked 的分支：issues.comment 说明在哪个阶段卡住 + 为什么，不合并
        │
        ▼
所有 ticket 结束 → ask "deploy-approval-1"（你点 deploy / reject / hold）
        │ reject 且写了原因 → agent: reject-fix-<n>（新线程，worktree 从 origin/main 开）
        │     → 再走一遍审查 / CI / 验收 → 合并 → 再问一次 deploy-approval-<n+1>（最多 3 轮）
        │ deploy 且配了 deployCommand
        ▼
step: deploy（sh -c deployCommand，cwd=deployCwd 或项目根）
```

## 并行的三层

| 层 | 由谁控制 | 默认 | 什么时候用 |
|---|---|---|---|
| ticket 之间 | Workflow 的 `within("builders", { limit: maxBuilders })` | 最多 4 个，服务器共享 | 永远开 |
| 一个 ticket 里面 | 写手线程自己用 T3 `delegate_task` 派子代理 | 不开 | 写手觉得能拆开时 |
| 一个任务多候选 | `swarm` / `arena` | 不开 | 方案不确定、需要多人探索时手动叫 |

⚠️ 并发池名 `builders` 是服务器全局的：同时跑两条 `dev-factory` run，两边加起来也不会超过 pool 的 limit。

## 失败怎么算

| 情况 | 结果 | 会不会自动重试 | 你要做什么 |
|---|---|---|---|
| 写手线程失败/超时 | 该 ticket `blocked`，issue 留评论 | 不会（`agent.try` 把失败当数据） | 看评论，改输入或手动干 |
| 审查 FAIL | 回写手线程返工，和验收共用 `maxRework` 轮预算（默认总共 3 轮） | 是 | 不用管 |
| 验收 FAIL（打回） | 回写手线程返工 → 审查、CI、验收重走 | 是 | 不用管 |
| 返工轮数用完仍 FAIL | `blocked` | 不会 | 看 findings，决定自己改还是重跑 |
| CI 红 | 写手修一次，再红就 `blocked` | 一次 | 看 `gh pr checks` |
| CI 超时 | `blocked` | 不会 | 看 CI 卡在哪 |
| 合并失败 | `blocked`（多半是冲突或分支保护） | 步骤重试 2 次 | 处理冲突/保护规则后重跑 |
| 部署审批点 `reject` | 开新线程按原因重做 → 质量门 → 合并 → 再问（最多 3 轮） | 是 | 在原因里写清哪条没过 |
| 打回返工失败 | run `stopped`，说明卡在哪 | 不会 | 看 run 详情，重新启动 |
| workflow 进程/重启 | 从断点续跑，已完成的 step 不重跑 | 是 | 不用管 |
| 你一直不点 deploy/reject/hold | run 等 7 天后自己停，不部署 | — | 想部署就再开 |

## 人在哪里介入

只有两处必须是你：

1. **开头**：`grill-me` / `to-spec` / `to-tickets` 聊完，你说「开始」。
2. **结尾**：`ask("deploy-approval-1")` — 选 `deploy`（执行部署）、`reject`（写清哪条没过，自动打回重做，最多 3 轮）或 `hold`（只留合并结果）。

外加两类「通知你、但不阻塞」的情况：有 ticket 被 `blocked`（issue 上有评论，结果里列出），以及流程跑完的最终报告。

## 为什么不让 Workflow 做所有事

- Workflow 的 body 会被重放，所以「想一想、判断一下」这类事必须放进 `step` / `agent`，不能写在 body 里。
- 规划技能和 builder 规范是「写给模型读的说明书」，Workflow 是「程序规定的步骤」，两者不冲突：一个管流程，一个管每一步的质量。
- 合并交给 GitHub 的规则（分支保护 + CI）兜底，Workflow 只负责「CI 绿了才点合并」。
